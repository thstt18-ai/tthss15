// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/metatx/ERC2771ContextUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/ReentrancyGuardUpgradeable.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/utils/Context.sol";
import "@aave/core-v3/contracts/flashloan/interfaces/IFlashLoanSimpleReceiver.sol";
import "@aave/core-v3/contracts/interfaces/IPool.sol";
import "@aave/core-v3/contracts/interfaces/IPoolAddressesProvider.sol";
import "@chainlink/contracts/src/v0.8/shared/interfaces/AggregatorV3Interface.sol";

// Insurance Vault with EIP-4626
contract InsuranceVault is ERC4626, ERC20Permit {
    constructor(IERC20 asset)
        ERC4626(asset)
        ERC20("Insurance Vault Shares", "insShares")
        ERC20Permit("Insurance Vault Shares")
    {}

    function decimals() public pure override(ERC20, ERC4626) returns (uint8) {
        return 6; // USDC decimals
    }
}

interface ISwapRouter {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}

contract ArbitrageExecutor is
    Initializable,
    UUPSUpgradeable,
    AccessControlUpgradeable,
    PausableUpgradeable,
    ReentrancyGuardUpgradeable,
    IFlashLoanSimpleReceiver,
    ERC2771ContextUpgradeable // Inherit directly from the upgradeable version
{
    bytes32 public constant EXECUTOR_ROLE = keccak256("EXECUTOR_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant UPGRADER_ROLE = keccak256("UPGRADER_ROLE");

    IPoolAddressesProvider public override ADDRESSES_PROVIDER;
    IPool public override POOL;
    InsuranceVault public insuranceVault;

    mapping(address => bool) public isSigned;
    mapping(address => uint256) public nonces; // For EIP-712
    
    event ContractSigned(address indexed user);
    
    // EIP-712 Domain
    bytes32 public DOMAIN_SEPARATOR;
    bytes32 public constant SIGN_TYPEHASH = keccak256("Sign(address owner,uint256 nonce,uint256 deadline)");

    uint256 public constant MAX_CONTRACT_SIZE = 24576; // 24 KB SpuriousDragon limit
    uint256 public constant MULTI_SIG_THRESHOLD = 2; // 2-of-3 multisig

    mapping(address => bool) public approvedExecutors;
    mapping(bytes32 => uint256) public pauseVotes; // Emergency pause voting
    address[] public pausers;

    event ExecutorApproved(address indexed executor);
    event ExecutorRevoked(address indexed executor);
    event FlashLoanExecuted(address indexed asset, uint256 amount, uint256 premium);
    event ArbitrageCompleted(uint256 profit, uint256 insuranceFee);
    event EmergencyPauseVoted(address indexed pauser, bytes32 proposalId);
    event EmergencyPauseExecuted(bytes32 proposalId);
    event EmergencyWithdrawal(address indexed token, uint256 amount, address indexed recipient);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor(address trustedForwarder)
        ERC2771ContextUpgradeable(trustedForwarder)
    {
        _disableInitializers();
    }

    function initialize(
        address _poolAddressProvider,
        address _insuranceAsset,
        address[] memory _pausers
    ) public initializer {
        __UUPSUpgradeable_init();
        __AccessControl_init();
        __Pausable_init();
        __ReentrancyGuard_init();

        require(_pausers.length >= MULTI_SIG_THRESHOLD, "Not enough pausers");

        ADDRESSES_PROVIDER = IPoolAddressesProvider(_poolAddressProvider);
        POOL = IPool(ADDRESSES_PROVIDER.getPool());

        insuranceVault = new InsuranceVault(IERC20(_insuranceAsset));

        pausers = _pausers;

        _grantRole(DEFAULT_ADMIN_ROLE, _msgSender());
        _grantRole(UPGRADER_ROLE, _msgSender());

        for (uint256 i = 0; i < _pausers.length; i++) {
            _grantRole(PAUSER_ROLE, _pausers[i]);
        }
        
        // Initialize EIP-712 Domain Separator
        DOMAIN_SEPARATOR = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes("ArbitrageExecutor")),
                keccak256(bytes("1")),
                block.chainid,
                address(this)
            )
        );
    }

    function _authorizeUpgrade(address newImplementation) internal override onlyRole(UPGRADER_ROLE) {
        // Size check for new implementation
        uint256 size;
        assembly {
            size := extcodesize(newImplementation)
        }
        require(size <= MAX_CONTRACT_SIZE, "Contract size exceeds limit");
    }

    modifier onlySigned() {
        require(isSigned[_msgSender()], "Contract not signed");
        _;
    }

    function signContract() external {
        require(!isSigned[_msgSender()], "Already signed");
        isSigned[_msgSender()] = true;
        emit ContractSigned(_msgSender());
    }
    
    // Verify EIP-712 signature (gasless) - УЛУЧШЕННАЯ ВЕРСИЯ
    function verifySignature(
        address owner,
        uint256 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        require(block.timestamp <= deadline, "Signature expired");
        require(!isSigned[owner], "Already signed");
        
        uint256 nonce = nonces[owner];
        bytes32 structHash = keccak256(abi.encode(SIGN_TYPEHASH, owner, nonce, deadline));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
        
        address signer = ecrecover(digest, v, r, s);
        require(signer == owner, "Invalid signature");
        
        isSigned[owner] = true;
        nonces[owner]++;
        emit ContractSigned(owner);
    }

    function addExecutor(address executor) onlyRole(DEFAULT_ADMIN_ROLE) external {
        approvedExecutors[executor] = true;
        _grantRole(EXECUTOR_ROLE, executor);
        emit ExecutorApproved(executor);
    }

    function removeExecutor(address executor) onlyRole(DEFAULT_ADMIN_ROLE) external {
        approvedExecutors[executor] = false;
        _revokeRole(EXECUTOR_ROLE, executor);
        emit ExecutorRevoked(executor);
    }

    // Emergency multisig pause (2-of-3)
    function voteEmergencyPause(bytes32 proposalId) external onlyRole(PAUSER_ROLE) {
        pauseVotes[proposalId]++;
        emit EmergencyPauseVoted(_msgSender(), proposalId);

        if (pauseVotes[proposalId] >= MULTI_SIG_THRESHOLD) {
            _pause();
            emit EmergencyPauseExecuted(proposalId);
        }
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    function executeFlashLoan(
        address asset,
        uint256 amount,
        bytes calldata params
    ) external onlyRole(EXECUTOR_ROLE) whenNotPaused nonReentrant onlySigned {
        POOL.flashLoanSimple(address(this), asset, amount, params, 0);
    }

    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external override returns (bool) {
        require(msg.sender == address(POOL), "Caller must be Aave Pool");
        require(initiator == address(this), "Initiator must be this contract");

        (
            address[] memory path,
            address[] memory routers,
            uint24[] memory fees,
            uint256 minProfit,
            uint256 deadline
        ) = abi.decode(params, (address[], address[], uint24[], uint256, uint256));

        require(block.timestamp <= deadline, "Transaction expired");

        uint256 currentAmount = amount;

        for (uint256 i = 0; i < path.length - 1; i++) {
            IERC20(path[i]).approve(routers[i], currentAmount);

            ISwapRouter.ExactInputSingleParams memory swapParams = ISwapRouter.ExactInputSingleParams({
                tokenIn: path[i],
                tokenOut: path[i + 1],
                fee: fees[i],
                recipient: address(this),
                deadline: deadline,
                amountIn: currentAmount,
                amountOutMinimum: 0,
                sqrtPriceLimitX96: 0
            });

            currentAmount = ISwapRouter(routers[i]).exactInputSingle(swapParams);
        }

        uint256 totalDebt = amount + premium;
        require(currentAmount >= totalDebt + minProfit, "Insufficient profit");

        uint256 profit = currentAmount - totalDebt;
        uint256 insuranceFee = (profit * 10) / 100; // 10% to insurance vault

        IERC20(asset).transfer(address(insuranceVault), insuranceFee);
        IERC20(asset).approve(address(POOL), totalDebt);

        emit FlashLoanExecuted(asset, amount, premium);
        emit ArbitrageCompleted(profit, insuranceFee);

        return true;
    }

    function emergencyWithdraw(address token, uint256 amount, address recipient)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        require(recipient != address(0), "Invalid recipient");
        IERC20(token).transfer(recipient, amount);
        emit EmergencyWithdrawal(token, amount, recipient);
    }

    // Override context functions to resolve conflicts
    function _msgSender() internal view override(ContextUpgradeable, ERC2771ContextUpgradeable) returns (address) {
        return ERC2771ContextUpgradeable._msgSender();
    }

    function _msgData() internal view override(ContextUpgradeable, ERC2771ContextUpgradeable) returns (bytes calldata) {
        return ERC2771ContextUpgradeable._msgData();
    }

    function _contextSuffixLength() internal view override(ContextUpgradeable, ERC2771ContextUpgradeable) returns (uint256) {
        return ERC2771ContextUpgradeable._contextSuffixLength();
    }

    receive() external payable {}
}
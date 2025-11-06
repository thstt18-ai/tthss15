// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@aave/core-v3/contracts/flashloan/base/FlashLoanSimpleReceiverBase.sol";
import "@aave/core-v3/contracts/interfaces/IPoolAddressesProvider.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/ReentrancyGuardUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/metatx/ERC2771ContextUpgradeable.sol";

interface ISwapRouter {
    function swap(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient
    ) external returns (uint256 amountOut);
}

contract ArbitrageExecutor is 
    Initializable,
    FlashLoanSimpleReceiverBase, 
    UUPSUpgradeable,
    AccessControlUpgradeable,
    ReentrancyGuardUpgradeable,
    PausableUpgradeable,
    ERC2771ContextUpgradeable
{
    bytes32 public constant EXECUTOR_ROLE = keccak256("EXECUTOR_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant UPGRADER_ROLE = keccak256("UPGRADER_ROLE");

    struct ArbitrageParams {
        SwapData buySwap;
        SwapData sellSwap;
        uint256 minProfit;
    }

    struct SwapData {
        address router;
        bytes data;
    }

    uint256 public totalProfitUsd;
    uint256 public totalExecutions;
    uint256 public maxSlippage;
    
    uint16 public maxSlippageBps;
    uint256 public minProfitUSDC;
    uint256 public maxFlashAmount;
    uint256 public healthFactorMin;
    uint8 public maxRoutes;
    
    address public vaultAddress;
    uint256 public lastLimitUpdate;
    uint256 public constant TIMELOCK_DELAY = 24 hours;

    event ArbitrageExecuted(
        address indexed asset,
        uint256 amount,
        uint256 profit,
        address indexed executor
    );

    event ExecutorAuthorized(address indexed executor, bool authorized);
    event SlippageUpdated(uint256 newSlippage);
    event EmergencyWithdraw(address indexed token, uint256 amount, address indexed to);
    event EmergencyClose(address indexed token, uint256 debtRepaid, uint256 remainingBalance);
    event LimitsUpdated(uint16 maxSlippageBps, uint256 minProfitUSDC, uint256 maxFlashAmount);
    event HealthFactorChecked(uint256 healthFactor, uint256 minRequired);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor(address _addressProvider) 
        FlashLoanSimpleReceiverBase(IPoolAddressesProvider(_addressProvider))
    {
        _disableInitializers();
    }

    function initialize(
        address _poolAddressProvider,
        address _usdcAddress,
        address[] memory _pausers,
        address _vaultAddress
    ) public initializer {
        __AccessControl_init();
        __ReentrancyGuard_init();
        __Pausable_init();
        __UUPSUpgradeable_init();
        __ERC2771Context_init(address(0));

        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(EXECUTOR_ROLE, msg.sender);
        _grantRole(UPGRADER_ROLE, msg.sender);
        _grantRole(PAUSER_ROLE, msg.sender);

        for (uint i = 0; i < _pausers.length; i++) {
            _grantRole(PAUSER_ROLE, _pausers[i]);
        }

        maxSlippage = 50; // 0.5% default
        maxSlippageBps = 50; // 0.5%
        minProfitUSDC = 10 * 1e6; // 10 USDT
        maxFlashAmount = 500_000 * 1e6; // 500,000 USDT
        healthFactorMin = 1.05e18; // 1.05
        maxRoutes = 5;
        vaultAddress = _vaultAddress;
    }

    function _authorizeUpgrade(address newImplementation) 
        internal 
        override 
        onlyRole(UPGRADER_ROLE) 
    {}

    modifier onlyExecutor() {
        require(hasRole(EXECUTOR_ROLE, _msgSender()), "Not authorized executor");
        _;
    }

    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external override nonReentrant whenNotPaused returns (bool) {
        require(msg.sender == address(POOL), "Caller must be Pool");
        require(initiator == address(this), "Initiator must be this contract");
        require(amount <= maxFlashAmount, "Amount exceeds max flash");
        
        uint256 gasStart = gasleft();

        ArbitrageParams memory arbParams = abi.decode(params, (ArbitrageParams));

        IERC20(asset).approve(arbParams.buySwap.router, amount);
        (bool buySuccess, bytes memory buyData) = arbParams.buySwap.router.call(
            arbParams.buySwap.data
        );
        require(buySuccess, "Buy swap failed");

        uint256 intermediateAmount = abi.decode(buyData, (uint256));
        
        uint256 minExpected = amount * (10000 - maxSlippageBps) / 10000;
        require(intermediateAmount >= minExpected, "Slippage too high on buy");
        
        (bool sellSuccess, bytes memory sellData) = arbParams.sellSwap.router.call(
            arbParams.sellSwap.data
        );
        require(sellSuccess, "Sell swap failed");

        uint256 finalAmount = abi.decode(sellData, (uint256));
        require(finalAmount >= intermediateAmount * (10000 - maxSlippageBps) / 10000, "Slippage too high on sell");
        
        uint256 totalDebt = amount + premium;
        uint256 profit = finalAmount > totalDebt ? finalAmount - totalDebt : 0;

        require(profit >= minProfitUSDC, "Profit below minimum");
        require(finalAmount >= totalDebt + arbParams.minProfit, "Insufficient profit");

        IERC20(asset).approve(address(POOL), totalDebt);

        totalProfitUsd += profit;
        totalExecutions++;
        
        uint256 gasUsed = gasStart - gasleft();
        require(gasUsed <= 8_000_000, "Gas limit exceeded");

        emit ArbitrageExecuted(asset, amount, profit, tx.origin);

        return true;
    }

    function executeArbitrage(
        address asset,
        uint256 amount,
        ArbitrageParams calldata params
    ) external onlyExecutor whenNotPaused {
        bytes memory encodedParams = abi.encode(params);
        POOL.flashLoanSimple(address(this), asset, amount, encodedParams, 0);
    }

    function authorizeExecutor(address executor, bool authorized) 
        external 
        onlyRole(DEFAULT_ADMIN_ROLE) 
    {
        if (authorized) {
            _grantRole(EXECUTOR_ROLE, executor);
        } else {
            _revokeRole(EXECUTOR_ROLE, executor);
        }
        emit ExecutorAuthorized(executor, authorized);
    }

    function setMaxSlippage(uint256 _maxSlippage) 
        external 
        onlyRole(DEFAULT_ADMIN_ROLE) 
    {
        require(_maxSlippage <= 1000, "Slippage too high");
        maxSlippage = _maxSlippage;
        emit SlippageUpdated(_maxSlippage);
    }
    
    function setMaxSlippageBps(uint16 _maxSlippageBps)
        external
        onlyRole(UPGRADER_ROLE)
    {
        require(block.timestamp >= lastLimitUpdate + TIMELOCK_DELAY, "Timelock not expired");
        require(_maxSlippageBps <= 1000, "Slippage too high");
        maxSlippageBps = _maxSlippageBps;
        lastLimitUpdate = block.timestamp;
        emit LimitsUpdated(_maxSlippageBps, minProfitUSDC, maxFlashAmount);
    }
    
    function setMinProfit(uint256 _minProfitUSDC)
        external
        onlyRole(UPGRADER_ROLE)
    {
        require(block.timestamp >= lastLimitUpdate + TIMELOCK_DELAY, "Timelock not expired");
        minProfitUSDC = _minProfitUSDC;
        lastLimitUpdate = block.timestamp;
        emit LimitsUpdated(maxSlippageBps, _minProfitUSDC, maxFlashAmount);
    }
    
    function setMaxFlash(uint256 _maxFlashAmount)
        external
        onlyRole(UPGRADER_ROLE)
    {
        require(block.timestamp >= lastLimitUpdate + TIMELOCK_DELAY, "Timelock not expired");
        maxFlashAmount = _maxFlashAmount;
        lastLimitUpdate = block.timestamp;
        emit LimitsUpdated(maxSlippageBps, minProfitUSDC, _maxFlashAmount);
    }
    
    function emergencyClose()
        external
        onlyRole(PAUSER_ROLE)
        whenNotPaused
    {
        _pause();
        
        address[] memory tokens = new address[](3);
        tokens[0] = 0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174; // USDC
        tokens[1] = 0xc2132D05D31c914a87C6611C10748AEb04B58e8F; // USDT
        tokens[2] = 0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619; // WETH
        
        for (uint i = 0; i < tokens.length; i++) {
            uint256 balance = IERC20(tokens[i]).balanceOf(address(this));
            if (balance > 0) {
                IERC20(tokens[i]).transfer(vaultAddress, balance);
                emit EmergencyClose(tokens[i], 0, balance);
            }
        }
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    function emergencyWithdraw(address token, uint256 amount, address to) 
        external 
        onlyRole(DEFAULT_ADMIN_ROLE) 
    {
        require(to != address(0), "Invalid recipient");
        IERC20(token).transfer(to, amount);
        emit EmergencyWithdraw(token, amount, to);
    }

    function getStats() external view returns (
        uint256 profit,
        uint256 executions,
        uint256 slippage
    ) {
        return (totalProfitUsd, totalExecutions, maxSlippage);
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

    // Gasless Arbitrage with EIP-2612 Permit
    function executeArbitrageWithPermit(
        address asset,
        uint256 amount,
        ArbitrageParams calldata params,
        uint256 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external onlyExecutor whenNotPaused {
        IERC20Permit(asset).permit(
            _msgSender(),
            address(this),
            amount,
            deadline,
            v,
            r,
            s
        );

        bytes memory encodedParams = abi.encode(params);
        POOL.flashLoanSimple(address(this), asset, amount, encodedParams, 0);
    }
}
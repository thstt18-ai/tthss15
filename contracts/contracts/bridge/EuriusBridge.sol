// SPDX-License-Identifier: MIT
pragma solidity ^0.8.18;

import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/ReentrancyGuardUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IEuriusBridgeGateway {
    function deposit(
        address token,
        uint256 amount,
        address receiver
    ) external payable returns (bytes32 bridgeId);
    
    function withdraw(
        address token,
        uint256 amount,
        address receiver,
        bytes32 sourceId
    ) external returns (bool);
}

contract EuriusBridge is 
    Initializable,
    OwnableUpgradeable,
    PausableUpgradeable,
    ReentrancyGuardUpgradeable 
{
    using SafeERC20 for IERC20;

    IEuriusBridgeGateway public euriusGateway;
    
    mapping(address => bool) public supportedTokens;
    mapping(bytes32 => BridgeTransaction) public bridges;
    
    struct BridgeTransaction {
        address token;
        uint256 amount;
        address sender;
        address receiver;
        uint256 timestamp;
        BridgeStatus status;
        bool isEthToEurius;
    }
    
    enum BridgeStatus {
        Initiated,
        Completed,
        Failed,
        Cancelled
    }
    
    event BridgeInitiated(
        bytes32 indexed bridgeId,
        address indexed token,
        uint256 amount,
        address indexed sender,
        address receiver,
        bool isEthToEurius
    );
    
    event BridgeCompleted(
        bytes32 indexed bridgeId,
        address indexed token,
        uint256 amount,
        address indexed receiver
    );
    
    event BridgeFailed(
        bytes32 indexed bridgeId,
        string reason
    );
    
    event TokenSupportUpdated(
        address indexed token,
        bool supported
    );
    
    event GatewayUpdated(
        address indexed oldGateway,
        address indexed newGateway
    );

    function initialize(
        address _euriusGateway,
        address[] memory _supportedTokens
    ) external initializer {
        __Ownable_init(msg.sender);
        __Pausable_init();
        __ReentrancyGuard_init();
        
        require(_euriusGateway != address(0), "Invalid gateway address");
        euriusGateway = IEuriusBridgeGateway(_euriusGateway);
        
        for (uint i = 0; i < _supportedTokens.length; i++) {
            supportedTokens[_supportedTokens[i]] = true;
            emit TokenSupportUpdated(_supportedTokens[i], true);
        }
        
        supportedTokens[address(0)] = true;
    }

    function swapEthToEurius(
        address token,
        uint256 amount,
        address receiver
    ) external payable nonReentrant whenNotPaused returns (bytes32 bridgeId) {
        require(supportedTokens[token], "Token not supported");
        require(amount > 0, "Amount must be greater than 0");
        require(receiver != address(0), "Invalid receiver address");
        
        if (token == address(0)) {
            require(msg.value == amount, "ETH amount mismatch");
        } else {
            require(msg.value == 0, "ETH sent for ERC20 bridge");
            IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
            IERC20(token).safeIncreaseAllowance(address(euriusGateway), amount);
        }
        
        bridgeId = euriusGateway.deposit{value: msg.value}(
            token,
            amount,
            receiver
        );
        
        bridges[bridgeId] = BridgeTransaction({
            token: token,
            amount: amount,
            sender: msg.sender,
            receiver: receiver,
            timestamp: block.timestamp,
            status: BridgeStatus.Initiated,
            isEthToEurius: true
        });
        
        emit BridgeInitiated(
            bridgeId,
            token,
            amount,
            msg.sender,
            receiver,
            true
        );
        
        return bridgeId;
    }

    function swapEuriusToEth(
        address token,
        uint256 amount,
        address receiver,
        bytes32 sourceId
    ) external nonReentrant whenNotPaused returns (bool) {
        require(supportedTokens[token], "Token not supported");
        require(amount > 0, "Amount must be greater than 0");
        require(receiver != address(0), "Invalid receiver address");
        
        bytes32 bridgeId = keccak256(abi.encodePacked(
            sourceId,
            token,
            amount,
            msg.sender,
            receiver,
            block.timestamp
        ));
        
        bridges[bridgeId] = BridgeTransaction({
            token: token,
            amount: amount,
            sender: msg.sender,
            receiver: receiver,
            timestamp: block.timestamp,
            status: BridgeStatus.Initiated,
            isEthToEurius: false
        });
        
        emit BridgeInitiated(
            bridgeId,
            token,
            amount,
            msg.sender,
            receiver,
            false
        );
        
        bool success = euriusGateway.withdraw(
            token,
            amount,
            receiver,
            sourceId
        );
        
        if (success) {
            bridges[bridgeId].status = BridgeStatus.Completed;
            emit BridgeCompleted(bridgeId, token, amount, receiver);
        } else {
            bridges[bridgeId].status = BridgeStatus.Failed;
            emit BridgeFailed(bridgeId, "Gateway withdrawal failed");
        }
        
        return success;
    }

    function completeBridge(bytes32 bridgeId) external onlyOwner {
        require(bridges[bridgeId].status == BridgeStatus.Initiated, "Bridge not in initiated state");
        
        bridges[bridgeId].status = BridgeStatus.Completed;
        
        emit BridgeCompleted(
            bridgeId,
            bridges[bridgeId].token,
            bridges[bridgeId].amount,
            bridges[bridgeId].receiver
        );
    }

    function estimateBridgeFee(
        address token,
        uint256 amount
    ) external pure returns (uint256 fee, uint256 eta) {
        fee = amount / 1000;
        eta = 300;
        return (fee, eta);
    }

    function addSupportedToken(address token) external onlyOwner {
        supportedTokens[token] = true;
        emit TokenSupportUpdated(token, true);
    }

    function removeSupportedToken(address token) external onlyOwner {
        supportedTokens[token] = false;
        emit TokenSupportUpdated(token, false);
    }

    function updateGateway(address newGateway) external onlyOwner {
        require(newGateway != address(0), "Invalid gateway address");
        address oldGateway = address(euriusGateway);
        euriusGateway = IEuriusBridgeGateway(newGateway);
        emit GatewayUpdated(oldGateway, newGateway);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    function emergencyWithdrawETH() external onlyOwner {
        payable(owner()).transfer(address(this).balance);
    }

    function emergencyWithdrawToken(address token) external onlyOwner {
        uint256 balance = IERC20(token).balanceOf(address(this));
        IERC20(token).safeTransfer(owner(), balance);
    }

    function getBridgeInfo(bytes32 bridgeId) external view returns (BridgeTransaction memory) {
        return bridges[bridgeId];
    }

    receive() external payable {}
}

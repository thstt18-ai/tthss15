// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IRootChainManager {
    function depositEtherFor(address user) external payable;
    function depositFor(address user, address rootToken, bytes calldata depositData) external;
}

interface IERC20Predicate {
    function lockTokens(address depositor, address depositReceiver, address rootToken, bytes calldata depositData) external;
}

contract BridgeSwap is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IRootChainManager public rootChainManager;
    IERC20Predicate public erc20Predicate;
    
    address public constant USDT_ETHEREUM = 0xdAC17F958D2ee523a2206206994597C13D831ec7;
    address public constant WMATIC_ETHEREUM = 0x7D1AfA7B718fb893dB30A3aBc0Cfc608AaCfeBB0;
    address public constant USDT_POLYGON = 0xc2132D05D31c914a87C6611C10748AEb04B58e8F;
    address public constant WMATIC_POLYGON = 0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270;
    
    uint256 public minConfirmations = 256;
    
    event BridgeInitiated(
        address indexed user,
        address indexed tokenIn,
        uint256 amountIn,
        address indexed tokenOut,
        uint256 estimatedAmountOut,
        uint256 timestamp
    );
    
    event BridgeCompleted(
        address indexed user,
        address indexed token,
        uint256 amount,
        uint256 timestamp
    );
    
    constructor(address _rootChainManager, address _erc20Predicate) Ownable(msg.sender) {
        require(_rootChainManager != address(0), "Invalid RootChainManager");
        require(_erc20Predicate != address(0), "Invalid ERC20Predicate");
        
        rootChainManager = IRootChainManager(_rootChainManager);
        erc20Predicate = IERC20Predicate(_erc20Predicate);
    }
    
    function swapEthToPolygon(
        address tokenIn,
        uint256 amount,
        address tokenOut
    ) external nonReentrant returns (bool) {
        require(amount > 0, "Amount must be greater than 0");
        require(
            tokenIn == USDT_ETHEREUM || tokenIn == WMATIC_ETHEREUM,
            "Unsupported input token"
        );
        require(
            tokenOut == USDT_POLYGON || tokenOut == WMATIC_POLYGON,
            "Unsupported output token"
        );
        
        IERC20 token = IERC20(tokenIn);
        require(token.balanceOf(msg.sender) >= amount, "Insufficient balance");
        
        token.safeTransferFrom(msg.sender, address(this), amount);
        
        token.safeIncreaseAllowance(address(rootChainManager), amount);
        
        bytes memory depositData = abi.encode(amount);
        rootChainManager.depositFor(msg.sender, tokenIn, depositData);
        
        emit BridgeInitiated(
            msg.sender,
            tokenIn,
            amount,
            tokenOut,
            amount,
            block.timestamp
        );
        
        return true;
    }
    
    function bridgeETH() external payable nonReentrant returns (bool) {
        require(msg.value > 0, "Must send ETH");
        
        rootChainManager.depositEtherFor{value: msg.value}(msg.sender);
        
        emit BridgeInitiated(
            msg.sender,
            address(0),
            msg.value,
            WMATIC_POLYGON,
            msg.value,
            block.timestamp
        );
        
        return true;
    }
    
    function estimateGas(address tokenIn, uint256 amount) external view returns (uint256) {
        if (tokenIn == address(0)) {
            return 150000;
        }
        return 200000;
    }
    
    function updateMinConfirmations(uint256 _minConfirmations) external onlyOwner {
        require(_minConfirmations > 0, "Confirmations must be > 0");
        minConfirmations = _minConfirmations;
    }
    
    function rescueTokens(address token, uint256 amount) external onlyOwner {
        if (token == address(0)) {
            payable(owner()).transfer(amount);
        } else {
            IERC20(token).safeTransfer(owner(), amount);
        }
    }
    
    receive() external payable {}
}

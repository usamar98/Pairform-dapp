// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

error InvalidVaultConfiguration();
error CoreReadUnavailable();
error TransferPending();
error InsolventVault();
error DepositQuoteChanged();
error RedemptionQuoteChanged();
error InsufficientIdleCash();
error EarlierExitsQueued();
error ZeroShares();
error InactiveExit();
error QueueEmpty();
error TradingNotSettled();
error CannotAllocate();
error NegativeEquity();
error ActivationFeeTooLarge();
error NoExitRequested();
error NoReturnableCash();
error ReturnNotRetryable();
error AlreadyArrived();
error ReturnAlreadyDebited();
error NotArrived();
error OrderPending();
error PositionAligned();
error UnsupportedPrecision();
error BookOutsidePriceLimit();
error TestnetOnly();
error TraderAlreadyRegistered();
error InactiveTestnetTrader();

interface IDepositWallet {
    function deposit(uint256 amount, uint32 dex) external;
    function newCoreAccountFee() external view returns (uint64);
}
interface ICoreWriter { function sendRawAction(bytes calldata action) external; }

/// @notice Independent testnet USDC vault. Shares represent this contract's EVM cash and its own Core equity.
contract PairformVault is ERC20, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using SafeCast for uint256;

    IERC20 public constant collateral = IERC20(0x2B3370eE501B4a559b57D449569354196457D8Ab);
    IDepositWallet constant BRIDGE = IDepositWallet(0x0B80659a4076E9E93C7DbE0f10675A16a3e5C206);
    ICoreWriter constant WRITER = ICoreWriter(0x3333333333333333333333333333333333333333);
    address constant USDC_SYSTEM = 0x2000000000000000000000000000000000000000;
    uint256 constant VIRTUAL_SHARES = 1e6;
    address public immutable trader;
    address public immutable operator;
    enum Movement { None, ToPerp, ToSpot, ToEvm }
    Movement public movement;
    uint256 public expectedBalance;
    uint256 public lastAction;
    uint64 public pendingAmount;
    uint256 public pendingSince;
    mapping(uint16 => uint256) public lastOrder;
    struct Exit { address owner; uint256 shares; }
    Exit[] public exits;
    uint256 public head;
    uint256 public queuedShares;
    uint256 public reserved;
    mapping(address=>uint256) public claimable;
    struct Market { string coin; uint32 marginTable; uint8 sizeDecimals; uint8 maxLeverage; bool isolatedOnly; }

    event Deposited(address indexed user,uint256 assets,uint256 shares);
    event Redeemed(address indexed user,uint256 assets,uint256 shares);
    event ExitRequested(uint256 indexed id,address indexed user,uint256 shares);
    event ExitCancelled(uint256 indexed id);
    event ExitSettled(uint256 indexed id,address indexed owner,uint256 assets);
    event Claimed(address indexed owner,uint256 assets);
    event MovementSent(Movement indexed step,uint64 amount);
    event MovementConfirmed(Movement indexed step);
    event MirrorOrder(uint16 indexed market,bool buy,uint64 size,uint64 price,bool reduceOnly);

    constructor(address referenceTrader,address tradeOperator)
        ERC20("Pairform Trader Vault", shareSymbol(referenceTrader)) {
        require(block.chainid==998 && referenceTrader!=address(0) && tradeOperator!=address(0),InvalidVaultConfiguration());
        trader=referenceTrader; operator=tradeOperator;
    }
    function shareSymbol(address account) private pure returns(string memory) {
        bytes memory label=bytes("pf000000");
        bytes16 hexChars="0123456789ABCDEF";
        uint160 prefix=uint160(account)>>136;
        for(uint256 i=8;i>2;){ label[--i]=hexChars[prefix & 15]; prefix>>=4; }
        return string(label);
    }
    function decimals() public pure override returns(uint8){return 12;}
    function coreRead(uint160 target, bytes memory input) private view returns(bytes memory result) {
        bool ok;
        (ok,result)=address(target).staticcall(input);
        require(ok && result.length>=32,CoreReadUnavailable());
    }
    function margin(address user) public view returns(int64 equity,uint64 gross,int64 rawUsd) {
        (equity,,gross,rawUsd)=abi.decode(coreRead(0x80f,abi.encode(uint32(0),user)),(int64,uint64,uint64,int64));
    }
    function spot() public view returns(uint64 total) {
        (total,,)=abi.decode(coreRead(0x801,abi.encode(address(this),uint64(0))),(uint64,uint64,uint64));
    }
    function freeCash() public view returns(uint256){return collateral.balanceOf(address(this))-reserved;}
    function totalAssets() public view returns(uint256) {
        require(movement==Movement.None,TransferPending());
        (int64 equity,,)=margin(address(this));
        int256 net=int256(freeCash() + spot()/100)+equity;
        return net>0?uint256(net):0;
    }
    function quoteDeposit(uint256 assets) public view returns(uint256) {
        uint256 nav=totalAssets();
        require(totalSupply()==0 || nav!=0,InsolventVault());
        return Math.mulDiv(assets,totalSupply()+VIRTUAL_SHARES,nav+1);
    }
    function quoteRedeem(uint256 shares) public view returns(uint256) {
        return Math.mulDiv(shares,totalAssets()+1,totalSupply()+VIRTUAL_SHARES);
    }
    function exitNeedsCollateral() public view returns(bool) {
        return queuedShares!=0 && quoteRedeem(queuedShares)>freeCash();
    }
    function deposit(uint256 assets,uint256 minShares) external nonReentrant returns(uint256 shares) {
        shares=quoteDeposit(assets);
        require(shares!=0 && shares>=minShares,DepositQuoteChanged());
        collateral.safeTransferFrom(msg.sender,address(this),assets);
        _mint(msg.sender,shares);
        emit Deposited(msg.sender,assets,shares);
    }
    function pay(address holder,address receiver,uint256 shares,uint256 minAssets) private {
        uint256 assets=quoteRedeem(shares);
        require(assets!=0 && assets>=minAssets,RedemptionQuoteChanged());
        require(assets<=freeCash(),InsufficientIdleCash());
        _burn(holder,shares); collateral.safeTransfer(receiver,assets);
        emit Redeemed(receiver,assets,shares);
    }
    function redeem(uint256 shares,uint256 minAssets) external nonReentrant {
        require(queuedShares==0,EarlierExitsQueued()); pay(msg.sender,msg.sender,shares,minAssets);
    }
    function requestExit(uint256 shares) external returns(uint256 id) {
        require(shares!=0,ZeroShares());
        _transfer(msg.sender,address(this),shares);
        id=exits.length; exits.push(Exit(msg.sender,shares)); queuedShares+=shares;
        emit ExitRequested(id,msg.sender,shares);
    }
    function cancelExit(uint256 id) external {
        Exit memory e=exits[id];require(e.owner==msg.sender && e.shares!=0,InactiveExit());
        delete exits[id];queuedShares-=e.shares;_transfer(address(this),msg.sender,e.shares);
        emit ExitCancelled(id);
    }
    function exitCount() external view returns(uint256){return exits.length;}
    function settleNext() external nonReentrant {
        require(head<exits.length,QueueEmpty());
        Exit memory e=exits[head];delete exits[head++];
        if(e.shares==0)return;
        uint256 assets=quoteRedeem(e.shares);
        queuedShares-=e.shares;
        // A dust request cannot block following holders. Return the unburned shares.
        if(assets==0){_transfer(address(this),e.owner,e.shares);return;}
        require(assets<=freeCash(),InsufficientIdleCash());
        _burn(address(this),e.shares);reserved+=assets;claimable[e.owner]+=assets;
        emit ExitSettled(head-1,e.owner,assets);
    }
    function claim() external nonReentrant {
        uint256 assets=claimable[msg.sender];require(assets!=0,NoReturnableCash());
        delete claimable[msg.sender];reserved-=assets;collateral.safeTransfer(msg.sender,assets);
        emit Claimed(msg.sender,assets);
    }
    function sendCore(uint24 action,bytes memory args) private {
        WRITER.sendRawAction(abi.encodePacked(uint8(1),action,args));
    }
    function idleCore() private view {
        (,uint64 gross,)=margin(address(this));
        require(movement==Movement.None && gross==0 && block.timestamp>=lastAction+90,TradingNotSettled());
    }
    function allocate(uint64 amount) external nonReentrant {
        require(msg.sender==operator && queuedShares==0 && amount>=10e6 && amount<=freeCash() && totalSupply()!=0,CannotAllocate());
        idleCore();
        (int64 equity,,)=margin(address(this));
        require(equity>=0,NegativeEquity());
        bool exists=abi.decode(coreRead(0x810,abi.encode(address(this))),(bool));
        uint256 fee=exists?0:Math.ceilDiv(BRIDGE.newCoreAccountFee(),100);
        require(amount>fee,ActivationFeeTooLarge());
        expectedBalance=uint64(equity)+uint256(amount)-fee;
        movement=Movement.ToPerp;pendingSince=block.timestamp;pendingAmount=amount;
        collateral.forceApprove(address(BRIDGE),amount);BRIDGE.deposit(amount,0);
        emit MovementSent(movement,amount);
    }
    function recall() external nonReentrant {
        idleCore();
        require(msg.sender==operator || exitNeedsCollateral(),NoExitRequested());
        uint64 available=abi.decode(coreRead(0x803,abi.encode(address(this))),(uint64));
        uint64 balance=spot();
        if(available!=0){
            movement=Movement.ToSpot;pendingAmount=available;
            expectedBalance=uint256(balance)+uint256(available)*100;
        }else{
            uint64 units=balance/100;
            require(units!=0,NoReturnableCash());
            movement=Movement.ToEvm;pendingAmount=units;
            expectedBalance=freeCash()+units;
        }
        sendReturn();
    }
    function sendReturn() private {
        pendingSince=block.timestamp;
        if(movement==Movement.ToSpot)sendCore(7,abi.encode(pendingAmount,false));
        else sendCore(6,abi.encode(USDC_SYSTEM,uint64(0),(uint256(pendingAmount)*100).toUint64()));
        emit MovementSent(movement,pendingAmount);
    }
    function retryReturn() external nonReentrant {
        require((movement==Movement.ToSpot || movement==Movement.ToEvm) && block.timestamp>=pendingSince+120,ReturnNotRetryable());
        require(!movementArrived(),AlreadyArrived());
        uint256 available=movement==Movement.ToSpot
            ? abi.decode(coreRead(0x803,abi.encode(address(this))),(uint64)) : spot()/100;
        require(available>=pendingAmount,ReturnAlreadyDebited());
        sendReturn();
    }
    function movementArrived() public view returns(bool) {
        if(movement==Movement.ToPerp){(int64 equity,,)=margin(address(this));return equity>=0 && uint64(equity)>=expectedBalance;}
        if(movement==Movement.ToSpot)return spot()>=expectedBalance;
        return movement==Movement.ToEvm && freeCash()>=expectedBalance;
    }
    function confirmMovement() external {
        require(movementArrived(),NotArrived());
        emit MovementConfirmed(movement);
        movement=Movement.None;pendingAmount=0;expectedBalance=0;
    }
    function position(address user,uint16 asset) public view returns(int64 size) {
        (size,,,,)=abi.decode(coreRead(0x800,abi.encode(user,asset)),(int64,uint64,int64,uint32,bool));
    }
    function targetPosition(uint16 asset) public view returns(int256) {
        if(exitNeedsCollateral())return 0;
        (int64 account,uint64 gross,)=margin(trader);
        (int64 own,,)=margin(address(this));
        if(account<=0 || own<=0)return 0;
        // Scale the leader's positions to this vault's funded Core equity, capped at 1x gross exposure.
        return int256(position(trader,asset))*own/int256(Math.max(uint64(account),gross));
    }
    function syncMarket(uint16 asset) external nonReentrant {
        require(movement==Movement.None && block.timestamp>=lastOrder[asset]+90,OrderPending());
        int256 own=position(address(this),asset);
        int256 target=targetPosition(asset);
        if((own<0 && target>0)||(own>0 && target<0))target=0;
        int256 delta=target-own;require(delta!=0,PositionAligned());
        bool buy=delta>0;
        bool reduceOnly=own!=0 && ((buy && own<0)||(!buy && own>0));
        Market memory m=abi.decode(coreRead(0x80a,abi.encode(uint32(asset))),(Market));
        require(m.sizeDecimals<=6,UnsupportedPrecision());
        (uint64 bid,uint64 ask)=abi.decode(coreRead(0x80e,abi.encode(uint32(asset))),(uint64,uint64));
        uint256 raw=buy?ask:bid;
        uint64 mark=abi.decode(coreRead(0x806,abi.encode(uint32(asset))),(uint64));
        require(raw!=0 && raw*100>=uint256(mark)*99 && raw*100<=uint256(mark)*101,BookOutsidePriceLimit());
        uint64 px=(raw*10**(2+uint256(m.sizeDecimals))).toUint64();
        uint64 size=(uint256(buy?delta:-delta)*10**(8-uint256(m.sizeDecimals))).toUint64();
        lastOrder[asset]=block.timestamp;lastAction=block.timestamp;
        sendCore(1,abi.encode(uint32(asset),buy,px,size,reduceOnly,uint8(3),uint128(0)));
        emit MirrorOrder(asset,buy,size,px,reduceOnly);
    }
}

contract PairformVaultFactory {
    bytes32 public vaultInitHash;
    mapping(address => address) public vaultFor;
    address[] public vaults;
    event VaultCreated(address indexed trader,address indexed vault,address indexed operator);
    constructor(bytes32 expectedCode){require(block.chainid==998 && expectedCode!=bytes32(0),TestnetOnly());vaultInitHash=expectedCode;}
    function count() external view returns(uint256){return vaults.length;}
    function create(address trader,bytes calldata vaultCode) external returns(address vault) {
        require(trader!=address(0) && vaultFor[trader]==address(0),TraderAlreadyRegistered());
        require(keccak256(vaultCode)==vaultInitHash,InvalidVaultConfiguration());
        (bool ok,bytes memory data)=address(0x810).staticcall(abi.encode(trader));
        require(ok && abi.decode(data,(bool)),InactiveTestnetTrader());
        bytes memory init=bytes.concat(vaultCode,abi.encode(trader,msg.sender));
        assembly ("memory-safe") { vault:=create(0,add(init,32),mload(init)) }
        require(vault!=address(0),InvalidVaultConfiguration());
        vaultFor[trader]=vault;vaults.push(vault);
        emit VaultCreated(trader,vault,msg.sender);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice A fixed-supply research token. The reference address is metadata.
contract PairformToken is ERC20 {
    address public immutable referenceWallet;

    constructor(string memory tokenName, string memory ticker, uint256 wholeTokens, address referenceAddress)
        ERC20(tokenName, ticker)
    {
        require(bytes(tokenName).length > 0 && bytes(tokenName).length <= 48, "Invalid name");
        require(bytes(ticker).length > 0 && bytes(ticker).length <= 8, "Invalid symbol");
        require(wholeTokens > 0 && wholeTokens <= 1_000_000_000_000, "Invalid supply");
        referenceWallet = referenceAddress;
        _mint(msg.sender, wholeTokens * 10 ** decimals());
    }
}

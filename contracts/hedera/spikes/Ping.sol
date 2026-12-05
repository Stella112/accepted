// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
/// Phase 0 spike S1: trivial contract to prove deployment via the Hedera JSON-RPC relay.
contract Ping {
    uint256 public count;
    event Pinged(uint256 count, address from);
    function ping() external { count++; emit Pinged(count, msg.sender); }
}

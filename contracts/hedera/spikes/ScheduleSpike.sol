// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Phase 0 spike S2: from a deployed contract, schedule a future call via the HIP-1215
/// system contract at 0x16b (address verified by live eth_call of hasScheduleCapacity).
/// Signatures from HIP-1215 (github hiero-ledger/hiero-improvement-proposals), selectors checked with `cast sig`.
contract ScheduleSpike {
    address constant HSS = address(0x16b);
    event Scheduled(int64 rc, address schedule, uint256 expiry);
    event Fired(uint256 at, address caller);
    uint256 public fired;

    function target() external { fired = block.timestamp; emit Fired(block.timestamp, msg.sender); }

    function schedule(uint256 delaySec, uint256 gasLimit) external returns (int64 rc, address sched) {
        uint256 expiry = block.timestamp + delaySec;
        (bool okCap, bytes memory cap) = HSS.staticcall(abi.encodeWithSelector(0xdfb4a999, expiry, gasLimit));
        require(okCap && abi.decode(cap, (bool)), "no capacity");
        (bool ok, bytes memory out) = HSS.call(
            abi.encodeWithSelector(0x6f5bfde8, address(this), expiry, gasLimit, uint64(0), abi.encodeCall(this.target, ()))
        );
        require(ok, "scheduleCall reverted");
        (rc, sched) = abi.decode(out, (int64, address));
        require(rc == 22, "scheduleCall rc != SUCCESS");
        emit Scheduled(rc, sched, expiry);
    }
    receive() external payable {}
}

# Bloxchain / Particle feedback

Written by the builder of Accepted (ETHGlobal Agentic Markets) after building on `@bloxchain/sdk` 2.0.2 and `@bloxchain/contracts` 2.0.0 on Sepolia. Every item below links to evidence in [docs/TRUTH.md](docs/TRUTH.md).

## What we built with it

**The account:** a BasicAccount (from the official BasicFactory `0xd0B7fb73518a6F02A06213c909EcB9F410C48Da8`) at `0x3E42928aA843b80a9b29498e417B67B132E1e2a0` guards one thing, the supplier payout record (`accepted.payout`) on our ENS name.

**How it's set up:**
- **Guard:** owner-signed config batches register `setText(bytes,string,string)` as the operation `ENS_SET_TEXT`, and whitelist the ENS resolver as its only target.
- **RBAC:** OWNER may only **sign** that operation. BROADCASTER (our agent) may only **execute** it.
- **ENS side:** the ENS resolver gives the account `ROLE_SET_TEXT`, so it is the only writer of the payout record besides the name admin.

**Results:**
- **Rejected:** a payout change signed by the agent itself (it tried to redirect funds to `0x…dEaD`) reverts on-chain with `SignerNotAuthorized(agent)` ([tx](https://sepolia.etherscan.io/tx/0x95069b2fe2cb3e3b2d97b94efc342a9276ae246dbd5f573c5d287bbc2356fc01)). The record is unchanged.
- **Allowed:** an owner-signed EIP-712 meta-transaction, broadcast by the agent through `requestAndApproveExecution`, applied straight away with no timelock wait ([tx](https://sepolia.etherscan.io/tx/0x90b5067e596c27928ccf18219a76ca18dc91a5c62a6d749541d8dfa5c4b16669)).

## What worked well

- The **request-and-approve meta-transaction** path is exactly the right primitive for agents. The agent can carry a change but can never author one.
- **Role and guard separation** (sign vs execute, per selector, per target) let us express "only the human can change where money goes" in two small batches.
- **`readInnerOutcomes` / `waitForTransactionAndAssertInner`** saved us: without them, a failed inner call looks like a successful transaction.
- **`explainError`** decoded `SignerNotAuthorized(signer)` cleanly for our logs and demo.
- **Discoverability:** official addresses in `official-deployed-addresses.json`, plus `resolveOfficialNetwork` and `getOfficialBasicMint`, made the factory easy to find without guessing.

## Problems we hit (with what fixed them)

1. **The SDK gas estimate starves the inner call.** The outer transaction succeeds while the inner execution fails with out-of-gas. We saw this on txs `0x30a438b7…` and `0xdbea2b35…`; `cast run` showed OutOfGas. Fix: pass an explicit `gas` (we used 15M) and always assert the inner status.
   - Suggestion: make the SDK add a margin for the inner call by default, or warn when the inner status is FAILED.
2. **Minting a BasicAccount costs about 77.3M gas** (`cast estimate`). Public RPCs that cap `eth_call` gas, such as PublicNode, can't simulate it. Only the Tenderly gateway worked for us.
   - Suggestion: document the gas cost and an RPC that works, or offer a lighter clone path.
3. **A docs example signs with `signMessage` (EIP-191)**, but the contracts verify EIP-712. We had to use `MetaTransactionSigner.signMetaTransactionWithWallet`. Fixing the getting-started example would save others time.
4. **The operation type is `keccak256(operationName)`.** We found this only by reading `EngineBlox.sol` (around line 1266). One sentence in the guard-controller docs would help.
5. **The timelock minimum is 1 day for BasicAccount.** That's fine for us, because the signed meta-transaction path doesn't inherit the delay, but it took reading several pages to confirm that.
6. **There are no monetary limits in the account.** That is expected, and we enforce spend caps in our own PolicyGuard on Hedera, but a short "what Bloxchain does not do" note would help integrators scope it.

7. **Adding the time-lock path to an existing guarded function takes three batches.** We had to remove the role grants, unregister and re-register the function with more actions, then re-grant. There is no "update supported actions" config action. The requester also needs `EXECUTE_TIME_DELAY_REQUEST` on `executeWithTimeLock` itself, which we found by reading `_validateExecutionAndHandlerPermissions`. That grant is not revocable.
   - Suggestion: an UPDATE_FUNCTION action, plus a docs note on the two-selector permission check.
   - Result: the agent's time-locked request is pending ([tx](https://sepolia.etherscan.io/tx/0x4327f00ebda7523e0f95cb932cf9bfc57a2d11b86c070540e118422bdb540a4e)), its approval attempt reverted with `NoPermission` ([tx](https://sepolia.etherscan.io/tx/0xe37eac3b223b2762ddd7d197ba738255932ce3d6cb81ffa263f34ff3a7dce3f8)), and the owner's early approval gives `BeforeReleaseTime`.

## Would we use it again?

Yes, as the human-approval layer for anything that redirects money: payout accounts, mandate changes, and limit changes. Our wish list:
- safe gas defaults for meta-transaction execution
- a cheaper account deployment
- one complete end-to-end example (guard batch → RBAC batch → signed request-and-approve) in the docs.

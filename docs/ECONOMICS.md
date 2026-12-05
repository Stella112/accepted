# Economics

All amounts below are testnet values, and every counterparty is builder-owned. **tUSD** is a test token the builder minted (6 decimals), and buyer escrow is funded by the builder. These figures show that the mechanism works. They are not revenue from customers.

## How the underwriter earns and spends

| Flow | Direction | Asset | Mechanism |
|---|---|---|---|
| Discount spread | earn | tUSD | The pool advances `advance − discount` to the supplier and collects the full advance at the due date (HIP-1215) |
| Late fee | earn | tUSD | `Collection.collect` adds `lateFeeBps` (200 bps) when the invoice is collected after the due date + grace period |
| Paid verification | earn | HBAR | `GET /verify/{id}` costs 0.1 HBAR over x402 and is paid to the underwriter's account `0.0.11744751` |
| Buyer risk data | spend | HBAR | 0.05 HBAR per call over x402 to a separate data service (operator account `0.0.10483052`, builder-owned) |
| Gas + HCS | spend | HBAR | Contract calls (`fund()` with a nested HIP-1215 schedule is the largest) and HCS messages |

## Price of urgency (implemented in `agents/lib/risk.ts`)

`quote = funding cost + expected credit loss + operating cost + liquidity premium + service margin`, capped at the seller-signed maximum discount.

- **funding cost:** advance × 800 bps/yr × tenor
- **expected loss:** advance × PD × LGD. The PD prior is 100 bps; LGD is 40%. The reflect step updates PD per buyer group.
- **operating cost:** 2 tUSD per decision, ×3 when the HBAR runway is LOW (adaptive pricing)
- **liquidity premium:** 150 bps for an urgent seller. In T5 this gave 225 bps against a seller maximum of 250.
- **service margin:** 30 bps

## Measured on testnet (2026-12-05)

**Pool totals, read from the FundingPool contracts by `scripts/phase7/evidence.ts`:**

| Pool | Cash (tUSD) | `totalDiscountEarned` | `totalLateFeesEarned` |
|---|---|---|---|
| Underwriter `0xa621…28d4` | 102,949 | 2,749 | 200 |
| Competing lender `0x7363…c7ab` | 100,045.6 | 45.6 | 0 |

**HCS ledger rows (topic `0.0.11745253`), signed by the underwriter:**

| Source | Kind | Total |
|---|---|---|
| discount-spread (reflected obligations) | REVENUE | 2,449 tUSD |
| x402:verify | REVENUE | 0.1 HBAR (tx `0.0.9185802@1796483992.610032388`) |
| x402:risk-data | COST | 0.05 HBAR (tx `0.0.9185802@1796483998.668807947`) |
| runway-snapshot | info | 27.79 HBAR, status OK |

The on-chain total discount (2,749) is higher than the ledger total (2,449). The ledger only books obligations that the reflect step has processed, and earlier Phase 2 and Phase 3 gate fundings were never reflected.

**Gas is not yet booked:** ledger rows cover x402 flows and tUSD income only. Gas and HCS fees are visible on HashScan for each account, but no ledger row records them.

## Runway (`agents/lib/runway.ts`)

| HBAR balance | Status | Behaviour |
|---|---|---|
| ≥ 20 | OK | normal pricing |
| 5 to 20 | LOW | operating cost in quotes ×3 |
| < 5 | SHUTDOWN | hard Challenger objection, so the agent stops funding and publishes NOT_FUNDED |

The LOW and SHUTDOWN paths are unit-tested. The live balance has stayed at OK.

## Who is builder-owned

All of the following are builder-owned:

- every account in `config/accounts.sepolia.json`: deployer, owner, underwriter, challenger, buyer, seller and the competing lender (these use the same keys on Hedera EVM)
- the Hedera operator account `0.0.10483052`, which pays the HCS fees and runs the data service
- both FundingPools and the buyer escrow.

**No external (non-builder) revenue has been earned yet.** Every ledger row carries `counterpartyTag: "builder-owned"`.

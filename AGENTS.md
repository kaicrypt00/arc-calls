# Arc Calls — Autonomous Agents & Resolvers

Arc Calls operates three zero-server automation pipelines entirely on **GitHub Actions**: an autonomous AI trading agent (**Arc Agent 001**), an **X / Social Metrics Resolver**, and an **Ecosystem Onchain Resolver**.

---

## Workflow Overview

| Workflow | Script | Cron Schedule | Role & Contract Privilege |
|---|---|---|---|
| `agent-bet.yml` | `agent/agent.js` | Daily · `08:00 UTC` | Places a `0.1 USDC` call on an active market (unprivileged user wallet; `concurrency` protected) |
| `agent-claim.yml` | `agent/claim.js` | Daily · `20:00 UTC` | Claims pending settled winnings/refunds and recomputes leaderboard from `bets` rows (`concurrency` protected) |
| `agent-setup.yml` | `agent/setup.js` | Manual trigger | Mints Arc Agent 001's `ProfileRegistry` identity and approves `BettingPool` |
| `x-resolver.yml` | `agents/x-resolver.js` | Every `30 min` (`*/30 * * * *`) | Evaluates X conditions and calls `lockBetting(id)` via **Lock-Only Resolver** (`concurrency` protected) |
| `ecosystem-resolver.yml` | `agents/ecosystem-resolver.js` | Hourly at `:30` (`30 * * * *`) | Evaluates Arc Blockscout stats & RPC block height and calls `lockBetting(id)` via **Lock-Only Resolver** (`concurrency` protected) |

---

## Directory Layout

```text
agent/                         ← Arc Agent 001 (Autonomous AI Trader)
├── agent.js                   ← Market selection, OpenRouter inference, placeBet
├── claim.js                   ← Post-settlement claimWinnings / claimRefund & DB sync
├── setup.js                   ← One-time profile mint & USDC approval
└── package.json               ← Standalone dependencies (viem, @supabase/supabase-js)

agents/                        ← Lock-Only Condition Resolvers
├── x-resolver.js              ← Social trigger monitor (fxtwitter API)
├── ecosystem-resolver.js      ← On-chain Arc Mainnet monitor (Blockscout v2 API)
└── package.json               ← Standalone dependencies (viem, @supabase/supabase-js)

.github/workflows/
├── agent-bet.yml
├── agent-claim.yml
├── agent-setup.yml
├── x-resolver.yml
└── ecosystem-resolver.yml
```

---

## 1. Arc Agent 001 (`agent/`)

Arc Agent 001 participates transparently in markets as a standard unprivileged wallet (`0x50f7067035972795fc9970be26a6489b10065343`). It holds zero admin or resolver privileges on `BettingPool`.

### Daily Bet Flow (`agent/agent.js`)
1. Checks Arc USDC balance including a `0.005 USDC` native gas buffer before scanning markets.
2. Queries open markets in `predictions_display` whose deadline has not passed (`now < deadline`).
3. Deduplicates against both Supabase `bets` and on-chain `BettingPool.getUserBet(id, agent)` (idempotently upserting missing rows using authoritative on-chain call amount).
4. Verifies `!isBettingLocked(id)` on-chain.
5. Evaluates market title, description, pool odds, and deadline using OpenRouter (`openrouter/auto` with a 20s timeout, free-tier fallbacks, and heuristic fallback).
6. Ensures `MAX_UINT256` USDC allowance on `BettingPool` (verifying `approve` did not revert), submits `placeBet(id, side, 100_000n)` (`0.1 USDC`), upserts the position in `bets`, syncs pool totals from `BettingPool.getPrediction(id)`, and recomputes leaderboard stats deterministically from `bets` rows.

### Daily Claim Flow (`agent/claim.js`)
1. Scans `pending` bets in Supabase for `0x50f7067035972795fc9970be26a6489b10065343` (and queries on-chain `getPrediction(id)` if DB status is still `open` or `locked`, syncing newly settled/refunded outcomes immediately).
2. Reads on-chain `getUserBet` and `getClaimableAmount` (net payout after the 3% profit fee).
3. Executes `claimWinnings(id)` on wins, `claimRefund(id)` on refunded markets, checks `receipt.status !== 'reverted'`, and deterministically recomputes `leaderboard` stats from `bets`.

---

## 2. Lock-Only Automated Resolvers (`agents/`)

Both resolver bots authenticate with `RESOLVER_ADMIN_KEY`, mapped to the dedicated on-chain `resolver` address (`0x46f8Fe82c99dc96494a88F9c9D4a2647FFBCa874`). Before evaluating external triggers or sending `lockBetting(id)`, both resolvers read `BettingPool.getPrediction(id)` on-chain and self-heal Supabase `predictions_display` state cleanly if the market is already locked or settled on-chain.

> **Security Model (Least Privilege):** `BettingPool.sol` restricts the `resolver` address strictly to `lockBetting(id)` via `onlyAdminOrResolver`. Even if CI/CD credentials were exposed, the resolver wallet cannot unlock markets, declare winners, trigger refunds, or alter the `treasury` / `resolver` configuration. Cold admins (`ADMIN_ONE` / `ADMIN_TWO`) review verified triggers and finalize settlement via `declareWinner(id, side)`.

### X Resolver (`agents/x-resolver.js`)
Monitors predictions with an `x_monitor` JSONB configuration using fxtwitter API endpoints (2 retry attempts, 5-minute retry interval, 15-minute job timeout). `arc-sync` enforces mutual exclusivity between `x_monitor` and `eco_monitor` so two resolvers never race on the same market.

| Condition Type | Evaluation Behavior |
|---|---|
| `follower_count` | Locks market when monitored account meets/exceeds target followers |
| `tweet_count` | Locks market when account post count reaches threshold |
| `pfp_change` | Detects profile avatar URL hash/path modification |
| `verification_change` | Detects verification badge state change |
| `new_post` | Detects new post after monitor activation timestamp |
| `new_integration` | Scans latest posts for new ecosystem partner integration announcements |
| `new_topic` | Scans latest posts for new topic/channel launch announcements |
| `next_tweet_views`, `next_tweet_likes`, `next_tweet_reposts`, `next_tweet_replies` | Tracks the first post published after activation until its target engagement metric meets the threshold |
| `post_views`, `post_likes`, `post_reposts`, `post_replies` | Tracks a specific tweet URL until its target engagement metric meets the threshold |

### Ecosystem Resolver (`agents/ecosystem-resolver.js`)
Queries live Arc Mainnet metrics via `https://api.blockscout.com/5042/api/v2` and directly from Arc RPC (`getBlockNumber()`). Runs up to 3 retries × 30-second intervals within the 25-minute job timeout:

| Condition Type | Data Source |
|---|---|
| `total_transactions` | Blockscout `/stats → total_transactions` |
| `total_addresses` | Blockscout `/stats → total_addresses` |
| `daily_transactions` | Blockscout `/stats → transactions_today` |
| `total_blocks` | Arc RPC `eth_blockNumber` (free, no Blockscout rate limit) |
| `verified_contracts` | Blockscout `/smart-contracts` cursor pagination count |

Every run writes a structured diagnostic entry to `x_monitor_logs` for auditability inside `AdminPage`.

---

## GitHub Actions Secrets

Configure these under **Repository Settings → Secrets and variables → Actions**:

| Secret | Required By | Purpose |
|---|---|---|
| `AGENT_WALLET_KEY` (or `AGENT_PRIVATE_KEY`) | `agent-bet`, `agent-claim`, `agent-setup` | Private key for Arc Agent 001 (`0x50f7067035972795fc9970be26a6489b10065343`) |
| `OPENROUTER_API_KEY` | `agent-bet` | OpenRouter inference API key |
| `RESOLVER_ADMIN_KEY` | `x-resolver`, `ecosystem-resolver` | Private key for Lock-Only Resolver (`0x46f8Fe82c99dc96494a88F9c9D4a2647FFBCa874`) |
| `SUPABASE_URL` | All workflows | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | All workflows | Service-role key for database updates (mandatory — `anon` key has zero write access under RLS lockdown) |
| `BETTING_POOL_ADDRESS` | All workflows | `0xd4353211Ae6A3056DF26AEaB6b65A2A0Ef8D8530` |
| `BLOCKSCOUT_API_KEY` | `ecosystem-resolver` | Optional Blockscout API key to avoid public rate limits |

---

## Protocol Addresses (Arc Mainnet · Chain ID `5042`)

| Role / Contract | Address |
|---|---|
| **BettingPool** | `0xd4353211Ae6A3056DF26AEaB6b65A2A0Ef8D8530` |
| **ProfileRegistry** | `0xBc199573Bfaea3c3Ee55c55B090C518ed82385Ce` |
| **AchievementRegistry** | `0x9c703A763c81e74aE84DB3a7F6D88E87F0D60d91` |
| **Protocol Treasury** | `0x62B5321327AD09b64Afd0815af0D0e09AB3c82B3` |
| **Resolver Bot (Lock-Only)** | `0x46f8Fe82c99dc96494a88F9c9D4a2647FFBCa874` |
| **Arc Agent 001 (Trader)** | `0x50f7067035972795fc9970be26a6489b10065343` |
| **USDC (Native & ERC-20)** | `0x3600000000000000000000000000000000000000` |

# Arc Calls — System Architecture

Technical architecture reference for the **Arc Calls Protocol** on **Arc Mainnet (Chain ID: 5042)**.

---

## High-Level System Overview

```
┌──────────────────────────────────────────────────────────────────────┐
│                     Frontend (React + Vite + TS)                     │
│  Landing │ Markets │ Leaderboard │ Profile │ Docs │ Legal │ Admin    │
└────┬──────────────────────────────┬─────────────────────────┬────────┘
     │ wagmi / RainbowKit           │ viem (Session EOA)      │ Supabase JS (anon, READ-ONLY)
     ▼                              ▼                         ▼
┌─────────────────────┐   ┌────────────────────────┐   ┌───────────────────────────────────────┐
│ Main Wallet (EOA)   │   │ Arc Mainnet (5042)     │   │ Supabase (Postgres)                   │
│ Signs activation    │   │ • BettingPool          │   │ anon key: SELECT only (RLS enforced)  │
│ msg once (no gas)   │   │ • ProfileRegistry      │   │ • predictions_display / bets          │
└─────────────────────┘   │ • AchievementRegistry  │   │ • leaderboard / profiles              │
                          │ • Native USDC          │   │ • x_monitor_logs / templates          │
                          └──────────▲─────────────┘   └──────────▲────────────────────────────┘
                                     │                            │  service_role (writes only)
                          ┌──────────┴────────────────────────────┴────────────┐
                          │     arc-sync Edge Function (Supabase Deno)         │
                          │  Verifies every write against Arc Mainnet on-chain  │
                          │  (tx receipts, event logs, contract reads)          │
                          │  Uses SUPABASE_SERVICE_ROLE_KEY server-side only    │
                          └────────────────────────────────────────────────────┘
                                     │
                          ┌──────────┴────────────────────────────────────────┐
                          │        GitHub Actions (Node.js 22 Workers)         │
                          │  • x-resolver.js        → Lock-Only Resolver       │
                          │  • ecosystem-resolver   → Lock-Only Resolver       │
                          │  • agent.js / claim.js  → Arc Agent 001 (Trader)   │
                          └────────────────────────────────────────────────────┘
```

---

## Smart Contracts (Arc Mainnet · Chain ID `5042`)

### 1. `BettingPool` — `0xd4353211Ae6A3056DF26AEaB6b65A2A0Ef8D8530`
Core non-custodial pari-mutuel prediction engine holding USDC market collateral.

| Function | Access | Description |
|---|---|---|
| `createPrediction(_title, _description, _bannerUrl, _deadline)` | `onlyAdmin` | Creates a new market (`_deadline > block.timestamp`). |
| `lockBetting(id)` | `onlyAdminOrResolver` | Transitions `OPEN → LOCKED` immediately upon trigger. |
| `unlockBetting(id)` | `onlyAdmin` | Re-opens a `LOCKED` market (`LOCKED → OPEN`). |
| `extendDeadline(id, newDeadline)` | `onlyAdmin` | Extends deadline on `OPEN` or `LOCKED` markets. |
| `refundPrediction(id)` | `onlyAdmin` | Moves `OPEN`/`LOCKED` market to `REFUNDED` (0% fee). |
| `declareWinner(id, winningSide)` | `onlyAdmin` | Requires `LOCKED` (or `OPEN` past `deadline`). Auto-refunds if either pool is `0`. |
| `placeBet(id, side, amount)` | `nonReentrant` | Commits `>= 0.1 USDC` (`100_000` raw) while `OPEN` and `block.timestamp < deadline`. |
| `claimWinnings(id)` | `nonReentrant` | Pays `netPayout` to winner and `3%` profit fee to `treasury`. |
| `claimRefund(id)` | `nonReentrant` | Returns `100%` of original call amount on `REFUNDED` markets (`0%` fee). |
| `setTreasury(_treasury)` | `onlyAdmin` | Updates treasury destination (non-zero, non-contract). |
| `setResolver(_resolver)` | `onlyAdmin` | Updates lock-only resolver address (non-zero, non-contract). |
| `getPrediction(id)` | `view` | Returns full `Prediction` struct. |
| `getUserBet(id, user)` | `view` | Returns `(side, amount, claimed)`. |
| `isBettingLocked(id)` | `view` | Returns `true` if status != `OPEN` or `block.timestamp >= deadline`. |
| `getClaimableBreakdown(id, user)` | `view` | Returns `(grossPayout, fee, netPayout)`. |
| `getClaimableAmount(id, user)` | `view` | Returns `netPayout` after the 3% profit fee. |
| `getBetCount(user)` | `view` | Total calls placed by address (consumed by `AchievementRegistry`). |
| `getBettors(id)` / `getAllIds()` | `view` | Enumerates market bettors and prediction IDs. |

**Status lifecycle:** `OPEN (0) → LOCKED (1) → YES_WINS (2) | NO_WINS (3)` or `REFUNDED (4)`

**Pari-Mutuel & Profit-Only Fee Math:**
```text
grossPayout = (callAmount * totalPool) / winningPool
profit      = grossPayout > callAmount ? grossPayout - callAmount : 0
fee         = (profit * 300) / 10_000        // 3% on profit only; 0% on refunds
netPayout   = grossPayout - fee
```

---

### 2. `ProfileRegistry` — `0xBc199573Bfaea3c3Ee55c55B090C518ed82385Ce`
On-chain identity registry mapping wallets to display metadata.

| Function | Access | Description |
|---|---|---|
| `mintProfile(name, bio, pfpHash, xUsername)` | anyone | Mints one immutable-ownership profile per wallet. |
| `updateProfile(name, bio, pfpHash, xUsername)` | profile owner | Updates profile fields. |
| `getProfile(wallet)` / `hasProfile(wallet)` | `view` | Reads profile fields or existence status. |
| `totalProfiles()` | `view` | Returns global minted profile count. |

---

### 3. `AchievementRegistry` — `0x9c703A763c81e74aE84DB3a7F6D88E87F0D60d91`
Non-transferable on-chain badge registry querying `BettingPool.getBetCount(wallet)`.

| Badge | ID | Threshold (`getBetCount`) |
|---|---|---|
| `STARTER` | `0` | `1` call |
| `CALLER` | `1` | `10` calls |
| `ORACLE` | `2` | `100` calls |
| `OG` | `3` | `500` calls |

| Function | Access | Description |
|---|---|---|
| `mintBadge(badge)` | anyone | Mints unlocked badge if `getBetCount(msg.sender) >= threshold`. |
| `setBettingPool(_bettingPool)` | `onlyAdmin` | Points badge queries to the active `BettingPool` contract. |
| `getAllBadges(wallet)` / `getEligibleBadges(wallet)` | `view` | Reads minted and claimable badge state. |

---

## Frontend Structure

```text
src/
├── main.tsx                    App bootstrap, Wagmi/RainbowKit/Context provider tree
├── App.tsx                     Routes (/, /calls, /leaderboard, /profile, /docs, /terms, /privacy, /risk, /admin)
├── config.ts                   Arc Mainnet (5042) wagmi chain & WalletConnect configuration
├── constants.ts                Contract addresses, admin wallets, SIGN_MESSAGE, MIN_BET_RAW (0.1 USDC)
├── abis.ts                     Typed ABIs for BettingPool, ProfileRegistry, AchievementRegistry, ERC20
├── lib/
│   ├── arcSync.ts              Signed/verified Edge sync client, admin 30m session cache, cache invalidation
│   └── supabase.ts             Supabase client (SELECT-only anon) & TypeScript schema interfaces
├── utils/format.ts             Odds math, USDC decimal validation, safeImageUrl allowlist, formatting
├── contexts/
│   ├── SessionWalletContext.tsx Deterministic wallet derivation, gas-aware MAX send, revert-checked USDC approval
│   ├── ProfileContext.tsx      On-chain profile resolution, auto-reconciliation & mint modal state
│   ├── DataPrefetchContext.tsx 5-minute TTL cache for predictions & leaderboard
│   ├── ToastContext.tsx        Transaction lifecycle notifications (pending/confirmed/failed)
│   └── SoundContext.tsx        Audio cues and toggle state
├── components/
│   ├── ArcLogo.tsx             Metallic triangle symbol & horizontal lockup renderer
│   ├── AppLoader.tsx           Initial hydration loading screen
│   ├── Navbar.tsx              Navigation, Session Wallet popover, deposit/withdraw controls
│   ├── Footer.tsx              Single-row protocol footer bar with Docs, Contracts, Explorer, Community & Legal links
│   ├── ParticleBackground.tsx  Ambient canvas background
│   ├── SoundToggleButton.tsx   Audio control toggle
│   ├── MintProfileModal.tsx    Avatar upload, on-chain minting & retry-safe DB sync
│   ├── EditProfileModal.tsx    Profile update modal with UTF-8 byte & raster image validation
│   ├── PredictionCard.tsx      On-chain status/odds, estimated payout, 1-click placeBet, instant pool refresh & Profile redirect
│   ├── SettledTab.tsx          Paginated archive grid for resolved and refunded markets
│   ├── BadgesTab.tsx           Achievement milestone UI & wallet-switch-safe badge minting
│   └── ErrorBoundary.tsx       Graceful fault recovery wrapper
├── pages/
│   ├── LandingPage.tsx         Protocol hero, live active market/caller metrics, entry CTA
│   ├── CallsPage.tsx           Instant prefetch-seeded market browser (All / Onchain / Official / Settled)
│   ├── LeaderboardPage.tsx     Global Arena leaderboard ranked by live total P&L (with persistent Arc Agent 001 tracking)
│   ├── ProfilePage.tsx         Trader dashboard, claim/refund execution, payout breakdown popover (ⓘ), call healing & badges
│   ├── DocsPage.tsx            6-section interactive protocol reference (/docs)
│   ├── TermsPage.tsx           Terms of Service (/terms)
│   ├── PrivacyPage.tsx         Privacy Policy (/privacy)
│   ├── RiskPage.tsx            Risk Disclosure (/risk)
│   └── AdminPage.tsx           Protected admin console (Create + Saved Templates, Banner upload, Sync Market, Lock/Unlock, Declare, Extend, Refund, Resolvers)
```

Also see [`supabase/functions/arc-sync/index.ts`](./supabase/functions/arc-sync/index.ts) and [`supabase/security_lockdown.sql`](./supabase/security_lockdown.sql) for the verified write-gateway and Postgres RLS lockdown.

---

## Threat Model & Trust Boundaries

| Trust Boundary / Vector | Mitigation & Invariant |
|---|---|
| **Contract Treasury Custody** | `BettingPool.sol` exposes zero admin withdrawal or sweep functions; USDC reserves only move via `claimWinnings(id)` or `claimRefund(id)`. |
| **Session EOA vs Main Wallet** | Deterministic `ac_sw_*` session keys are derived locally from a zero-gas `SIGN_MESSAGE` signature, strictly limiting exposure to the user's deposited session float without touching main-wallet approvals. |
| **Lock-Only Resolver Compromise** | The automated bot key (`0x46f8...a874`) can only call `lockBetting(id)` (`onlyAdminOrResolver`). It cannot unlock, settle winners, trigger refunds, or alter `treasury`/`resolver`. |
| **Offchain DB / Storage Writes** | `PUBLIC`, `anon`, and `authenticated` hold `SELECT`-only Postgres privileges; `arc-sync` (`service_role`) validates Arc Mainnet receipts, contract state, and time-bounded EIP-191 signatures behind a `15 req/min` per-IP Postgres rate limit (`check_rate_limit`). |
| **Pari-Mutuel Integer Division** | Solidity `(callAmount * totalPool) / winningPool` truncates sub-micro-USDC remainders (`< 1e-6` USDC); all winning claims stay strictly solvent (`sum(grossPayout) <= totalPool`). |

---

## Deterministic Session Wallet

1. User connects their primary EOA via RainbowKit.
2. User signs the static activation message (`SIGN_MESSAGE` in `src/constants.ts`) — zero gas required.
3. Client computes `privateKey = keccak256(signature)` via `viem` and instantiates an isolated session EOA (`ac_sw_<mainAddress>`).
4. Signing the same message on any browser or device deterministically restores the exact same session address and USDC balance.
5. **Arc Gas Reserve Bridge:** On Arc Mainnet, native gas shares the underlying USDC balance (`18` wei decimals vs `6` ERC-20 decimals). `getMaxSendableUSDC` reserves estimated gas (`gasUnits * maxFeePerGas / 1e12` + 25% buffer) before sweeps so transfers never revert out-of-gas.

---

## Market Resolution & Settlement Pipeline

1. **Automated Trigger Locking (`Lock-Only Resolver`):**
   - `x-resolver.js` (`*/30 * * * *`) and `ecosystem-resolver.js` (`30 * * * *`) evaluate configured triggers via fxtwitter and Arc Blockscout v2 APIs / Arc RPC `getBlockNumber()`.
   - When triggered, the dedicated resolver key (`0x46f8Fe82c99dc96494a88F9c9D4a2647FFBCa874`) executes `BettingPool.lockBetting(id)` on-chain. A `triggered: true` log entry is written to `x_monitor_logs` **only after** `lockBetting(id)` confirms on-chain — never speculatively before, nor on deadline-expiry syncs or failed/reverted TXs — keeping Admin trigger analytics exact.
   - Both resolvers require `SUPABASE_SERVICE_ROLE_KEY` to write logs. Startup fails fast if this secret is missing (no silent `anon` fallback under RLS lockdown).
   - Because the resolver only holds `onlyAdminOrResolver` access on `lockBetting(id)`, it can never fabricate outcomes or move funds.
2. **Final Outcome Settlement (`Admin`):**
   - Cold admins (`ADMIN_ONE` / `ADMIN_TWO`) verify the outcome and invoke `BettingPool.declareWinner(id, side)` (enforced on-chain to require `LOCKED` or expired deadline).
   - If either opposing pool is `0`, `BettingPool` automatically marks the market `REFUNDED`.
3. **Claims:**
   - Winners call `claimWinnings(id)` to receive principal + `97%` of profit, while `3%` of profit flows atomically to `treasury`.
   - Refunded participants call `claimRefund(id)` for a `100%` principal return with `0%` fee.

---

## Supabase Schema

**Zero-Trust Security Model:** Under [`supabase/security_lockdown.sql`](./supabase/security_lockdown.sql), `PUBLIC`, `anon`, and `authenticated` have all table/sequence write and `TRUNCATE` privileges revoked at the PostgreSQL layer, leaving strictly `SELECT`-only access with RLS enabled across public tables, `api_rate_limits` locked exclusively to `service_role`, `public.predictions_display` enabled on `supabase_realtime` for live pool/status updates, and a single read-only Storage policy (`Public Read Banners & Avatars`). Every write (`INSERT` / `UPDATE` / `DELETE` / Storage upload) executes strictly inside `supabase/functions/arc-sync` (`verify_jwt = false` in `supabase/config.toml`) under a global `15 req/min` per-IP Postgres rate limit (`check_rate_limit`) using `SUPABASE_SERVICE_ROLE_KEY` server-side after validating Arc Mainnet receipts, smart contract state (`getUserBet`, `getPrediction`, `getProfile`), session wallet proofs (`mint_profile`, `update_profile`, `withdraw`), or time-bounded EIP-191 admin signatures. Interrupted syncs recover automatically via `heal_bet`, `sync_profile_from_chain`, `/admin` post-TX sync recovery, and `Sync Market` (`Market #` recovery, preserving historical bet `created_at` and existing `settled_at` timestamps across re-syncs).

| Table | Primary Key | Purpose |
|---|---|---|
| `profiles` | `wallet_address` | Cached on-chain profile metadata and avatars |
| `predictions_display` | `id` | Market metadata, pool totals, category (`community_calls` / `official_calls`), resolver JSONB configs |
| `bets` | `id` | User positions, side, call amount, tx hash, settlement result & net payout |
| `leaderboard` | `wallet_address` | Aggregated `total_calls`, `wins`, `losses`, `win_rate`, `total_pnl`, `total_volume` |
| `templates` | `id` | Saved market creation templates for admins |
| `x_monitor_logs` | `id` | Execution audit trail for `x-resolver` and `ecosystem-resolver` runs |
| `wallet_transactions` | `id` | Activity log for user claims, refunds, deposits, and admin actions |

**Storage Buckets:** `avatars` (profile images), `banners` (prediction market cover images).

---

## Environment Variables

| Variable | Scope | Description |
|---|---|---|
| `VITE_SUPABASE_URL` | Frontend | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Frontend | Supabase anonymous public key |
| `VITE_WALLETCONNECT_PROJECT_ID` | Frontend | WalletConnect Cloud project ID |
| `VITE_BETTING_POOL_ADDRESS` | Frontend | `0xd4353211Ae6A3056DF26AEaB6b65A2A0Ef8D8530` |
| `VITE_PROFILE_REGISTRY_ADDRESS` | Frontend | `0xBc199573Bfaea3c3Ee55c55B090C518ed82385Ce` |
| `VITE_ACHIEVEMENT_REGISTRY_ADDRESS` | Frontend | `0x9c703A763c81e74aE84DB3a7F6D88E87F0D60d91` |

See [`AGENTS.md`](./AGENTS.md) for GitHub Actions secret requirements.

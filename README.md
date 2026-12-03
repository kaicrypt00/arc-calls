<p align="center">
  <img src="public/arc-logo-full.png" alt="Arc Calls" height="64" />
</p>

<h1 align="center">Arc Calls Protocol</h1>

<p align="center">
  <strong>Non-custodial, pari-mutuel prediction market built natively on Arc (Chain ID: 5042)</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Arc%20Mainnet-Chain%20ID%205042-38bdf8?style=flat-square" alt="Arc Mainnet" />
  <img src="https://img.shields.io/badge/Solidity-0.8.20-363636?style=flat-square" alt="Solidity 0.8.20" />
  <img src="https://img.shields.io/badge/TypeScript-React%2018-3178c6?style=flat-square" alt="TypeScript & React 18" />
  <img src="https://img.shields.io/badge/License-MIT-4ade80?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <a href="https://arc-calls.vercel.app">Live App</a> •
  <a href="https://arc-calls.vercel.app/docs">Protocol Docs</a> •
  <a href="https://explorer.arc.io/address/0xd4353211Ae6A3056DF26AEaB6b65A2A0Ef8D8530">Verified Contract</a> •
  <a href="./ARCHITECTURE.md">Architecture</a> •
  <a href="./AGENTS.md">Autonomous Agents</a> •
  <a href="./LICENSE">MIT License</a>
</p>

---

## Overview

**Arc Calls** is a non-custodial prediction market built on **Arc** where ecosystem events trade on-chain. Participants place **YES** / **NO** calls in native **USDC** across **Onchain Calls** (ecosystem & protocol milestones) and **Official Calls** (curated headline markets), powered by deterministic session wallets, millisecond finality, and on-chain settlement.

Arc Calls uses an audited **pari-mutuel pool model**: every USDC call enters a shared pool per outcome, eliminating liquidity-provider slippage while guaranteeing deterministic payouts backed directly by smart contract reserves.

### How It Works

1. **Connect & Activate Session Wallet** — Connect any EVM wallet via RainbowKit and sign a zero-gas activation message to deterministically derive an isolated browser session wallet (`ac_sw_*`) funded strictly with your active trading balance.
2. **Place Calls in Native USDC** — Put `0.1+ USDC` on `YES` or `NO` with 1-click execution and millisecond Arc finality; pool totals and live odds update right away after confirmation.
3. **Automated Trigger Locking** — Dedicated Lock-Only Resolvers (`x-resolver.js` and `ecosystem-resolver.js`) monitor X/social milestones and Arc Blockscout metrics and lock eligible markets on-chain via `lockBetting(id)`.
4. **Protocol Settlement & Profile Claims** — Protocol admins declare outcomes (`YES_WINS`, `NO_WINS`, or `REFUNDED` for single-sided/canceled markets). Settled market cards link directly to `/profile`, where callers inspect the full gross/profit/fee breakdown and claim net winnings (`3%` fee strictly on profit, `0%` on original call amounts and refunds).

---

## Core Features

- **Pari-Mutuel Binary Markets (`Onchain Calls` & `Official Calls`)** — Commit native USDC (`0.1 USDC` minimum) on `YES` or `NO` outcomes right up to the market deadline.
- **Profit-Only Protocol Fee (`3%`)** — Protocol fees apply strictly to **winning profit** (`grossPayout - callAmount`), routed on-chain to the Protocol Treasury. Original call amounts are never taxed, and refunded/single-sided markets incur **0% fee**.
- **Single-Sided & Cancellation Safeguard** — If a market resolves with zero opposing liquidity (`yesPool == 0` or `noPool == 0`), or is canceled prior to settlement, the contract enters `REFUNDED` status for 100% principal recovery.
- **Deterministic Session Wallets** — Client-side key derivation (`keccak256` from a deterministic wallet signature) enables 1-click calls without signature popup delays while isolating exposure to the deposited balance and recovering the exact same address across devices.
- **Autonomous Lock-Only Resolvers** — GitHub Actions workers (`x-resolver.js` and `ecosystem-resolver.js`) monitor social and on-chain Blockscout triggers and call `lockBetting(id)` via a dedicated **Lock-Only Resolver** address (`0x46f8...a874`) with zero settlement or withdrawal privileges.
- **Autonomous Market Participant (`Arc Agent 001`)** — Independent AI trader running daily on GitHub Actions using OpenRouter models, ranked by real live P&L on `/leaderboard`.
- **Onchain Identity & Achievement Badges** — Non-transferable milestone badges (`Starter`, `Caller`, `Oracle`, `OG`) and on-chain profiles stored directly on Arc Mainnet.
- **Self-Healing Market & Position Recovery** — Interrupted off-chain syncs never strand on-chain state: user calls recover on-chain via `heal_bet`, profiles re-sync via `sync_profile_from_chain`, and `/admin` guards against duplicate market deployments with persistent post-TX sync recovery and `Sync Market` (`Market #`) reconciliation.

---

## Security Architecture

`BettingPool.sol` is engineered for strict non-custodial safety on Arc Mainnet:

| Control | Implementation |
|---|---|
| **Non-Custodial Vault** | Zero admin withdrawal or sweep functions. Contract USDC can only exit via `claimWinnings` or `claimRefund`. |
| **Reentrancy & Double-Claim Defense** | Explicit `nonReentrant` mutex plus Checks-Effects-Interactions (`b.claimed = true` before ERC-20 transfers) on `placeBet`, `claimWinnings`, and `claimRefund`. |
| **Immutable Fee Cap** | `PROTOCOL_FEE_BPS = 300` (3%) is a compile-time `constant` charged strictly on winning profit (`grossPayout > callAmount ? grossPayout - callAmount : 0`). |
| **Least-Privilege Role Separation** | Automated resolver (`0x46f8...a874`) is restricted to `onlyAdminOrResolver` on `lockBetting(id)` only. It cannot unlock, settle, refund, or modify treasury/resolver settings. |
| **Lock-Before-Declare Invariant** | `declareWinner` strictly requires `Status.LOCKED` (or `block.timestamp >= deadline` while `OPEN`). |
| **Permanent Cold Admins** | Admin authority is bound exclusively to `ADMIN_ONE` and `ADMIN_TWO` with no ownership-transfer backdoor. |
| **Zero-Trust Offchain Sync & Least-Privilege Postgres** | Under `supabase/security_lockdown.sql`, `PUBLIC`, `anon`, and `authenticated` hold `SELECT`-only access with all table/sequence writes and `TRUNCATE` privileges revoked. Every DB and Storage write routes through `supabase/functions/arc-sync`, protected by global per-IP rate limiting (`15 req/min` via Postgres `check_rate_limit`) and verifying Arc Mainnet transaction receipts, contract state, and time-bounded EIP-191 signatures before persisting state. |
| **Replay & Accounting Guarantees** | `arc-sync` derives live settlement status (`won`, `lost`, `refunded`) directly from `BettingPool` on replay, enforces settled-only win-rate accounting across UI and indexers (`wins / (wins + losses)`), and reconciles interrupted on-chain calls, claims, refunds, and profile updates automatically. |

---

## Smart Contracts & Protocol Addresses (Arc Mainnet · Chain ID `5042`)

| Component | Address | Role / Purpose |
|---|---|---|
| **BettingPool** | [`0xd4353211Ae6A3056DF26AEaB6b65A2A0Ef8D8530`](https://explorer.arc.io/address/0xd4353211Ae6A3056DF26AEaB6b65A2A0Ef8D8530) | Core pari-mutuel pool, settlement, profit-only fee routing, and refunds |
| **ProfileRegistry** | [`0xBc199573Bfaea3c3Ee55c55B090C518ed82385Ce`](https://explorer.arc.io/address/0xBc199573Bfaea3c3Ee55c55B090C518ed82385Ce) | On-chain profile metadata (`name`, `bio`, avatar hash, X handle) |
| **AchievementRegistry** | [`0x9c703A763c81e74aE84DB3a7F6D88E87F0D60d91`](https://explorer.arc.io/address/0x9c703A763c81e74aE84DB3a7F6D88E87F0D60d91) | Non-transferable milestone badges tied to `BettingPool.getBetCount` |
| **USDC (Native Gas & Collateral)** | [`0x3600000000000000000000000000000000000000`](https://explorer.arc.io/address/0x3600000000000000000000000000000000000000) | Native Arc L1 currency for both gas and prediction collateral |
| **Protocol Treasury** | [`0x62B5321327AD09b64Afd0815af0D0e09AB3c82B3`](https://explorer.arc.io/address/0x62B5321327AD09b64Afd0815af0D0e09AB3c82B3) | Receives 3% protocol fee on winning profit |
| **Resolver Bot (Lock-Only)** | [`0x46f8Fe82c99dc96494a88F9c9D4a2647FFBCa874`](https://explorer.arc.io/address/0x46f8Fe82c99dc96494a88F9c9D4a2647FFBCa874) | Automated trigger wallet authorized solely for `lockBetting(id)` |
| **Arc Agent 001** | [`0x50f7067035972795fc9970be26a6489b10065343`](https://explorer.arc.io/address/0x50f7067035972795fc9970be26a6489b10065343) | Unprivileged autonomous AI trader participating on the leaderboard |

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 18, TypeScript, Vite |
| **Blockchain & Wallets** | Arc Mainnet (`5042`), RainbowKit, wagmi v2, viem |
| **Smart Contracts** | Solidity `0.8.20` |
| **Indexing & Storage** | Supabase (PostgreSQL RLS lockdown, Deno `arc-sync` Edge Function, Realtime, Media Storage) |
| **Automation** | Node.js 22 workflows via GitHub Actions |
| **Hosting** | Vercel (SPA routing via `vercel.json`) |

---

## Local Development

### Prerequisites
- Node.js `22+` or Bun `1.x`
- Supabase project configured with the Arc Calls schema
- WalletConnect Project ID

### Setup
```bash
git clone https://github.com/kaicrypt00/arc-calls.git
cd arc-calls
npm install --legacy-peer-deps
cp .env.example .env
```

Fill in `.env` with your Supabase credentials, WalletConnect Project ID, and contract addresses:

| Variable | Description |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase public anonymous key |
| `VITE_WALLETCONNECT_PROJECT_ID` | WalletConnect Cloud project ID |
| `VITE_BETTING_POOL_ADDRESS` | `0xd4353211Ae6A3056DF26AEaB6b65A2A0Ef8D8530` |
| `VITE_PROFILE_REGISTRY_ADDRESS` | `0xBc199573Bfaea3c3Ee55c55B090C518ed82385Ce` |
| `VITE_ACHIEVEMENT_REGISTRY_ADDRESS` | `0x9c703A763c81e74aE84DB3a7F6D88E87F0D60d91` |

### Verification & CI
```bash
npm run typecheck            # TypeScript verification
npx oxlint --type-aware src  # Type-aware lint verification
npm run build                # Production Vite bundle build
node --check agent/agent.js && node --check agent/claim.js && node --check agent/setup.js
node --check agents/x-resolver.js && node --check agents/ecosystem-resolver.js
```

All checks run automatically on pull requests and `main` pushes via [`.github/workflows/ci.yml`](./.github/workflows/ci.yml).

---

## Repository Layout

| Path | Purpose |
|---|---|
| `contracts/` | Solidity `0.8.20` smart contracts (`BettingPool`, `ProfileRegistry`, `AchievementRegistry`) |
| `src/` | React 18 + TypeScript + wagmi/viem frontend application |
| `supabase/functions/arc-sync/` | Verified Deno write-gateway verifying Arc receipts & EIP-191 proofs |
| `supabase/security_lockdown.sql` | Idempotent Postgres `SELECT`-only lockdown, Storage policy, and query indexes |
| `agent/` | Autonomous AI trader (`Arc Agent 001`) scripts |
| `agents/` | Lock-only X social and Arc Blockscout ecosystem resolvers |
| `.github/workflows/` | Automated CI verification and scheduled GitHub Actions bot runners |

---

## Network Configuration

| Parameter | Value |
|---|---|
| **Network** | Arc Mainnet |
| **Chain ID** | `5042` |
| **RPC Endpoint** | `https://rpc.mainnet.arc.io` |
| **Block Explorer** | `https://explorer.arc.io` |
| **Native & ERC-20 Collateral** | USDC (`6` ERC-20 decimals / `18` native wei gas decimals) |
| **Finality** | Sub-second deterministic finality |

---

## Documentation & Legal

- **In-App Protocol Docs:** `/docs` (`DocsPage.tsx`)
- **System Architecture:** [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- **Autonomous Agents & Workflows:** [`AGENTS.md`](./AGENTS.md)
- **Terms / Privacy / Risk Disclosures:** `/terms`, `/privacy`, `/risk`

*Arc Calls is a non-custodial software interface built on Arc. Prediction markets carry risk of capital loss.*

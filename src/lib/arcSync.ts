import type { Account, Hex, WalletClient } from 'viem'
import { supabase } from './supabase'

export interface AdminAuthPayload {
  address: string
  expiresAt: string
  signature: Hex
}

const ADMIN_SESSION_PREFIX = 'arc_admin_auth_'

/**
 * Invokes the verified `arc-sync` Supabase Edge Function.
 * Throws a clean Error with the server's message if the call fails.
 */
export async function invokeArcSync<T = { ok: boolean }>(payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('arc-sync', {
    body: payload,
  })
  if (error) {
    const errObj = error as { message?: string; context?: Response }
    let msg = errObj.message || 'Sync request failed'
    try {
      const ctx = errObj.context
      if (ctx && typeof ctx.json === 'function') {
        const parsed = (await ctx.json()) as { error?: string }
        if (parsed?.error) msg = parsed.error
      }
    } catch { /* keep fallback message */ }
    throw new Error(msg)
  }
  const resp = data as { ok?: boolean; error?: string } | null
  if (resp?.error) throw new Error(resp.error)
  return data as T
}

/**
 * Signs a deterministic sync proof with the user's local session wallet (zero popup).
 */
export async function signSessionSync(
  account: Account,
  walletAddress: string,
  action: 'mint_profile' | 'update_profile' | 'withdraw',
  txHash: Hex,
): Promise<Hex> {
  const signMessage = account.signMessage
  if (!signMessage) throw new Error('Session wallet does not support signing')
  const message = `Arc Calls Sync\nAction: ${action}\nWallet: ${walletAddress.toLowerCase()}\nTx: ${txHash}`
  return signMessage({ message })
}

/**
 * Returns a cached 30-minute EIP-191 admin signature or prompts the admin wallet once.
 */
export async function getAdminAuth(
  walletClient: WalletClient,
  address: string,
): Promise<AdminAuthPayload> {
  const addrLower = address.toLowerCase()
  const key = ADMIN_SESSION_PREFIX + addrLower
  try {
    const raw = sessionStorage.getItem(key)
    if (raw) {
      const cached = JSON.parse(raw) as AdminAuthPayload
      // Reuse if at least 2 minutes remain before expiry
      if (new Date(cached.expiresAt).getTime() - Date.now() > 2 * 60 * 1000) {
        return cached
      }
    }
  } catch { /* ignore */ }

  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString()
  const message = `Arc Calls Admin Session\nAddress: ${addrLower}\nExpires: ${expiresAt}`
  const signature = await walletClient.signMessage({
    account: walletClient.account ?? (addrLower as `0x${string}`),
    message,
  })
  const auth: AdminAuthPayload = { address: addrLower, expiresAt, signature }
  try { sessionStorage.setItem(key, JSON.stringify(auth)) } catch { /* ignore */ }
  return auth
}

/**
 * Clears cached UI state in localStorage so ProfilePage, CallsPage, and Leaderboard stay fresh.
 */
export function invalidateClientCaches(walletAddress?: string) {
  try {
    localStorage.removeItem('arc_cache_predictions_all')
    localStorage.removeItem('arc_cache_leaderboard_top50')
    if (walletAddress) {
      localStorage.removeItem('arc_profile_stats_' + walletAddress.toLowerCase())
    }
  } catch { /* ignore */ }
}

/**
 * Converts a File (max 5MB) to raw base64 (without data URL prefix) for admin banner upload.
 */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : ''
      const idx = res.indexOf(',')
      resolve(idx >= 0 ? res.slice(idx + 1) : res)
    }
    reader.onerror = () => reject(new Error('Failed to read file'))
    reader.readAsDataURL(file)
  })
}

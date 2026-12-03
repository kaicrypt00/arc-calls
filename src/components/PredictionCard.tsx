import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { parseUnits, formatUnits } from 'viem'
import { useAccount } from 'wagmi'
import { useConnectModal } from '@rainbow-me/rainbowkit'
import { useSessionWallet, publicClient, writeContract, getMaxFeePerGas } from '../contexts/SessionWalletContext'
import { useProfile } from '../contexts/ProfileContext'
import { useToast } from '../contexts/ToastContext'
import { supabase, type DbPrediction } from '../lib/supabase'
import { invokeArcSync, invalidateClientCaches } from '../lib/arcSync'
import { BETTING_POOL_ADDRESS, USDC_ADDRESS, USDC_DECIMALS, MIN_BET_DISPLAY, EVENT_BET_PLACED } from '../constants'
import { BETTING_POOL_ABI, ERC20_ABI } from '../abis'
import { EXPLORER_URL } from '../config'
import { calcOdds, validateBetAmount, formatPublishDate, safeImageUrl } from '../utils/format'
import { IconArrowRight, IconCheck, IconExternalLink, IconLock, IconRefund, IconSparkle, IconTrophy, IconXMark } from './Icons'

function formatBetError(err: unknown): string {
  const raw = (err as Error)?.message || String(err)
  const lower = raw.toLowerCase()
  if (
    lower.includes('erc20') ||
    lower.includes('transfer amount exceeds') ||
    lower.includes('insufficient') ||
    lower.includes('low funds') ||
    lower.includes('exceeds balance')
  ) {
    return 'Your Arc Session Wallet has low funds. Please deposit USDC to place calls.'
  }
  if (lower.includes('already placed a bet') || lower.includes('already placed')) {
    return 'You have already placed a call on this market.'
  }
  if (lower.includes('bets are locked') || lower.includes('lockout') || lower.includes('deadline passed') || lower.includes('prediction not open')) {
    return 'Calling is closed for this market.'
  }
  if (lower.includes('below minimum')) {
    return 'Minimum call amount is 0.1 USDC.'
  }
  if (lower.includes('user rejected') || lower.includes('rejected')) {
    return 'Transaction was cancelled.'
  }
  const match = raw.match(/reverted with the following reason:\s*(.+?)(?:\n|$)/i)
  if (match && match[1]) {
    return match[1].trim()
  }
  return raw.slice(0, 85)
}

interface Props {
  prediction: DbPrediction
  onUpdate?: () => void
}

// -- DescriptionText -----------------------------------------------------------
function DescriptionText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false)
  if (!text) return null
  const isLong = text.length > 150 || text.split('\n').length > 3
  if (!isLong) {
    return (
      <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
        {text}
      </div>
    )
  }
  const display = expanded ? text : text.slice(0, 150).trim() + '... '
  return (
    <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
      <span>{display}</span>
      <button
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setExpanded(v => !v) }}
        style={{ background: 'none', border: 'none', color: 'var(--accent-bright)', fontSize: 12, fontWeight: 600, cursor: 'pointer', marginLeft: 4, padding: 0 }}
      >
        {expanded ? 'Show less' : 'Read more'}
      </button>
    </div>
  )
}

// -- RealTimeLabel ------------------------------------------------------------
function RealTimeLabel() {
  const [hovered, setHovered] = useState(false)

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        position: 'relative',
        cursor: 'help',
      }}
      onClick={() => setHovered(h => !h)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* ? badge on the left side of Real-time */}
      <span
        style={{
          width: 15,
          height: 15,
          borderRadius: '50%',
          background: hovered ? 'rgba(228, 232, 236, 0.14)' : 'rgba(228, 232, 236, 0.06)',
          border: `1px solid ${hovered ? 'rgba(228, 232, 236, 0.45)' : 'rgba(228, 232, 236, 0.22)'}`,
          color: hovered ? '#FFFFFF' : 'var(--text-secondary)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          userSelect: 'none',
          cursor: 'help',
          transition: 'all 150ms ease',
        }}
      >
        <svg
          width="10"
          height="10"
          viewBox="0 0 16 16"
          fill="currentColor"
          style={{ display: 'block' }}
        >
          <path
            fillRule="evenodd"
            d="M4.475 5.458c-.284 0-.514-.237-.47-.517C4.28 3.24 5.576 2 7.825 2c2.25 0 3.767 1.36 3.767 3.215 0 1.344-.665 2.288-1.79 2.973-1.1.659-1.414 1.118-1.414 2.01v.03a.5.5 0 0 1-.5.5h-.77a.5.5 0 0 1-.5-.495l-.003-.205c0-1.282.59-2.072 1.76-2.776 1.055-.63 1.488-1.272 1.488-2.037 0-1.258-.946-2.03-2.336-2.03-1.402 0-2.222.846-2.42 2.03a.502.502 0 0 1-.497.438H4.475zM7.5 12.5a1 1 0 1 1 0 2 1 1 0 0 1 0-2z"
          />
        </svg>
      </span>

      {/* Real-time text on the right — flush with right margin under DEADLINE */}
      <span className="font-mono" style={{ fontSize: 14, color: 'var(--text-primary)', fontWeight: 600 }}>
        Real-time
      </span>

      {/* Tooltip — anchored to right edge, light white/frosted glass aesthetic */}
      {hovered && (
        <div
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 10px)',
            right: 0,
            width: 'min(240px, calc(100vw - 48px))',
            background: 'rgba(10, 16, 26, 0.98)',
            border: '1px solid rgba(228, 232, 236, 0.16)',
            borderRadius: 10,
            padding: '12px 14px',
            boxShadow: '0 12px 36px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.06)',
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
            zIndex: 200,
            pointerEvents: 'none',
            textAlign: 'left',
          }}
        >
          {/* Caret pointing directly down at the ? badge */}
          <div
            style={{
              position: 'absolute',
              bottom: -5,
              right: 86,
              width: 8,
              height: 8,
              background: 'rgba(10, 16, 26, 0.98)',
              border: '1px solid rgba(228, 232, 236, 0.16)',
              borderTop: 'none',
              borderLeft: 'none',
              transform: 'rotate(45deg)',
            }}
          />
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              marginBottom: 8,
              paddingBottom: 8,
              borderBottom: '1px solid rgba(228, 232, 236, 0.1)',
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: 'rgba(228, 232, 236, 0.85)',
                boxShadow: '0 0 6px rgba(228, 232, 236, 0.4)',
                display: 'inline-block',
                flexShrink: 0,
              }}
            />
            <span style={{ fontSize: 12, fontWeight: 600, color: '#E4E8EC', letterSpacing: '0.01em' }}>
              Real-time monitoring
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: 'rgba(228, 232, 236, 0.75)', lineHeight: 1.55 }}>
            Continuously monitored and resolves the instant the triggering condition occurs.
          </p>
        </div>
      )}
    </div>
  )
}

export default function PredictionCard({ prediction: p, onUpdate }: Props) {
  const navigate = useNavigate()
  const { address, isConnected } = useAccount()
  const { openConnectModal } = useConnectModal()
  const { setShowMintModal, profile, profileLoading, refreshProfile } = useProfile()
  const { sessionWallet, hasSessionWallet, createSessionWallet, ensureUSDCApproval, loadBalances } = useSessionWallet()
  const { showPending, showConfirmed, showFailed } = useToast()

  const [betSide, setBetSide] = useState<'YES' | 'NO' | null>(null)
  const [betAmount, setBetAmount] = useState('')
  const [placing, setPlacing] = useState(false)

  const [bettingLocked, setBettingLocked] = useState(false)
  const [onChainStatus, setOnChainStatus] = useState<number | null>(null)
  const [userBet, setUserBet] = useState<{ side: string; amount: number } | null>(null)
  const [livePool, setLivePool] = useState<{ yes: number; no: number } | null>(null)
  const [imgError, setImgError] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  const betInsertedRef = useRef(false)

  useEffect(() => { setImgError(false) }, [p.banner_url])
  useEffect(() => { setLivePool(null) }, [p.id, p.yes_pool, p.no_pool])

  const yes = livePool ? livePool.yes : Number(p.yes_pool ?? 0)
  const no = livePool ? livePool.no : Number(p.no_pool ?? 0)
  const { yesPct, noPct } = calcOdds(yes, no)
  const totalPool = (yes + no).toFixed(1)

  const effectiveYesWins = p.status === 'yes_wins' || onChainStatus === 2
  const effectiveNoWins  = p.status === 'no_wins'  || onChainStatus === 3
  const isSettled        = effectiveYesWins || effectiveNoWins
  const isRefunded       = p.status === 'refunded' || onChainStatus === 4
  const isFinished       = isSettled || isRefunded
  const isOpen           = !isFinished && p.status === 'open' && onChainStatus !== 1
  const isLocked         = !isFinished && (p.status === 'locked' || onChainStatus === 1)
  const safeBanner       = safeImageUrl(p.banner_url)

  // Live clock tick so open cards lock cleanly when deadline arrives
  useEffect(() => {
    if (!isOpen || !p.deadline) return
    const t = setInterval(() => setNow(Date.now()), 10_000)
    return () => clearInterval(t)
  }, [isOpen, p.deadline])

  useEffect(() => {
    if (!p.id) return
    let cancelled = false
    const wallet = sessionWallet?.address ?? address

    // Immediately reset per-wallet UI state on wallet change/disconnect
    betInsertedRef.current = false
    setBetSide(null)
    setBetAmount('')
    setOnChainStatus(null)
    setUserBet(null)

    const loadChainData = async () => {
      try {
        const [locked, predData] = await Promise.all([
          publicClient.readContract({
            address: BETTING_POOL_ADDRESS,
            abi: BETTING_POOL_ABI,
            functionName: 'isBettingLocked',
            args: [BigInt(p.id)],
          }),
          publicClient.readContract({
            address: BETTING_POOL_ADDRESS,
            abi: BETTING_POOL_ABI,
            functionName: 'getPrediction',
            args: [BigInt(p.id)],
          }),
        ])
        if (cancelled) return
        setBettingLocked(!!locked)
        setOnChainStatus(Number((predData as { status: number }).status))
      } catch { /* ignore */ }

      if (wallet) {
        try {
          const betRes = await publicClient.readContract({
            address: BETTING_POOL_ADDRESS,
            abi: BETTING_POOL_ABI,
            functionName: 'getUserBet',
            args: [BigInt(p.id), wallet],
          })
          if (cancelled) return
          const [onSide, onAmt] = betRes as [number, bigint, boolean]
          if (Number(onSide) > 0 && onAmt > 0n) {
            setUserBet({
              side: Number(onSide) === 1 ? 'YES' : 'NO',
              amount: parseFloat(formatUnits(onAmt, USDC_DECIMALS)),
            })
          } else {
            setUserBet(null)
          }
        } catch {
          // Fall back to DB row only when on-chain read fails
          supabase.from('bets').select('side,amount').eq('prediction_id', p.id)
            .eq('wallet_address', wallet.toLowerCase()).maybeSingle()
            .then(({ data }) => {
              if (cancelled || !data) return
              setUserBet({ side: data.side as string, amount: Number(data.amount) })
            })
        }
      }
    }
    loadChainData()

    return () => { cancelled = true }
  }, [p.id, p.status, sessionWallet, address])

  const deadlineMs = p.deadline ? new Date(p.deadline).getTime() : Infinity
  const nearDeadline = isOpen && now >= deadlineMs
  const locked = isLocked || bettingLocked || nearDeadline

  const showBetButtons = isOpen && !locked && !userBet

  const calcPayout = () => {
    const amt = parseFloat(betAmount)
    if (!amt || !betSide) return null
    const mySide = betSide === 'YES' ? yes : no
    const total = yes + no
    if (mySide + amt === 0) return null
    const gross = (amt * (total + amt)) / (mySide + amt)
    const profit = Math.max(0, gross - amt)
    const net = gross - profit * 0.03 // 3% protocol fee on profit only
    return net.toFixed(2)
  }

  const handleSelectSide = async (s: 'YES' | 'NO') => {
    if (!isConnected) {
      openConnectModal?.()
      return
    }
    let activeSession = sessionWallet
    if (!hasSessionWallet || !activeSession) {
      try {
        activeSession = await createSessionWallet()
      } catch {
        return
      }
    }
    if (!activeSession) return

    let resolvedProfile = profile
    if (!resolvedProfile && (profileLoading || !sessionWallet)) {
      resolvedProfile = await refreshProfile(activeSession).catch(() => null)
    }
    if (!resolvedProfile) {
      setShowMintModal(true)
      return
    }
    setBetSide(s)
  }

  const handleCancelBet = () => {
    setBetSide(null)
    setBetAmount('')
  }

  const handleConfirmBet = async () => {
    if (!isConnected) { openConnectModal?.(); return }
    let activeWallet = sessionWallet
    if (!activeWallet) {
      try {
        activeWallet = await createSessionWallet()
      } catch {
        return
      }
    }
    if (!activeWallet || !betSide || !betAmount) return
    const err = validateBetAmount(betAmount)
    if (err) { showFailed(err); return }
    if (betInsertedRef.current) return
    setPlacing(true)
    showPending('Placing call...')
    try {
      const rawAmount = parseUnits(betAmount.trim(), USDC_DECIMALS)

      // Pre-flight balance check: verify Arc Session Wallet has sufficient USDC for bet + Arc gas
      const currentBal = await publicClient.readContract({
        address: USDC_ADDRESS,
        abi: ERC20_ABI,
        functionName: 'balanceOf',
        args: [activeWallet.address],
      })
      const maxFeePerGas = await getMaxFeePerGas()
      // Convert 18-dec native gas wei to 6-dec ERC20 USDC units (÷ 1e12) + 25% buffer
      // 180k gas covers approve (if needed) + placeBet cleanly
      const gasCostUSDC = (180_000n * maxFeePerGas) / 10n ** 12n
      const gasReserve = gasCostUSDC + gasCostUSDC / 4n
      if (currentBal < rawAmount + gasReserve) {
        const balFmt = parseFloat(formatUnits(currentBal, USDC_DECIMALS)).toFixed(4)
        const needFmt = parseFloat(formatUnits(rawAmount + gasReserve, USDC_DECIMALS)).toFixed(4)
        showFailed(`Insufficient balance. Need ~${needFmt} USDC (bet + gas). You have ${balFmt} USDC.`)
        setPlacing(false)
        return
      }

      await ensureUSDCApproval(rawAmount, activeWallet)
      const sideNum = betSide === 'YES' ? 1 : 2
      const hash = await writeContract(activeWallet.client, {
        address: BETTING_POOL_ADDRESS,
        abi: BETTING_POOL_ABI as never,
        functionName: 'placeBet',
        args: [BigInt(p.id), sideNum, rawAmount],
        maxFeePerGas,
      })
      const receipt = await publicClient.waitForTransactionReceipt({ hash })
      if (receipt.status === 'reverted') throw new Error('Transaction reverted on-chain')
      // TX confirmed on-chain — mark inserted so we never show "bet failed" from this point forward
      betInsertedRef.current = true
      const placedAmount = betAmount
      const placedSide = betSide
      const amtFloat = parseFloat(placedAmount)
      const wallet = activeWallet.address.toLowerCase()

      showPending('Updating pool...')

      // Immediately read updated pool state from chain so UI updates without 2-3s DB lag
      try {
        const freshPred = await publicClient.readContract({
          address: BETTING_POOL_ADDRESS,
          abi: BETTING_POOL_ABI,
          functionName: 'getPrediction',
          args: [BigInt(p.id)],
        }) as { yesPool: bigint; noPool: bigint }
        setLivePool({
          yes: parseFloat(formatUnits(freshPred.yesPool, USDC_DECIMALS)),
          no: parseFloat(formatUnits(freshPred.noPool, USDC_DECIMALS)),
        })
      } catch {
        setLivePool({
          yes: placedSide === 'YES' ? yes + amtFloat : yes,
          no: placedSide === 'NO' ? no + amtFloat : no,
        })
      }

      try {
        try {
          await invokeArcSync({ action: 'bet', txHash: hash })
        } catch {
          await new Promise(r => setTimeout(r, 1500))
          await invokeArcSync({ action: 'bet', txHash: hash })
        }
      } catch {
        // Bet is live on-chain. DB sync will self-heal via heal_bet on profile load.
      }
      invalidateClientCaches(wallet)
      window.dispatchEvent(new Event(EVENT_BET_PLACED))
      await Promise.all([
        Promise.resolve(onUpdate?.()),
        loadBalances(),
      ])

      setUserBet({ side: placedSide, amount: amtFloat })
      setBetAmount('')
      setBetSide(null)
      showConfirmed(hash, `Call placed! ${placedAmount} USDC on ${placedSide}`)
    } catch (e: unknown) {
      if (!betInsertedRef.current) {
        // TX itself failed before on-chain confirmation
        showFailed(formatBetError(e))
      }
    }
    setPlacing(false)
  }

  const payout = calcPayout()

  return (
    <div className="glass-card glass-card-hover prediction-card">
      {/* -- Banner image -- */}
      <div style={{ position: 'relative', height: 192, overflow: 'hidden', borderRadius: '16px 16px 0 0', flexShrink: 0 }}>
        {safeBanner && !imgError ? (
          <img
            src={safeBanner}
            alt={p.title}
            loading="lazy"
            onError={() => setImgError(true)}
            style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.85 }}
          />
        ) : (
          <div style={{
            width: '100%', height: '100%',
            background: 'linear-gradient(135deg, rgba(6,30,60,0.95) 0%, rgba(14,50,90,0.85) 60%, rgba(1,13,31,0.98) 100%)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'rgba(107, 158, 200, 0.45)',
          }}>
            <IconSparkle size={42} />
          </div>
        )}

        {/* Status badge top-left */}
        <div style={{ position: 'absolute', top: 14, left: 14 }}>
          {isSettled ? (
            <span className={`status-pill ${effectiveYesWins ? 'status-settled-yes' : 'status-settled-no'}`}>
              {effectiveYesWins ? <><IconCheck size={11} /> YES WINS</> : <><IconXMark size={11} /> NO WINS</>}
            </span>
          ) : isRefunded ? (
            <span className="status-pill status-refunded">REFUNDED</span>
          ) : locked ? (
            <span className="status-pill status-locked"><IconLock size={11} /> Locked</span>
          ) : (
            <span className="status-pill status-live">
              <span className="live-dot" />
              LIVE
            </span>
          )}
        </div>

        {/* Publish date top-right */}
        {formatPublishDate(p.created_at) && (
          <div
            className="font-mono"
            title="Published"
            style={{
              position: 'absolute', top: 14, right: 14,
              padding: '4px 10px', borderRadius: 999,
              background: 'rgba(3, 10, 24, 0.72)',
              border: '1px solid rgba(90, 138, 176, 0.28)',
              backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
              color: 'rgba(228, 232, 236, 0.85)',
              fontSize: 11, fontWeight: 600, letterSpacing: '0.04em',
              whiteSpace: 'nowrap', pointerEvents: 'none',
            }}
          >
            {formatPublishDate(p.created_at)}
          </div>
        )}
      </div>

      {/* -- Card body -- */}
      <div className="prediction-card-body">
        {/* Title & Description */}
        <div>
          <div className="prediction-card-title" style={{ marginBottom: 6 }}>{p.title}</div>
          {p.description && (
            <div className="prediction-card-desc" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              <DescriptionText text={p.description} />
            </div>
          )}
        </div>

        {/* Pool Total + Deadline row */}
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end',
          paddingBottom: 16, borderBottom: '1px solid rgba(54,97,132,0.18)', gap: 12,
        }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-tertiary)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              Pool Total
            </span>
            <span className="font-mono tabular-nums" style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)' }}>
              {totalPool} <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>USDC</span>
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, textAlign: 'right', alignItems: 'flex-end' }}>
            {isFinished ? (
              <>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-tertiary)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>Settled</span>
                <span className="font-mono tabular-nums" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  {p.settled_at ? new Date(p.settled_at).toLocaleDateString() : '—'}
                </span>
              </>
            ) : locked ? (
              <>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-tertiary)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>Status</span>
                <span className="font-mono" style={{ fontSize: 13, color: 'var(--no-color)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <IconLock size={13} /> BETS CLOSED
                </span>
              </>
            ) : (
              <>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-tertiary)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>Resolves</span>
                <RealTimeLabel />
              </>
            )}
          </div>
        </div>

        {/* Your Bet Indicator (if bet already placed) */}
        {userBet && (
          <div style={{
            background: 'rgba(54,97,132,0.06)',
            border: '1px solid rgba(54,97,132,0.2)',
            borderRadius: 8, padding: '10px 16px', fontSize: 13,
            display: 'flex', alignItems: 'center', gap: 8,
          }}>
            <span style={{ color: 'var(--text-secondary)' }}>You called</span>
            <strong style={{ color: (userBet.side === 'yes' || userBet.side === 'YES') ? '#8cb9dd' : '#f87171' }}>
              {String(userBet.side).toUpperCase()}
            </strong>
            <span style={{ color: 'var(--text-tertiary)' }}>·</span>
            <span className="font-mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {Number(userBet.amount).toFixed(2)} USDC
            </span>
          </div>
        )}

        {/* ── YES / NO section ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Odds row — always visible */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {/* YES Odds box */}
            <div style={{
              background: betSide === 'YES' ? 'rgba(10,42,80,0.45)' : 'rgba(6,18,42,0.6)',
              border: betSide === 'YES' ? '1.5px solid rgba(74,128,176,0.7)' : '1px solid rgba(74,128,176,0.25)',
              borderRadius: 12, padding: '16px 12px', textAlign: 'center', transition: 'all 200ms ease',
            }}>
              <span style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#8cb9dd', marginBottom: 6, letterSpacing: '0.1em' }}>YES</span>
              <span className="font-mono" style={{ display: 'block', fontSize: 28, fontWeight: 700, color: 'var(--text-primary)' }}>{yesPct}%</span>
              <span style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{yes.toFixed(1)} USDC</span>
            </div>

            {/* NO Odds box */}
            <div style={{
              background: betSide === 'NO' ? 'rgba(248,113,113,0.12)' : 'rgba(217,79,79,0.03)',
              border: betSide === 'NO' ? '1.5px solid rgba(248,113,113,0.5)' : '1px solid rgba(217,79,79,0.25)',
              borderRadius: 12, padding: '16px 12px', textAlign: 'center', transition: 'all 200ms ease',
            }}>
              <span style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#f87171', marginBottom: 6, letterSpacing: '0.1em' }}>NO</span>
              <span className="font-mono" style={{ display: 'block', fontSize: 28, fontWeight: 700, color: 'var(--text-primary)' }}>{noPct}%</span>
              <span style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{no.toFixed(1)} USDC</span>
            </div>
          </div>

          {/* Bet buttons row — always visible when open & no side selected yet */}
          {!betSide && showBetButtons && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button className="btn-stitch-yes" onClick={() => handleSelectSide('YES')}>
                Bet YES
              </button>
              <button className="btn-stitch-no" onClick={() => handleSelectSide('NO')}>
                Bet NO
              </button>
            </div>
          )}

          {/* Amount input — full width below both columns when a side is picked */}
          {betSide && (
            <div style={{
              background: 'rgba(6,18,38,0.85)',
              border: `1.5px solid ${betSide === 'YES' ? 'rgba(74,128,176,0.5)' : 'rgba(248,113,113,0.4)'}`,
              borderRadius: 12, padding: '16px', display: 'flex', flexDirection: 'column', gap: 10,
            }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: betSide === 'YES' ? '#8cb9dd' : '#f87171', letterSpacing: '0.05em' }}>
                Calling {betSide} — enter amount
              </div>
              <input
                className="bet-input-field" type="number" value={betAmount}
                onChange={e => setBetAmount(e.target.value)}
                placeholder={`Amount in USDC (min ${MIN_BET_DISPLAY})`} min={MIN_BET_DISPLAY} step="0.1" autoFocus
              />
              <div style={{ display: 'flex', gap: 6 }}>
                {['0.5', '1', '5', '10'].map(v => (
                  <button key={v}
                    onClick={() => setBetAmount(a => String((parseFloat(a || '0') + parseFloat(v)).toFixed(1)))}
                    style={{ flex: 1, minHeight: 38, padding: '6px 0', borderRadius: 8, fontSize: 12, background: 'rgba(54,97,132,0.12)', border: '1px solid rgba(54,97,132,0.28)', color: 'var(--text-secondary)', cursor: 'pointer', fontFamily: 'var(--font-mono)' }}
                  >+{v}</button>
                ))}
              </div>
              {payout && (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '8px 10px', background: 'rgba(54,97,132,0.08)', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
                  <span>Est. payout</span>
                  <span className="tabular-nums" style={{ color: betSide === 'YES' ? '#8cb9dd' : '#f87171', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{payout} USDC</span>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={handleCancelBet} className="btn-secondary" style={{ flex: 1, minHeight: 44 }} disabled={placing}>Cancel</button>
                <button
                  onClick={handleConfirmBet}
                  disabled={placing || !betAmount || parseFloat(betAmount) <= 0}
                  className="btn-primary"
                  style={{
                    flex: 2, fontWeight: 700, minHeight: 44,
                    background: betSide === 'YES' ? '#2c6496' : '#ef4444',
                    color: '#ffffff',
                    border: 'none',
                  }}
                >
                  {placing ? 'Placing…' : `Confirm ${betSide}`}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Settled / Refunded banner */}
        {isFinished && (
          <div style={{
            marginTop: 4, padding: '16px 18px', borderRadius: 14, textAlign: 'center',
            background: isRefunded ? 'rgba(148,163,184,0.08)' : effectiveYesWins ? 'rgba(10,42,80,0.3)' : 'rgba(248,113,113,0.08)',
            border: `1px solid ${isRefunded ? 'rgba(148,163,184,0.2)' : effectiveYesWins ? 'rgba(74,128,176,0.35)' : 'rgba(248,113,113,0.2)'}`,
            display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center',
          }}>
            <div style={{
              fontFamily: 'var(--font-display)', fontSize: 15, fontWeight: 700,
              color: isRefunded ? '#94a3b8' : effectiveYesWins ? '#72a9d4' : '#f87171',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7,
            }}>
              {isRefunded ? <><IconRefund size={15} /> MARKET REFUNDED</> : effectiveYesWins ? <><IconTrophy size={15} /> YES SIDE WINS</> : <><IconXMark size={15} /> NO SIDE WINS</>}
            </div>
            <button
              type="button"
              onClick={() => navigate('/profile')}
              style={{
                background: 'transparent',
                border: 'none',
                padding: '4px 10px',
                minHeight: 34,
                color: isRefunded ? '#cbd5e1' : effectiveYesWins ? '#9ec6e8' : '#fca5a5',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <span>Go to your Profile</span>
              <IconArrowRight size={14} />
            </button>
          </div>
        )}

        {userBet && EXPLORER_URL && (
          <div style={{ textAlign: 'center' }}>
            <a href={`${EXPLORER_URL}/address/${sessionWallet?.address ?? address}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: 11.5, color: 'var(--accent-bright)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              View on Arc Explorer <IconExternalLink size={11} />
            </a>
          </div>
        )}
      </div>
    </div>
  )
}

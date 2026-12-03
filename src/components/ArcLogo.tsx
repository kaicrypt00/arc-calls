import React from 'react'

interface ArcLogoProps {
  size?: number
  variant?: 'symbol' | 'full'
  className?: string
  style?: React.CSSProperties
}

export default function ArcLogo({ size = 32, variant = 'symbol', className, style }: ArcLogoProps) {
  const [failed, setFailed] = React.useState(false)

  if (failed) {
    return (
      <span
        className={className}
        style={{ display: 'inline-block', width: size, height: size, ...style }}
      />
    )
  }

  if (variant === 'full') {
    return (
      <img
        src="/arc-logo-full.png"
        alt="Arc Calls"
        height={size}
        className={className}
        draggable={false}
        onError={() => setFailed(true)}
        style={{
          height: size,
          width: 'auto',
          objectFit: 'contain',
          display: 'block',
          ...style,
        }}
      />
    )
  }

  return (
    <img
      src="/arc-symbol.png"
      alt="Arc Calls"
      width={size}
      height={size}
      className={className}
      draggable={false}
      onError={() => setFailed(true)}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        display: 'block',
        ...style,
      }}
    />
  )
}


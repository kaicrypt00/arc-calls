import { Link } from 'react-router-dom'
import ArcLogo from './ArcLogo'
import { IconExternalLink } from './Icons'

export default function Footer() {
  return (
    <footer
      style={{
        borderTop: '1px solid var(--border-subtle)',
        background: 'rgba(1, 10, 26, 0.94)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        position: 'relative',
        zIndex: 10,
        width: '100%',
        flexShrink: 0,
        marginTop: 'auto',
      }}
    >
      {/* Primary Single-Row Protocol Bar */}
      <div
        className="footer-main-row"
        style={{
          maxWidth: 1200,
          margin: '0 auto',
          padding: '22px 24px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        {/* Brand */}
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <ArcLogo variant="full" size={24} />
        </div>

        {/* Concise Essential Links */}
        <nav
          aria-label="Footer navigation"
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '6px 18px',
          }}
        >
          <Link to="/docs" style={{ fontSize: 12.5, color: 'var(--text-secondary)', fontWeight: 500, padding: '6px 0' }}>
            Docs
          </Link>
          <a
            href="https://explorer.arc.io/address/0xd4353211Ae6A3056DF26AEaB6b65A2A0Ef8D8530"
            target="_blank"
            rel="noopener noreferrer"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12.5, color: 'var(--text-secondary)', fontWeight: 500, padding: '6px 0' }}
          >
            Contract <IconExternalLink size={11} />
          </a>
          <a
            href="https://explorer.arc.io"
            target="_blank"
            rel="noopener noreferrer"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12.5, color: 'var(--text-secondary)', fontWeight: 500, padding: '6px 0' }}
          >
            Explorer <IconExternalLink size={11} />
          </a>
          <a
            href="https://community.arc.io/home"
            target="_blank"
            rel="noopener noreferrer"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12.5, color: 'var(--text-secondary)', fontWeight: 500, padding: '6px 0' }}
          >
            Community <IconExternalLink size={11} />
          </a>
          <span aria-hidden="true" style={{ width: 1, height: 12, background: 'var(--border-default)' }} />
          <Link to="/terms" style={{ fontSize: 12.5, color: 'var(--text-tertiary)', padding: '6px 0' }}>
            Terms
          </Link>
          <Link to="/privacy" style={{ fontSize: 12.5, color: 'var(--text-tertiary)', padding: '6px 0' }}>
            Privacy
          </Link>
          <Link to="/risk" style={{ fontSize: 12.5, color: 'var(--text-tertiary)', padding: '6px 0' }}>
            Risk
          </Link>
        </nav>
      </div>

      {/* Bottom Legal Hairline */}
      <div
        style={{
          borderTop: '1px solid rgba(54, 97, 132, 0.16)',
          padding: '12px 24px 16px',
          maxWidth: 1200,
          margin: '0 auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px 16px',
          fontSize: 11.5,
          color: 'var(--text-tertiary)',
        }}
      >
        <span>© {new Date().getFullYear()} Arc Calls Protocol · Built on Arc</span>
        <span style={{ lineHeight: 1.45 }}>
          Prediction markets carry risk of capital loss. Software interface only — not financial advice.
        </span>
      </div>
    </footer>
  )
}

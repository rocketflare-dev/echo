/**
 * The sign-in panel's drawing (`brand.LoginArt`, `./index.ts`): the mark from `./BrandMark` drawn large
 * enough for its waves to run off both sides, with a conversation rising from the dot. Each message has
 * a person's picture as the app draws it, square on the left and rounded on the right.
 *
 * Every colour is a token (the `.login-art*` rules in `ui/index.css`), so it follows the theme. The panel
 * crops it to fit: what matters is within the middle 560 by 860. `LOGIN_PANEL_ART` in `[vars]` shows it
 * (`"rocket"`, the kit's name for the app's drawing), or the name in large type, or no panel.
 */
interface MessageProps {
  x: number
  y: number
  scale: number
  /** Which of the eight person colours. */
  person: number
  /** How long the name and each line of text are. */
  lines: number[]
  /** The one being said now. */
  lit?: boolean
}

function Message({ x, y, scale, person, lines, lit }: MessageProps) {
  return (
    <g
      transform={`translate(${x} ${y}) scale(${scale})`}
      className={lit ? 'login-art-lit' : undefined}
    >
      <rect
        className="login-art-card"
        width={Math.max(...lines) + 112}
        height={Math.max(76, 58 + (lines.length - 1) * 24)}
        rx="18"
      />
      <path
        fill={`var(--person-${person})`}
        d="M18 18H44A14 14 0 0 1 58 32V44A14 14 0 0 1 44 58H18Z"
      />
      {lines.map((width, line) => (
        <rect
          key={width}
          className={line ? 'login-art-text' : 'login-art-name'}
          x="76"
          y={22 + line * 24}
          width={width}
          height="11"
          rx="5.5"
        />
      ))}
    </g>
  )
}

export function LoginArt({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 800 1000"
      preserveAspectRatio="xMidYMid slice"
      className={`login-art ${className}`}
      aria-hidden="true"
      focusable="false"
    >
      <circle className="login-art-ripple-1" cx="400" cy="590" r="680" />
      <circle className="login-art-ripple-2" cx="400" cy="590" r="530" />

      <circle fill="var(--logo-dot)" cx="400" cy="590" r="88" />
      <g fill="none" strokeWidth="74" strokeLinecap="round">
        <path
          stroke="var(--logo-wave-1)"
          d="M549 465A194 194 0 0 1 549 715M251 465A194 194 0 0 0 251 715"
        />
        <path
          stroke="var(--logo-wave-2)"
          d="M642 387A316 316 0 0 1 642 793M158 387A316 316 0 0 0 158 793"
        />
        <path
          stroke="var(--logo-wave-3)"
          d="M736 308A438 438 0 0 1 736 872M64 308A438 438 0 0 0 64 872"
        />
      </g>

      <Message x={212} y={78} scale={0.75} person={4} lines={[80, 150]} />
      <Message x={312} y={150} scale={0.95} person={6} lines={[70, 196]} />
      <Message x={197} y={240} scale={1.2} person={1} lines={[92, 226, 150]} lit />
      <Message x={242} y={846} scale={1.05} person={8} lines={[84, 196]} />
    </svg>
  )
}

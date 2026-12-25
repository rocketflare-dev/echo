/**
 * The app's mark (`brand.Mark`, `./index.ts`): a dot and its echoes, three waves spreading from each
 * side, inlined so it needs no request and scales with `className`. The kit's `LogoMark` draws it
 * wherever the app's logo goes (the side nav, the sign-in card), unless the deployment sets
 * `APP_LOGO_URL`.
 *
 * The colours are the `--logo-*` tokens in `shared/theme-tokens.css`, the same in every theme. The same art is
 * `public/logo.svg` and `public/favicon.svg`, and the `icon-*.png` and `badge-96.png` beside them.
 */
export function BrandMark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" className={`flex-none ${className}`} role="img" aria-hidden="true">
      <circle cx="256" cy="256" r="46" fill="var(--logo-dot)" />
      <g fill="none" strokeWidth="38" strokeLinecap="round">
        <path
          stroke="var(--logo-wave-1)"
          d="M330 189A100 100 0 0 1 330 323M182 323A100 100 0 0 1 182 189"
        />
        <path
          stroke="var(--logo-wave-2)"
          d="M378 146A164 164 0 0 1 378 366M134 366A164 164 0 0 1 134 146"
        />
        <path
          stroke="var(--logo-wave-3)"
          d="M425 103A228 228 0 0 1 425 409M87 409A228 228 0 0 1 87 103"
        />
      </g>
    </svg>
  )
}

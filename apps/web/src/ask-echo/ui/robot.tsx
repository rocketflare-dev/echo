import type { SVGProps } from 'react'

/** Echo's robot: a boxy head with a visor. In outline, for the panel. */
export function RobotOutlineIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <rect x="4" y="4" width="16" height="16" rx="2.5" />
      <rect x="6.75" y="7.5" width="10.5" height="5" rx="1.5" />
      <path d="M1.5 9.5v5M22.5 9.5v5M8.5 16.25h7" />
      <path d="M9.6 10h.01M14.4 10h.01" strokeWidth={2} />
    </svg>
  )
}

/** The same robot, solid with its visor and mouth cut out, for Echo's small round picture. */
export function RobotSolidIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path
        fillRule="evenodd"
        d="M6.0 3.5h12.0a2.5 2.5 0 0 1 2.5 2.5v12.0a2.5 2.5 0 0 1 -2.5 2.5h-12.0a2.5 2.5 0 0 1 -2.5 -2.5v-12.0a2.5 2.5 0 0 1 2.5 -2.5ZM7.1 6.8h9.8a1.6 1.6 0 0 1 1.6 1.6v2.3999999999999995a1.6 1.6 0 0 1 -1.6 1.6h-9.8a1.6 1.6 0 0 1 -1.6 -1.6v-2.3999999999999995a1.6 1.6 0 0 1 1.6 -1.6ZM8.1 15.2h7.8a0.6 0.6 0 0 1 0.6 0.6v1.2a0.6 0.6 0 0 1 -0.6 0.6h-7.8a0.6 0.6 0 0 1 -0.6 -0.6v-1.2a0.6 0.6 0 0 1 0.6 -0.6Z"
      />
      <path d="M1.4 8h0.40000000000000013a0.9 0.9 0 0 1 0.9 0.9v4.7a0.9 0.9 0 0 1 -0.9 0.9h-0.40000000000000013a0.9 0.9 0 0 1 -0.9 -0.9v-4.7a0.9 0.9 0 0 1 0.9 -0.9ZM22.2 8h0.40000000000000013a0.9 0.9 0 0 1 0.9 0.9v4.7a0.9 0.9 0 0 1 -0.9 0.9h-0.40000000000000013a0.9 0.9 0 0 1 -0.9 -0.9v-4.7a0.9 0.9 0 0 1 0.9 -0.9ZM8.1 8.1h1.6a0.7 0.7 0 0 1 0.7 0.7v1.6a0.7 0.7 0 0 1 -0.7 0.7h-1.6a0.7 0.7 0 0 1 -0.7 -0.7v-1.6a0.7 0.7 0 0 1 0.7 -0.7ZM14.299999999999999 8.1h1.6a0.7 0.7 0 0 1 0.7 0.7v1.6a0.7 0.7 0 0 1 -0.7 0.7h-1.6a0.7 0.7 0 0 1 -0.7 -0.7v-1.6a0.7 0.7 0 0 1 0.7 -0.7ZM10.0 15.2h0.7a0.1 0.1 0 0 1 0.1 0.1v2.1999999999999997a0.1 0.1 0 0 1 -0.1 0.1h-0.7a0.1 0.1 0 0 1 -0.1 -0.1v-2.1999999999999997a0.1 0.1 0 0 1 0.1 -0.1ZM13.299999999999999 15.2h0.7a0.1 0.1 0 0 1 0.1 0.1v2.1999999999999997a0.1 0.1 0 0 1 -0.1 0.1h-0.7a0.1 0.1 0 0 1 -0.1 -0.1v-2.1999999999999997a0.1 0.1 0 0 1 0.1 -0.1Z" />
    </svg>
  )
}

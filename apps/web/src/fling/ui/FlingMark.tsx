import { FLING_ICON } from '@rocketflare/shared/fling/icon'

/** Fling's own logo, wherever an icon stands for a fling. The words beside it say what it is. */
export function FlingMark({ className }: { className?: string }) {
  return <img src={FLING_ICON} alt="" className={className} />
}

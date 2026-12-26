import { RobotSolidIcon } from '@/ask-echo/ui/public'

/** Echo's own picture: a full circle with a robot, where a person's has one square side and initials. */
export function EchoAvatar() {
  return (
    <span
      data-echo-avatar
      aria-hidden="true"
      className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-content"
    >
      <RobotSolidIcon className="size-5" />
    </span>
  )
}

/** Said in words beside Echo's name, so it is never taken for a person. */
export function AssistantLabel() {
  return (
    <span className="rounded border border-[color:var(--border-subtle)] px-1 font-medium text-muted text-xs">
      Assistant
    </span>
  )
}

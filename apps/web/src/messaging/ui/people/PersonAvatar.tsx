import { Avatar } from '@rocketflare/kit-sdk/ui-kit'
import type { ComponentProps } from 'react'
import { personColour } from './colour'

/** The kit's avatar, with the person's own colour behind their initials. A photo covers it. */
export function PersonAvatar(props: ComponentProps<typeof Avatar>) {
  return (
    <span
      className="person-avatar inline-flex shrink-0"
      data-colour={personColour(props.person.id)}
    >
      <Avatar {...props} />
    </span>
  )
}

import { Avatar } from '@rocketflare/kit-sdk/ui-kit'
import type { ComponentProps } from 'react'
import { personColour } from './colour'

type AvatarProps = ComponentProps<typeof Avatar>

/**
 * The kit's avatar, with the person's own colour behind their initials. A photo covers it. `lg`, for
 * a profile, is Echo's own size: `.person-avatar` in `ui/index.css` draws it.
 */
export function PersonAvatar({
  person,
  size,
}: Omit<AvatarProps, 'size'> & { size?: AvatarProps['size'] | 'lg' }) {
  return (
    <span
      className="person-avatar inline-flex shrink-0"
      data-colour={personColour(person.id)}
      data-size={size}
    >
      <Avatar person={person} size={size === 'lg' ? 'md' : size} />
    </span>
  )
}

import { type ButtonHTMLAttributes, createContext, useContext } from 'react'

/** Opens someone's profile beside the conversation. Null outside one, where names are only names. */
export const OpenProfile = createContext<((userId: string) => void) | null>(null)

interface PersonButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  /** Absent for someone who cannot be opened: their name is then plain text. */
  userId: string | null | undefined
}

/** For the name beside a picture, inside a `PersonButton`. */
export const PERSON_NAME = 'underline-offset-2 group-hover/person:underline'

/** A person's name, picture or mention, looking as it does where it stands. It opens their profile. */
export function PersonButton({
  userId,
  className = '',
  onClick,
  children,
  ...rest
}: PersonButtonProps) {
  const open = useContext(OpenProfile)
  if (!open || !userId)
    return (
      <span className={className} {...rest}>
        {children}
      </span>
    )
  // A picture's initials would be underlined with the name, so where there is one the name does it.
  const line = typeof children === 'string' ? 'underline-offset-2 hover:underline' : 'group/person'
  return (
    <button
      {...rest}
      type="button"
      className={`cursor-pointer select-text text-left ${line} ${className}`}
      onClick={e => {
        onClick?.(e)
        open(userId)
      }}
    >
      {children}
    </button>
  )
}

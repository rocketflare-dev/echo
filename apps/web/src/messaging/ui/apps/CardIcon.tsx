/**
 * The pictures a card may name (`CARD_ICONS`). Heroicons, and six of our own for what git has and they do not, on the
 * same 16px grid, the one size they are shown at.
 */
import {
  BanknotesIcon,
  BookOpenIcon,
  BugAntIcon,
  BuildingOfficeIcon,
  CalendarDaysIcon,
  ChartBarIcon,
  ChatBubbleLeftIcon,
  CheckCircleIcon,
  ClockIcon,
  CubeIcon,
  DocumentTextIcon,
  ExclamationTriangleIcon,
  FlagIcon,
  MagnifyingGlassIcon,
  RocketLaunchIcon,
  ServerIcon,
  ShieldCheckIcon,
  Squares2X2Icon,
  TagIcon,
  UserGroupIcon,
  UserIcon,
  WrenchScrewdriverIcon,
} from '@heroicons/react/16/solid'
import type { CardIcon as Name } from '@rocketflare/shared/cards/index'
import type { ReactNode } from 'react'

const HEROICONS: Partial<Record<Name, typeof TagIcon>> = {
  alert: ExclamationTriangleIcon,
  bug: BugAntIcon,
  build: WrenchScrewdriverIcon,
  calendar: CalendarDaysIcon,
  chart: ChartBarIcon,
  check: CheckCircleIcon,
  clock: ClockIcon,
  comment: ChatBubbleLeftIcon,
  company: BuildingOfficeIcon,
  deploy: RocketLaunchIcon,
  document: DocumentTextIcon,
  money: BanknotesIcon,
  person: UserIcon,
  priority: FlagIcon,
  project: Squares2X2Icon,
  release: CubeIcon,
  repository: BookOpenIcon,
  search: MagnifyingGlassIcon,
  security: ShieldCheckIcon,
  server: ServerIcon,
  tag: TagIcon,
  team: UserGroupIcon,
}

const GIT: Partial<Record<Name, ReactNode>> = {
  branch: (
    <>
      <circle cx="4.5" cy="3.5" r="1.75" />
      <circle cx="4.5" cy="12.5" r="1.75" />
      <circle cx="11.5" cy="4.5" r="1.75" />
      <path d="M4.5 5.25v5.5M11.5 6.25c0 2.5-2 3.25-7 3.5" />
    </>
  ),
  commit: (
    <>
      <circle cx="8" cy="8" r="2.75" />
      <path d="M1 8h4.25M10.75 8H15" />
    </>
  ),
  draft: (
    <>
      <circle cx="4" cy="3.5" r="1.75" />
      <circle cx="4" cy="12.5" r="1.75" />
      <circle cx="12" cy="12.5" r="1.75" />
      <path d="M4 5.25v5.5M12 2.75v1.5M12 7v1.5" />
    </>
  ),
  issue: (
    <>
      <circle cx="8" cy="8" r="6.25" />
      <circle cx="8" cy="8" r="1.25" fill="currentColor" />
    </>
  ),
  merge: (
    <>
      <circle cx="4" cy="3.5" r="1.75" />
      <circle cx="4" cy="12.5" r="1.75" />
      <circle cx="12" cy="9" r="1.75" />
      <path d="M4 5.25v5.5M4 5.25C4.5 7.75 6.75 9 10.25 9" />
    </>
  ),
  'pull-request': (
    <>
      <circle cx="4" cy="3.5" r="1.75" />
      <circle cx="4" cy="12.5" r="1.75" />
      <circle cx="12" cy="12.5" r="1.75" />
      <path d="M4 5.25v5.5M12 10.75V6a2 2 0 0 0-2-2H7.5M9.25 2 7.25 4l2 2" />
    </>
  ),
}

export function CardIcon({ name }: { name: Name }) {
  const Icon = HEROICONS[name]
  if (Icon) return <Icon aria-hidden="true" className="size-4 shrink-0" />
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {GIT[name]}
    </svg>
  )
}

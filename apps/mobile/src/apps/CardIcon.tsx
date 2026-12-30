/** The pictures a card may name (`CARD_ICONS`), from the symbols that are in the app already. */
import type { CardIcon as Name } from '@rocketflare/shared/cards/index'
import { type AndroidSymbol, type SFSymbol, SymbolView } from '../symbol'

const SYMBOLS: Record<Name, { android: AndroidSymbol; ios: SFSymbol }> = {
  alert: { android: 'warning', ios: 'exclamationmark.triangle' },
  branch: { android: 'fork_right', ios: 'arrow.triangle.branch' },
  bug: { android: 'bug_report', ios: 'ladybug' },
  build: { android: 'build', ios: 'wrench.and.screwdriver' },
  calendar: { android: 'calendar_today', ios: 'calendar' },
  chart: { android: 'bar_chart', ios: 'chart.bar' },
  check: { android: 'check_circle', ios: 'checkmark.circle' },
  clock: { android: 'schedule', ios: 'clock' },
  comment: { android: 'chat_bubble', ios: 'bubble.left' },
  commit: { android: 'commit', ios: 'smallcircle.filled.circle' },
  company: { android: 'apartment', ios: 'building.2' },
  deploy: { android: 'rocket_launch', ios: 'paperplane' },
  document: { android: 'description', ios: 'doc.text' },
  draft: { android: 'edit_note', ios: 'square.and.pencil' },
  issue: { android: 'adjust', ios: 'smallcircle.filled.circle' },
  merge: { android: 'merge', ios: 'arrow.triangle.merge' },
  money: { android: 'payments', ios: 'banknote' },
  person: { android: 'person', ios: 'person' },
  priority: { android: 'flag', ios: 'flag' },
  project: { android: 'grid_view', ios: 'square.grid.2x2' },
  'pull-request': { android: 'call_merge', ios: 'arrow.triangle.pull' },
  release: { android: 'package_2', ios: 'shippingbox' },
  repository: { android: 'book_2', ios: 'book.closed' },
  search: { android: 'search', ios: 'magnifyingglass' },
  security: { android: 'shield', ios: 'shield' },
  server: { android: 'dns', ios: 'server.rack' },
  tag: { android: 'sell', ios: 'tag' },
  team: { android: 'group', ios: 'person.2' },
}

export const CardIcon = ({ name, size, color }: { name: Name; size: number; color: string }) => (
  <SymbolView name={SYMBOLS[name]} size={size} tintColor={color} />
)

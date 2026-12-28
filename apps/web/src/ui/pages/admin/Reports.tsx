/** Admin → Reports: what people have reported in every workspace, for whoever runs this Echo. */
import { useUiExtensions } from '@rocketflare/kit-ui/components/plugins/plugin-extensions'
import type { ComponentType } from 'react'

export default function AdminReports() {
  // Drawn by the unit that takes the reports (`admin.reports`): the shell names no domain.
  const sections = useUiExtensions('admin.reports') as ComponentType[]
  return sections.map((Section, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list from the app's units
    <Section key={i} />
  ))
}

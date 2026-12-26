import { useMobile, useQuery, useQueryClient } from '@rocketflare/plugin-mobile/native'
import { z } from 'zod'

const KEY = ['home', 'folded']
const foldedSchema = z.array(z.string())

/** The sections of Home folded away, remembered on this phone. */
export function useFolded() {
  const { saved } = useMobile()
  const queries = useQueryClient()
  const { data: folded = [] } = useQuery({
    queryKey: KEY,
    queryFn: async () => (await saved?.read('folded', foldedSchema))?.value ?? [],
    networkMode: 'always',
  })
  const toggle = (id: string) => {
    const next = folded.includes(id) ? folded.filter(f => f !== id) : [...folded, id]
    queries.setQueryData(KEY, next)
    void saved?.write('folded', next)
  }
  return { folded, toggle }
}

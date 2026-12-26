/** Which of the files somebody chose a message can take, and why not the others. Pure. */
import { MESSAGE_FILE_MAX_BYTES, MESSAGE_FILES_MAX, messageFileFieldsSchema } from './index'

const LIMIT = `${MESSAGE_FILE_MAX_BYTES / (1024 * 1024)} MB`

export interface Choice {
  name: string
  size: number
}

/** The name sent with the upload: some sources give a file none. */
export const nameOf = (file: Pick<Choice, 'name'>) => file.name.trim() || 'file'
const namedWell = (file: Choice) =>
  messageFileFieldsSchema.shape.name.safeParse(nameOf(file)).success

/** Take what fits beside the `held` ones, and refuse the rest by name, a line each. */
export function chooseFiles<T extends Choice>(files: Iterable<T>, held: number) {
  const refused: string[] = []
  const taken: T[] = []
  for (const file of files) {
    if (file.size > MESSAGE_FILE_MAX_BYTES)
      refused.push(`${file.name} is too large. A file can be up to ${LIMIT}.`)
    else if (file.size === 0) refused.push(`${file.name} is empty.`)
    else if (!namedWell(file))
      refused.push(
        `${file.name} was not added. Rename it: a file name can be up to 255 characters, with no slashes.`
      )
    else if (held + taken.length >= MESSAGE_FILES_MAX)
      refused.push(`${file.name} was not added. A message holds ${MESSAGE_FILES_MAX} files.`)
    else taken.push(file)
  }
  return { taken, refused }
}

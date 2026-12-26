/** Where a file to send comes from. */
import { Choice } from '../conversation/Choice'
import { Sheet } from '../conversation/Sheet'
import type { Found } from './chosen'
import { pickFiles, pickPhotos, takePhoto } from './pick'

const NO_CAMERA = 'Echo may not use the camera. You can allow it in the phone’s settings.'

export function AttachSheet({
  room,
  onFound,
  onProblem,
  onClose,
}: {
  /** How many more this message holds. */
  room: number
  onFound: (found: Found[]) => void
  onProblem: (problem: string) => void
  onClose: () => void
}) {
  const from = (pick: () => Promise<Found[] | null>) => () => {
    onClose()
    pick().then(
      found => {
        if (!found) onProblem(NO_CAMERA)
        else if (found.length > 0) onFound(found)
      },
      () => onProblem('That did not open. Try again.')
    )
  }
  return (
    <Sheet onClose={onClose}>
      <Choice
        label="Photos"
        icon={{ android: 'photo_library', ios: 'photo.on.rectangle' }}
        onPress={from(() => pickPhotos(room))}
      />
      <Choice
        label="Take a photo"
        icon={{ android: 'photo_camera', ios: 'camera' }}
        onPress={from(takePhoto)}
      />
      <Choice
        label="Files"
        icon={{ android: 'folder_open', ios: 'folder' }}
        onPress={from(pickFiles)}
      />
    </Sheet>
  )
}

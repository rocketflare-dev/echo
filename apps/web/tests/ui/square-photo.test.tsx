/** A profile photo is cut to a small square before it is uploaded. */
import { makeSession, renderWithProviders } from '@rocketflare/kit-testkit/integration'
import { fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import Profile from '@/ui/pages/Profile'
import { squareOf, squarePhoto } from '@/ui/pages/square-photo'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const photo = new File(['x'], 'IMG_1234.jpg', { type: 'image/jpeg' })

it('takes the middle of a picture, and never enlarges a small one', () => {
  expect(squareOf(2018, 1178)).toEqual({ x: 420, y: 0, from: 1178, to: 320 })
  expect(squareOf(600, 900)).toEqual({ x: 0, y: 150, from: 600, to: 320 })
  expect(squareOf(100, 80)).toEqual({ x: 10, y: 0, from: 80, to: 80 })
})

it('answers a small file under a plain name, in the type the browser wrote', async () => {
  const close = vi.fn()
  vi.stubGlobal('createImageBitmap', async () => ({ width: 2018, height: 1178, close }))
  const drawImage = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as never)
  const wrote = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob')
  for (const [type, name] of [
    ['image/webp', 'photo.webp'],
    ['image/png', 'photo.png'],
  ] as const) {
    wrote.mockImplementation(done => done(new Blob(['small'], { type })))
    const small = await squarePhoto(photo)
    expect([small.name, small.type]).toEqual([name, type])
  }
  expect(drawImage.mock.calls[0]?.slice(1)).toEqual([420, 0, 1178, 1178, 0, 0, 320, 320])
  expect(close).toHaveBeenCalledTimes(2)
})

it('says so when the picture cannot be read, and uploads nothing', async () => {
  vi.stubGlobal('createImageBitmap', async () => {
    throw new Error('not a picture')
  })
  const asked = vi.fn(async () => new Response('{}', { status: 404 }))
  vi.stubGlobal('fetch', asked)
  renderWithProviders(<Profile />, { session: makeSession() })
  fireEvent.change(await screen.findByLabelText('Upload photo'), { target: { files: [photo] } })
  expect(await screen.findByText(/could not be read/)).toBeInTheDocument()
  expect(JSON.stringify(asked.mock.calls)).not.toContain('/api/uploads')
})

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { App, loadTools } from '../../web/App.tsx'

beforeAll(loadTools)
// No test may reach for a real server. A test that needs an answer brings its own.
beforeEach(() => void vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 })))
afterEach(() => {
  cleanup()
  localStorage.clear()
  history.pushState(null, '', '/')
})

export const click = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })
}
export const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
/** Opens an address of the page, the way a link does. */
export const visit = async (path: string) => {
  history.pushState(null, '', path || '/')
  await act(async () => {
    render(<App />)
  })
}
export const visible = (text: string | RegExp) => expect(screen.getByText(text)).toBeTruthy()

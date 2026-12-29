// @vitest-environment happy-dom
import { fireEvent, screen } from '@testing-library/react'
import { visible, visit } from './page.tsx'

vi.mock('../../src/ink.ts', () => ({ inkClient: () => ({}) }))
test('the example says no for a small crowd and opens for a larger one', async () => {
  await visit('')
  const slider = screen.getByRole('slider', { name: 'How many people put money in after you?' })
  visible('It says no.')
  fireEvent.change(slider, { target: { value: '0' } })
  visible(/everybody knows that it is you/)
  fireEvent.change(slider, { target: { value: '7' } })
  visible('It says no.')
  fireEvent.change(slider, { target: { value: '8' } })
  visible('It opens.')
  visible(/any of 8 other people/)
})

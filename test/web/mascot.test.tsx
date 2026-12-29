// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { Mascot } from '../../web/mascot/Mascot.tsx'
import { WORDS, type Mood } from '../../web/mascot/Mascot.tsx'

afterEach(cleanup)

test('every mood has its own picture and says in words what it shows', () => {
  const moods = Object.keys(WORDS) as Mood[],
    pictures = moods.map((mood) => {
      const { container, unmount } = render(<Mascot mood={mood} />),
        img = container.querySelector('img')!
      expect(img.alt).toBe(`Tuffbo is ${WORDS[mood]}.`)
      unmount()
      return img.getAttribute('src')
    })
  expect(moods).toHaveLength(5)
  expect(new Set(pictures).size).toBe(5)
})

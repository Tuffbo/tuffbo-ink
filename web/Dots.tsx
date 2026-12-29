import type { CSSProperties } from 'react'
import { SIREN } from './copy.ts'

/** One dot for each wallet that INKU robbed. The first one is broken, and the others follow, because nobody warned them. */
export function Dots({ all, late }: { all: number; late: number }) {
  return (
    <figure className="robbed">
      <div role="img" aria-label={SIREN.dots.label(all, late)}>
        {Array.from({ length: all }, (_, i) => (
          <i
            key={i}
            className={i === 0 ? 'one' : i < all - late ? 'early' : undefined}
            style={{ '--turn': i } as CSSProperties}
          />
        ))}
      </div>
      <figcaption>
        <span className="one">{SIREN.dots.one}</span>
        <span>{SIREN.dots.late(late)}</span>
      </figcaption>
    </figure>
  )
}

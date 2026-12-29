import { useId, useState } from 'react'
import { HOME } from './copy.ts'

/** Where the dots sit, in percent. Yours is the first. The others come around it in this order, so that a crowd grows evenly. */
const PLACES: [x: number, y: number][] = [
  [50, 50],
  [30, 36],
  [68, 64],
  [64, 27],
  [36, 70],
  [82, 44],
  [18, 54],
  [50, 17],
  [52, 84],
  [80, 78],
  [20, 20],
  [84, 18],
  [16, 82],
  [34, 52],
  [66, 46],
]
const OPENS = 8

/** Shows what the lock of Ghost Trade waits for. People move the slider themselves. */
export function CrowdDemo() {
  const id = useId(),
    [others, setOthers] = useState(2),
    open = others >= OPENS,
    { crowd } = HOME
  return (
    <div className={open ? 'demo open' : 'demo'}>
      <div className="dots" aria-hidden="true">
        {PLACES.map(([x, y], i) => (
          <svg
            key={i}
            viewBox="0 0 24 30"
            className={i === 0 ? 'you' : i <= others ? 'here' : undefined}
            style={{ left: `${x}%`, top: `${y}%` }}
          >
            <circle cx="12" cy="8" r="6.5" />
            <path d="M1.5 29c0-8 4.5-12 10.5-12s10.5 4 10.5 12z" />
          </svg>
        ))}
        <b>{crowd.you}</b>
      </div>
      <label htmlFor={id}>{crowd.slider}</label>
      <input
        id={id}
        type="range"
        min={0}
        max={PLACES.length - 1}
        value={others}
        aria-describedby={`${id}-says`}
        onChange={(e) => setOthers(Number(e.target.value))}
      />
      <p id={`${id}-says`} className="says" role="status">
        <strong>{open ? crowd.yes : crowd.no}</strong> {crowd.count(others)}
      </p>
      <p className="note">{crowd.note(OPENS)}</p>
    </div>
  )
}

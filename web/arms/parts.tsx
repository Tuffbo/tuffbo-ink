import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Mood } from '../mascot/Mascot.tsx'

/** `given` was pasted on the first screen. It is there only while the screen starts. */
export type ArmProps = { rest: string[]; given?: string | undefined; onMood(mood: Mood): void }

/** One question with one answer field. */
export function Ask({
  label,
  button,
  note,
  long,
  initial = '',
  busy,
  preset,
  onAsk,
  children,
}: {
  label: string
  button: string
  note?: string
  long?: boolean
  initial?: string
  busy?: boolean
  /** A new object replaces what is in the field. */ preset?: { text: string }
  onAsk(value: string): void
  children?: ReactNode
}) {
  const id = useId(),
    [value, setValue] = useState(initial),
    [seen, setSeen] = useState(preset)
  if (preset && preset !== seen) {
    setSeen(preset)
    setValue(preset.text)
  }
  const shared = {
    id,
    value,
    autoComplete: 'off',
    spellCheck: false,
    'aria-describedby': note ? `${id}-note` : undefined,
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (value.trim()) onAsk(value.trim())
  }
  return (
    <form className="ask" onSubmit={submit}>
      <label htmlFor={id}>{label}</label>
      <div className={long ? 'field long' : 'field'}>
        {long ? (
          <textarea {...shared} rows={5} onChange={(e) => setValue(e.target.value)} />
        ) : (
          <input {...shared} type="text" autoCapitalize="off" onChange={(e) => setValue(e.target.value)} />
        )}
        <button type="submit" className="main" aria-busy={busy}>
          {button}
        </button>
      </div>
      {note && (
        <p className="note" id={`${id}-note`}>
          {note}
        </p>
      )}
      {children}
    </form>
  )
}

/** The answer in words. It is always on the page, so that screen readers announce a change. */
export function Verdict({ tone, children }: { tone?: 'danger' | 'unsure' | 'plain'; children?: ReactNode }) {
  return (
    <p role="status" className={`verdict ${tone ?? 'plain'}`}>
      {children}
    </p>
  )
}

/** Runs one check at a time. The answer of an older one is thrown away. */
export function useLatest<T>() {
  const turn = useRef(0),
    [state, setState] = useState<{ busy: boolean; result?: T }>({ busy: false })
  const run = async (work: (isLatest: () => boolean) => Promise<T>) => {
    const mine = ++turn.current,
      isLatest = () => mine === turn.current
    setState({ busy: true })
    const result = await work(isLatest)
    if (isLatest()) setState({ busy: false, result })
  }
  return {
    ...state,
    run,
    forget: () => {
      turn.current++
      setState({ busy: false })
    },
  }
}

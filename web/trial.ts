import { within } from '../src/ghost/within.ts'
import { riddleOf, scalarOf, type Riddle } from '../src/ghost/trial.ts'

const MOST_WORKERS = 4,
  PATIENCE_MS = 60_000

/**
 * Which of these entries can be ours. It tries the key on thousands of them, which froze a phone for up to a minute, so it
 * runs beside the page. The key goes to a worker of this page and never leaves the device.
 */
export async function findOurs(viewingKey: Uint8Array, leaves: unknown[]): Promise<boolean[]> {
  const riddles = leaves.map((leaf) => (leaf ? riddleOf(leaf) : null)),
    maybe = leaves.map((leaf, i) => !!leaf && !riddles[i]),
    open = riddles.flatMap((r, i) => (r ? [i] : [])),
    scalar = scalarOf(viewingKey),
    count = Math.max(1, Math.min(MOST_WORKERS, (navigator.hardwareConcurrency || 2) - 1))
  await Promise.all(
    Array.from({ length: count }, async (_, turn) => {
      const mine = open.filter((_, i) => i % count === turn),
        found = await ask(
          scalar,
          mine.map((i) => riddles[i]!),
        )
      mine.forEach((i, n) => (maybe[i] = found[n]!))
    }),
  )
  return maybe
}

async function ask(scalar: Uint8Array, riddles: Riddle[]): Promise<boolean[]> {
  const worker = new Worker(new URL('./trial.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await within(
      PATIENCE_MS,
      new Promise<boolean[]>((done, fail) => {
        worker.onmessage = ({ data }) =>
          data?.length === riddles.length ? done(data) : fail(new Error('the worker failed'))
        worker.onerror = () => fail(new Error('the worker did not start'))
        worker.postMessage({ scalar, riddles })
      }),
    )
  } finally {
    worker.terminate()
  }
}

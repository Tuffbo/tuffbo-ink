import { Worker } from 'node:worker_threads'

/** The newest checked history of Railgun, as text. It is the same for every visitor, so asking for it tells us nothing about them. */
export type GhostFiles = { file(name: 'day' | 'week'): string | null }

/** Starts the thread that reads the history. Null until the first one was checked. */
export function keepRailgun(
  open = () => new Worker(new URL('./railgunWorker.ts', import.meta.url)),
  againMs = 60_000,
): GhostFiles & { stop(): Promise<void> } {
  const texts = new Map<string, string>()
  let worker: Worker,
    timer: NodeJS.Timeout | undefined,
    stopped = false
  const start = () => {
    worker = open()
    worker.unref()
    worker.on('message', (m: { name?: string; text?: string }) => {
      if (m.name && m.text) texts.set(m.name, m.text)
    })
    worker.on('error', () => {
      /* It ends after this, and starts again below. */
    })
    worker.once('exit', () => {
      if (!stopped) timer = setTimeout(start, againMs).unref()
    })
  }
  start()
  return {
    file: (name) => texts.get(name) ?? null,
    stop: async () => {
      stopped = true
      clearTimeout(timer)
      await worker.terminate()
    },
  }
}

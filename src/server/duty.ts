import { mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type Duty = {
  /** No other server was working when this one started. */ readonly isAlone: boolean
  isOn(): boolean
  /** Asks the server that is working to hand over. */ ask(): void
  close(): Promise<void>
}
type Options = {
  folder: string
  /** Stays the same when this server starts again after a crash. */ id: string
  /** Starts the work. The answer ends it, and is done only when nothing more will be written. */
  begin(): () => Promise<void>
  beatMs?: number
  /** After this long without a sign of life, a server counts as gone. */ deadMs?: number
}

/**
 * During an update two servers run side by side, but only one of them may write into the folder.
 * The one on duty keeps the time of a file fresh. A new server asks in a second file, and takes over when the first one is gone.
 */
export function openDuty({ folder, id, begin, beatMs = 1_000, deadMs = 30_000 }: Options): Duty {
  mkdirSync(folder, { recursive: true })
  const mine = join(folder, 'on-duty.json'),
    wish = join(folder, 'wants-duty.json')
  const ownerOf = (file: string): string | null => {
    try {
      const isAlive = Date.now() - statSync(file).mtimeMs < deadMs
      return isAlive ? (JSON.parse(readFileSync(file, 'utf8')) as { id: string }).id : null
    } catch {
      return null
    }
  }
  const sign = (file: string) => writeFileSync(file, JSON.stringify({ id }))
  const first = ownerOf(mine),
    isAlone = first === null || first === id
  let end: (() => Promise<void>) | undefined,
    ending: Promise<void> | undefined,
    isAsking = false,
    isClosed = false

  function take(): void {
    rmSync(mine, { force: true })
    try {
      // This fails when another server was faster.
      writeFileSync(mine, JSON.stringify({ id }), { flag: 'wx' })
    } catch {
      return
    }
    if (isAsking) rmSync(wish, { force: true })
    isAsking = false
    end = begin()
  }
  /** Ends the work, and only then lets somebody else begin. */
  function handOver(): Promise<void> {
    return (ending ??= (async () => {
      // Writing goes on until the last round is over, so the sign of life goes on too.
      const beat = setInterval(() => ownerOf(mine) === id && refresh(mine), beatMs)
      try {
        await end!()
      } finally {
        clearInterval(beat)
        end = ending = undefined
        if (ownerOf(mine) === id) rmSync(mine, { force: true })
      }
    })())
  }
  const refresh = (file: string) => {
    const now = new Date()
    try {
      utimesSync(file, now, now)
    } catch {
      sign(file)
    }
  }
  function look(): void {
    if (ending) return
    const owner = ownerOf(mine),
      next = ownerOf(wish)
    if (end) {
      // Somebody else has the place when this server stood still for too long.
      if ((next && next !== id) || (owner && owner !== id)) void handOver()
      else refresh(mine)
      return
    }
    if (isAsking) refresh(wish)
    // The place is kept free for the server that asked for it.
    if ((owner === null || owner === id) && (!next || next === id)) take()
  }
  if (isAlone) take()
  const timer = setInterval(() => {
    // A full disk or a missing folder must not end the server.
    try {
      look()
    } catch (error) {
      console.error(`Duty: a look failed (${(error as Error).name})`)
    }
  }, beatMs)
  return {
    isAlone,
    isOn: () => end !== undefined && !ending,
    ask() {
      if (end || isAsking || isClosed) return
      isAsking = true
      sign(wish)
    },
    async close() {
      isClosed = true
      clearInterval(timer)
      if (isAsking) rmSync(wish, { force: true })
      if (end) await handOver()
    },
  }
}

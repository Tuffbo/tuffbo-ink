import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const SCRATCH = join(import.meta.dirname, '..', '.scratch', 'anvil')

/**
 * Starts Anvil. By default it writes gigabytes of old states into the home folder and leaves them
 * there. Here they go into this project, and `stop` removes them.
 */
export function startNode(args: string[]) {
  mkdirSync(SCRATCH, { recursive: true })
  const folder = mkdtempSync(join(SCRATCH, 'run-'))
  const child = spawn('anvil', [...args, '--cache-path', folder, '--silent'], {
    stdio: 'ignore',
    windowsHide: true,
  })
  const ended = new Promise<void>((resolve) => {
    child.once('exit', () => resolve())
    child.once('error', () => resolve())
  })
  return {
    child,
    folder,
    async stop() {
      child.kill()
      await ended
      rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    },
  }
}

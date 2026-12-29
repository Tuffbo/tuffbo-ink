import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const SCRATCH = join(import.meta.dirname, '..', '.scratch', 'anvil')

/**
 * Starts Anvil. By default it writes gigabytes of old states into the home folder and leaves them
 * there. Here they go into this project, and `stop` removes them.
 *
 * Without `--port` the node takes a free port by itself and `port` tells which one. Looking for a free
 * port first is not enough: two tests can find the same one, and then both use the same chain.
 */
export function startNode(args: string[]) {
  mkdirSync(SCRATCH, { recursive: true })
  const folder = mkdtempSync(join(SCRATCH, 'run-'))
  const given = args.indexOf('--port')
  const child = spawn(
    'anvil',
    [...args, '--cache-path', folder, ...(given < 0 ? ['--port', '0'] : ['--silent'])],
    {
      stdio: ['ignore', given < 0 ? 'pipe' : 'ignore', 'ignore'],
      windowsHide: true,
    },
  )
  const ended = new Promise<void>((resolve) => {
    child.once('exit', () => resolve())
    child.once('error', () => resolve())
  })
  const port =
    given < 0
      ? new Promise<number>((resolve, reject) => {
          let said = ''
          // Goes on reading after the port is known, because a full pipe would stop the node.
          child.stdout!.on('data', (part: Buffer) => {
            if (said === 'enough') return
            said += part
            const found = /Listening on [\d.]+:(\d+)\s/.exec(said)
            if (!found) return
            said = 'enough'
            resolve(Number(found[1]))
          })
          child.once('error', reject)
          child.once('exit', () => reject(new Error('Anvil stopped before it was ready')))
        })
      : Promise.resolve(Number(args[given + 1]))
  // Whoever gave the port does not have to wait for it.
  port.catch(() => {})
  return {
    child,
    folder,
    port,
    async stop() {
      child.kill()
      await ended
      rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    },
  }
}

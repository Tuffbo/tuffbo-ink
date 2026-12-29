import { existsSync, readdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPublicClient, http } from 'viem'
import { startChain } from './anvil.ts'

const project = join(import.meta.dirname, '..')
const home = () => {
  const path = join(homedir(), '.foundry', 'anvil', 'tmp')
  return existsSync(path) ? readdirSync(path).length : 0
}
const runs = () => {
  const path = join(project, '.scratch', 'anvil')
  return existsSync(path) ? readdirSync(path) : []
}

test('the local chain writes nothing into the home folder and cleans up', async () => {
  const before = home(),
    chain = await startChain()
  await createPublicClient({ transport: http(chain.rpcUrl) }).request({
    method: 'anvil_mine',
    params: ['0x4b0'],
  } as never)
  await chain.deploy('NormalToken', ['A', 'A'])
  expect(chain.folder.startsWith(project)).toBe(true)
  expect(runs()).toContain(chain.folder.split(/[\\/]/).at(-1))
  await chain.stop()
  expect(existsSync(chain.folder)).toBe(false)
  expect(home()).toBe(before)
})
test('temporary files of the tests stay in the project', () =>
  expect(tmpdir().startsWith(project)).toBe(true))

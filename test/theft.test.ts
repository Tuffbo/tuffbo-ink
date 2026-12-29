import { createPublicClient, http, type PublicClient } from 'viem'
import { findCreator } from '../src/bite/creator.ts'
import { checkTheft } from '../src/bite/theft.ts'
import { asV2Pool, startChain, type Chain } from './anvil.ts'

let chain: Chain
let client: PublicClient
beforeAll(async () => {
  chain = await startChain()
  client = createPublicClient({ transport: http(chain.rpcUrl) })
})
afterAll(async () => {
  await chain?.stop()
})

const v2Pool = async (name: string) => asV2Pool(await chain.deployPooled(name))

test.each([
  ['NormalToken', 'clear'],
  ['Tax5Token', 'clear'],
  ['OwnerBackdoorToken', 'danger'],
  ['HiddenCreatorBackdoorToken', 'danger'],
  ['AnyoneBackdoorToken', 'danger'],
  ['HidesTheftToken', 'danger'],
  ['SelfOnlyBackdoorToken', 'danger'],
  ['SilentToken', 'unknown'],
])('%s gives %s', async (name, status) => {
  const pool = await v2Pool(name)
  const creator = await findCreator(client, pool.token)
  expect((await checkTheft(client, pool, creator)).status).toBe(status)
})
test('finds the creator', async () => {
  const pool = await v2Pool('NormalToken')
  expect(await findCreator(client, pool.token)).toBe(chain.deployer)
})
test('reports a creator that was not found', async () => {
  const r = await checkTheft(client, await v2Pool('NormalToken'), null)
  expect(r.status).toBe('unknown')
  expect(r.evidence).toContain('creator not tested')
})
test('a token that can not be bought is not cleared', async () => {
  const pool = await v2Pool('NormalToken')
  expect((await checkTheft(client, { ...pool, quoteReserve: 0n }, null)).status).toBe('unknown')
})

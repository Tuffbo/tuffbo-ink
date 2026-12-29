import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  createPublicClient,
  createWalletClient,
  erc20Abi,
  getAddress,
  http,
  type Address,
  type PublicClient,
} from 'viem'
import { withCase, type Case } from '../src/siren/case.ts'
import { proveTheft } from '../src/siren/prove.ts'
import { openSiren } from '../src/siren/siren.ts'
import { openPeople, readSuspects, type Suspect } from '../src/siren/suspects.ts'
import { startChain, type Chain } from './anvil.ts'

let chain: Chain, client: PublicClient, people: Address[]
const wallet = () => createWalletClient({ transport: http(chain.rpcUrl) })
beforeAll(async () => {
  chain = await startChain()
  client = createPublicClient({ transport: http(chain.rpcUrl) })
  people = await wallet().getAddresses()
})
afterAll(() => chain?.stop())

/** Calls a token as somebody, and answers with everything that looks like coins taken by another sender. */
async function suspectsOf(
  token: Address,
  sender: Address,
  functionName: 'transfer' | 'transferFrom',
  args: [Address, bigint] | [Address, Address, bigint],
  wellKnown = new Set<Address>(),
): Promise<Suspect[]> {
  const hash = await wallet().writeContract({
    account: sender,
    chain: null,
    address: token,
    abi: erc20Abi,
    functionName,
    args,
  } as never)
  const { blockNumber } = await client.waitForTransactionReceipt({ hash })
  const nodes = { client, logs: client }
  return (await readSuspects(nodes, openPeople(client), wellKnown, blockNumber, blockNumber)).suspects
}
const given = async (name: string, holder: Address) => {
  const token = await chain.deploy(name, ['ABC', 'ABC'])
  await chain.send(token, name, 'transfer', [holder, 1_000n])
  return token
}

test('a creator who takes coins without permission is found and proven', async () => {
  const [creator, victim, friend] = people as [Address, Address, Address]
  const token = await given('HiddenCreatorBackdoorToken', victim)
  const [found, ...more] = await suspectsOf(token, creator, 'transferFrom', [victim, friend, 400n])
  expect(more).toEqual([])
  expect(found).toMatchObject({ token: getAddress(token), victim: getAddress(victim), amount: 400n })
  expect(await proveTheft(client, found!)).toBe(true)
})

test('taking coins with permission is no theft', async () => {
  const [, owner, app, friend] = people as [Address, Address, Address, Address]
  const token = await given('NormalToken', owner)
  const hash = await wallet().writeContract({
    account: owner,
    chain: null,
    address: token,
    abi: erc20Abi,
    functionName: 'approve',
    args: [app, 500n],
  })
  await client.waitForTransactionReceipt({ hash })
  const [found] = await suspectsOf(token, app, 'transferFrom', [owner, friend, 400n])
  expect(await proveTheft(client, found!)).toBe(false)
})

test('coins that the owner sends, and well-known tokens, are not even looked at', async () => {
  const [creator, owner, friend] = people as [Address, Address, Address]
  const token = await given('HiddenCreatorBackdoorToken', owner)
  expect(await suspectsOf(token, owner, 'transfer', [friend, 10n])).toEqual([])
  const known = new Set([getAddress(token)])
  expect(await suspectsOf(token, creator, 'transferFrom', [owner, friend, 10n], known)).toEqual([])
})

const at = (n: number) => getAddress(`0x${n.toString(16).padStart(40, '0')}`)
const [TOKEN, THIEF] = [at(0xa1), at(0xb2)]
const theft = (victim: number, block: bigint, token = TOKEN): Suspect => ({
  token,
  victim: at(victim),
  amount: 1n,
  tx: `0x${block.toString(16).padStart(64, '0')}`,
  block,
  call: { from: THIEF, to: token, data: '0x', value: 0n },
})
function open(folder = mkdtempSync('.scratch/tmp-siren-'), past: Case[] = []) {
  const news: Suspect[] = [],
    rung: Case[] = [],
    read: [bigint, bigint][] = []
  const box = {
    head: 1_000n,
    time: 1_800_000_000_000,
    isTheft: true as boolean | null,
    name: 'ABC' as string | undefined,
  }
  const siren = openSiren({
    folder,
    past,
    now: () => box.time,
    head: async () => box.head,
    read: async (from, to) => {
      read.push([from, to])
      return { moves: 10, suspects: news.splice(0) }
    },
    prove: async () => box.isTheft,
    nameOf: async () => box.name,
    onCase: (found) => rung.push(found),
  })
  const next = (...suspects: Suspect[]) => {
    news.push(...suspects)
    box.head += 5n
    box.time += 5_000
    return siren.round()
  }
  return { siren, folder, rung, read, box, next }
}

test('rings once for each token, and counts every wallet once', async () => {
  const { siren, rung, next } = open()
  await next(theft(1, 1_003n), theft(2, 1_004n))
  await next(theft(2, 1_008n), theft(3, 1_009n))
  expect(rung).toHaveLength(1)
  expect(rung[0]).toMatchObject({ token: TOKEN, name: 'ABC', thief: THIEF, victims: 1 })
  expect(siren.find(TOKEN)).toMatchObject({ victims: 3, thefts: 4 })
  expect(siren.view().read).toBe(20)
})

test('stays quiet without a proof, and for a token that nobody can trade', async () => {
  const { siren, rung, box, next } = open()
  for (const isTheft of [false, null]) {
    box.isTheft = isTheft
    await next(theft(1, 1_003n))
  }
  Object.assign(box, { isTheft: true, name: undefined })
  await next(theft(1, 1_013n))
  expect(rung).toEqual([])
  expect(siren.view().cases).toEqual([])
})

test('goes on after a restart where it stopped, and does not ring again', async () => {
  const first = open()
  await first.next(theft(1, 1_003n))
  const again = open(first.folder)
  again.box.head = 1_100n
  await again.next(theft(1, 1_050n))
  expect(again.read).toEqual([
    [1_006n, 1_065n],
    [1_066n, 1_105n],
  ])
  expect(again.rung).toEqual([])
  expect(again.siren.find(TOKEN)).toMatchObject({ victims: 1, thefts: 2 })
})

test('says since when it has listened, and starts over after a gap', async () => {
  const first = open()
  await first.next()
  const start = first.box.time
  await first.next()
  first.siren.close()
  expect(first.siren.view()).toMatchObject({ since: start, at: start + 5_000 })
  const again = open(first.folder)
  Object.assign(again.box, { head: 1_020n, time: start + 20_000 })
  await again.next()
  expect(again.siren.view().since).toBe(start)
  Object.assign(again.box, { head: 90_000_000n, time: start + 9_000_000_000 })
  await again.next()
  const { since, at } = again.siren.view()
  expect(since).toBeGreaterThan(start)
  expect(at - since).toBe(Number(again.read.at(-1)![1] - again.read[1]![0]) * 1_000)
})

test('a file without a start does not claim more than it knows', async () => {
  const { folder, siren, next } = open()
  await next()
  siren.close()
  const file = join(folder, 'siren.json'),
    { since: _, ...old } = JSON.parse(readFileSync(file, 'utf8')) as { since: number }
  writeFileSync(file, JSON.stringify(old))
  const again = open(folder)
  expect(again.siren.view().since).toBe(again.box.time)
})

test('after a handover nothing is written', async () => {
  const { siren, folder, rung, next } = open()
  await next()
  siren.close()
  const before = readFileSync(join(folder, 'siren.json'), 'utf8')
  await next(theft(1, 1_008n))
  expect(readFileSync(join(folder, 'siren.json'), 'utf8')).toBe(before)
  expect(rung).toEqual([])
})

test('a damaged file stops the start instead of forgetting the cases', () => {
  const folder = mkdtempSync('.scratch/tmp-siren-')
  writeFileSync(join(folder, 'siren.json'), '{')
  expect(() => open(folder)).toThrow()
})

test('a proven theft counts more than a clean test', () => {
  const found = { token: TOKEN, thief: THIEF, victims: 92 } as Case
  const clean = {
    token: TOKEN,
    verdict: 'no-danger-found' as const,
    findings: [{ check: 'theft' as const, status: 'clear' as const, evidence: '' }],
  }
  expect(withCase(clean, undefined)).toBe(clean)
  const report = withCase(clean, found)
  expect(report.verdict).toBe('danger')
  expect(report.findings).toEqual([
    {
      check: 'theft',
      status: 'danger',
      evidence: `${THIEF} already took it out of 92 wallets without permission`,
    },
  ])
})

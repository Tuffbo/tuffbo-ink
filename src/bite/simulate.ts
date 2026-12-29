import {
  decodeErrorResult,
  getAddress,
  numberToHex,
  parseAbi,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'

export type SimCall = { from: Address; to: Address; data: Hex; value?: bigint }
export type Override = { address: Address; code?: Hex; balance?: bigint }
export type CallResult = { ok: true; data: Hex } | { ok: false; reason: string }

type RawCall = { status: Hex; returnData: Hex; error?: { message?: string; data?: Hex } }

const errors = parseAbi(['error Error(string)', 'error Panic(uint256)'])
const wrapper = parseAbi(['error PayFailed(bytes)'])

/** The token chooses its revert text, so control and direction characters must not reach the screen. */
export const cleanReason = (text: string) =>
  text
    .replace(/[\p{C}\s]+/gu, ' ')
    .trim()
    .slice(0, 120)

const readable = (data: Hex): string => cleanReason(String(decodeErrorResult({ abi: errors, data }).args[0]))

export function reasonOf(call: RawCall): string {
  const data = call.error?.data ?? call.returnData
  try {
    return readable(data)
  } catch {
    /* not a standard error */
  }
  try {
    // Opened once only. The token chooses the content, so it could nest wrappers without end.
    const [inner] = decodeErrorResult({ abi: wrapper, data }).args
    try {
      return readable(inner)
    } catch {
      return 'token refused with an unreadable reason'
    }
  } catch {
    /* not the wrapper */
  }
  return cleanReason(
    [call.error?.message ?? 'reverted', data && data !== '0x' ? data.slice(0, 10) : ''].join(' '),
  )
}

/** Fresh addresses keep a token from recognising the simulation by its accounts. */
export const randomAddress = (): Address => getAddress(toHex(crypto.getRandomValues(new Uint8Array(20))))

const randomBelow = (limit: number): bigint => BigInt(crypto.getRandomValues(new Uint32Array(1))[0]! % limit)

/** Lets an account pay for gas inside the simulation. A fixed amount would give the simulation away. */
export const gasMoney = (): bigint =>
  2n * 10n ** 17n + randomBelow(1_000_000_000) * 10n ** 9n + randomBelow(1_000_000_000)

type Head = { number: bigint; timestamp: bigint; baseFeePerGas: bigint | null }
const heads = new WeakMap<PublicClient, { until: number; head: Head }>()

/** One check runs many simulations, so the latest block is read again only after some seconds. */
async function latestBlock(client: PublicClient, fresh: boolean): Promise<Head> {
  const known = heads.get(client)
  if (!fresh && known && Date.now() < known.until) return known.head
  const head = await client.getBlock({ blockTag: 'latest' })
  heads.set(client, { until: Date.now() + 5_000, head })
  return head
}

/** Ink makes one block per second. The node accepts about 250 blocks in one simulation. */
export const LONGEST_REAL_WAIT = 240
const FILLER_BLOCKS = 20

/**
 * Runs calls in consecutive simulated blocks on top of the latest block. Nothing is sent to the chain.
 * Accounts with a balance override pay for gas. `waitSeconds` moves the last block into the future.
 * Up to LONGEST_REAL_WAIT, every second has its own block, as on Ink. A longer wait jumps, and a
 * token can notice that, so its result must not count as clean.
 * Throws if the node can not run the simulation. A reverted call is a normal result.
 */
export async function simulate(
  client: PublicClient,
  overrides: Override[],
  blocks: SimCall[][],
  waitSeconds = 0,
): Promise<CallResult[][]> {
  const stateOverrides = Object.fromEntries(
    overrides.map(({ address, code, balance }) => [
      address,
      { ...(code && { code }), ...(balance !== undefined && { balance: numberToHex(balance) }) },
    ]),
  )
  const paying = new Set(overrides.filter((o) => o.balance !== undefined).map((o) => o.address))
  // A wait is simulated on top of this exact block, so an older one could miss a new pool.
  const head = await latestBlock(client, waitSeconds > 0)
  // A token can read these, so they follow the real chain and the tip changes every time.
  const baseFee = head.baseFeePerGas ?? 1_000_000n
  const gasPrice = numberToHex(baseFee + 10_000n + randomBelow(500_000))

  const jumps = waitSeconds > LONGEST_REAL_WAIT
  const fillers: SimCall[][] = Array.from({ length: jumps ? FILLER_BLOCKS : waitSeconds }, () => [])
  const sequence = [...blocks.slice(0, -1), ...fillers, blocks.at(-1)!]
  const timeOf = (i: number) =>
    Number(head.timestamp) + 1 + i + (jumps && i === sequence.length - 1 ? waitSeconds : 0)
  const blockStateCalls = sequence.map((calls, i) => ({
    ...(i === 0 && { stateOverrides }),
    blockOverrides: {
      baseFeePerGas: numberToHex(baseFee),
      ...(waitSeconds > 0 && { time: numberToHex(timeOf(i)) }),
    },
    calls: calls.map((c) => ({
      from: c.from,
      to: c.to,
      input: c.data,
      ...(c.value !== undefined && { value: numberToHex(c.value) }),
      ...(paying.has(c.from) && { gasPrice }),
    })),
  }))
  // The times above are only valid on top of the block that they were counted from.
  const base = waitSeconds > 0 ? numberToHex(head.number) : 'latest'
  const request = client.request as (args: { method: string; params: unknown[] }) => Promise<unknown>
  const raw = (await request({ method: 'eth_simulateV1', params: [{ blockStateCalls }, base] })) as {
    calls: RawCall[]
  }[]
  if (raw.length !== sequence.length || raw.some((b, i) => b.calls.length !== sequence[i]!.length)) {
    throw new Error('incomplete simulation result')
  }
  return raw
    .filter((_, i) => i < blocks.length - 1 || i === raw.length - 1)
    .map((b) =>
      b.calls.map((c): CallResult =>
        c.status === '0x1' ? { ok: true, data: c.returnData } : { ok: false, reason: reasonOf(c) },
      ),
    )
}

import { getAddress, parseAbiItem, zeroAddress, type Address, type Hex, type PublicClient } from 'viem'

const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)')
const AT_ONCE = 6
const MOST_KNOWN = 50_000

/** Coins that left a wallet in a transaction that somebody else sent. Most of them are fine: the owner gave permission before. */
export type Suspect = {
  token: Address
  victim: Address
  amount: bigint
  tx: Hex
  block: bigint
  call: { from: Address; to: Address; data: Hex; value: bigint }
}

/** Remembers which addresses are ordinary wallets. Contracts and smart wallets often let others send for them. */
export function openPeople(client: PublicClient) {
  const known = new Map<Address, boolean>()
  return async (addresses: Address[]): Promise<Set<Address>> => {
    const unknown = addresses.filter((address) => !known.has(address))
    if (known.size + unknown.length > MOST_KNOWN) known.clear()
    await inParts(unknown, async (address) => {
      known.set(address, (await client.getCode({ address })) === undefined)
    })
    return new Set(addresses.filter((address) => known.get(address)))
  }
}

async function inParts<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += AT_ONCE) await Promise.all(items.slice(i, i + AT_ONCE).map(work))
}

/** Reads every coin movement in these blocks, and picks the ones that the owner didn't send. */
export async function readSuspects(
  { client, logs }: { client: PublicClient; logs: PublicClient },
  people: ReturnType<typeof openPeople>,
  wellKnown: ReadonlySet<Address>,
  fromBlock: bigint,
  toBlock: bigint,
): Promise<{ moves: number; suspects: Suspect[] }> {
  // `strict` leaves out NFTs, which use the same event with another shape.
  const moves = await logs.getLogs({ event: TRANSFER, strict: true, fromBlock, toBlock })
  // An issuer like Circle may take coins back by law, so well-known tokens never count.
  // New coins come from the zero address, and that is nobody's wallet.
  const coins = moves.filter(
    ({ address, args }) =>
      args.value > 0n && args.from !== zeroAddress && !wellKnown.has(getAddress(address)),
  )
  const owners = await people([...new Set(coins.map(({ args }) => args.from))])
  const fromPeople = coins.filter(({ args }) => owners.has(args.from))
  const sent = new Map<Hex, Suspect['call'] | null>()
  await inParts([...new Set(fromPeople.map((move) => move.transactionHash))], async (hash) => {
    const { from, to, input, value } = await client.getTransaction({ hash })
    sent.set(hash, to && { from: getAddress(from), to, data: input, value })
  })
  const suspects = fromPeople.flatMap(({ address, args, transactionHash: tx, blockNumber }): Suspect[] => {
    const call = sent.get(tx)
    // The call has to name the victim. Otherwise it can't be tried on another wallet.
    const isNamed = call?.data.toLowerCase().includes(args.from.slice(2).toLowerCase())
    if (!call || !isNamed || call.from === args.from) return []
    return [
      { token: getAddress(address), victim: args.from, amount: args.value, tx, block: blockNumber, call },
    ]
  })
  return { moves: moves.length, suspects }
}

import {
  createWalletClient,
  getAddress,
  http,
  isAddress,
  isHex,
  size,
  type Address,
  type PublicClient,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { ink } from 'viem/chains'
import { bite } from '../bite/bite.ts'
import { INK_NODES, inkClient } from '../ink.ts'
import { DOLLARS } from '../pay/dollars.ts'
import { openCarrier } from './carrier.ts'
import { openCourier } from './courier.ts'
import { openTill, type Sale, type Till } from './paid.ts'

const NOTE =
  'This is true for the moment of the test. "no-danger-found" is not a promise: a trap can wait, recognise the test, or change later.'

export const tokenSale = (client: PublicClient, check: typeof bite = bite): Sale => ({
  price: 10_000n,
  says: 'Buys and sells a token on Ink in a simulation and looks for refused sales, hidden theft, pools that one wallet can empty, and fake INK tokens',
  input: 'address',
  read: (text) => (isAddress(text, { strict: false }) ? getAddress(text) : null),
  async answer(address) {
    const [{ pool: _, ...report }, block] = await Promise.all([
      check(client, address),
      client.getBlockNumber(),
    ])
    return report.verdict === 'cannot-check' ? null : { ...report, block: String(block), note: NOTE }
  },
})

type Services = { shop?: Till; courier?: Till }

/**
 * Reads the settings. With PAY_KEY we carry payments of others and pay their network fee. With PAY_TO as well, the paid checks open.
 * No message repeats the key.
 */
export function servicesFrom(
  { PAY_KEY, PAY_TO }: { PAY_KEY?: string | undefined; PAY_TO?: string | undefined },
  origin: string | undefined,
  trustProxy = false,
): Services {
  if (!PAY_KEY && !PAY_TO) return {}
  if (!PAY_KEY || !isHex(PAY_KEY) || size(PAY_KEY) !== 32)
    throw new Error('PAY_KEY must be the private key of the wallet that pays the network fees.')
  if (PAY_TO && !isAddress(PAY_TO)) throw new Error('PAY_TO must be the address that receives the money.')
  if (!origin) throw new Error('ORIGIN must be set, because the offers contain full links.')
  const client = inkClient(),
    carrier = openCarrier({
      client,
      wallet: createWalletClient({
        account: privateKeyToAccount(PAY_KEY),
        chain: ink,
        transport: http(INK_NODES[0]),
      }),
    })
  return {
    courier: openCourier({ carrier, origin, trustProxy }),
    ...(PAY_TO && {
      shop: openTill({
        client,
        carrier,
        dollar: DOLLARS[0]!,
        payTo: PAY_TO as Address,
        origin,
        sales: { '/api/token': tokenSale(client) },
      }),
    }),
  }
}

import {
  bytesToHex,
  encodeAbiParameters,
  formatUnits,
  getAddress,
  isAddress,
  isAddressEqual,
  keccak256,
  parseUnits,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem'
import { DECIMALS, dollarNamed, DOLLARS, type Dollar } from './dollars.ts'

/** A link that asks for dollars. People open it as a page, and programs get the terms of x402 from the same address. */
export type PayRequest = {
  to: Address
  amount: bigint
  dollar: Dollar
  /** With a number, one wallet can pay the link only once. Without it, the link can be paid again and again. */
  id?: string
}
/** Less than a cent is refused, because it would only be used to waste our fees. */
export const LEAST = 10_000n
export const LONGEST_NOTE = 140
const FIELDS = new Set(['to', 'amount', 'dollar', 'id'])

export const newId = (): string => bytesToHex(crypto.getRandomValues(new Uint8Array(8))).slice(2)
export const queryOf = ({ to, amount, dollar, id }: PayRequest): string =>
  new URLSearchParams({
    to,
    amount: formatUnits(amount, DECIMALS),
    dollar: dollar.symbol,
    ...(id && { id }),
  }).toString()

/** The note stays behind the "#", so browsers do not send it to our server. */
export const writeLink = (site: string, request: PayRequest, note = ''): string =>
  `${site}/pay?${queryOf(request)}${note ? `#${encodeURIComponent(note.slice(0, LONGEST_NOTE))}` : ''}`

export function readNote(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#/, '')).slice(0, LONGEST_NOTE)
  } catch {
    return ''
  }
}

/** Refuses everything that is not complete and exact. A changed letter in the address is noticed by its checksum. */
export function readRequest(
  params: URLSearchParams,
  dollars: readonly Dollar[] = DOLLARS,
): PayRequest | null {
  const names = [...params.keys()]
  if (names.some((name) => !FIELDS.has(name)) || new Set(names).size !== names.length) return null
  const to = params.get('to') ?? '',
    amount = params.get('amount') ?? '',
    id = params.get('id'),
    dollar =
      dollars === DOLLARS
        ? dollarNamed(params.get('dollar'))
        : dollars.find((d) => d.symbol === params.get('dollar'))
  if (!dollar || !isAddress(to) || isAddressEqual(to, zeroAddress) || isAddressEqual(to, dollar.address))
    return null
  if (!/^\d{1,12}(\.\d{1,6})?$/.test(amount) || (id !== null && !/^[0-9a-f]{16}$/.test(id))) return null
  const value = parseUnits(amount as `${number}`, DECIMALS)
  return value < LEAST ? null : { to: getAddress(to), amount: value, dollar, ...(id && { id }) }
}

/** The dollar accepts each number of a wallet once. So the number of the link protects its payer from paying twice. */
export function nonceFor({ to, amount, dollar, id }: PayRequest): Hex {
  if (!id) return bytesToHex(crypto.getRandomValues(new Uint8Array(32)))
  return keccak256(
    encodeAbiParameters(
      [{ type: 'string' }, { type: 'address' }, { type: 'uint256' }, { type: 'address' }, { type: 'string' }],
      ['pay link', to, amount, dollar.address, id],
    ),
  )
}

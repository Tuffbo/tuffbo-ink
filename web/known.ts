import type { Address } from 'viem'

/** Addresses that the maker of the token or of Ink publishes. `source` is where we read it on December 28, 2026. */
const KNOWN: { address: Address; name: string; source: string }[] = [
  {
    address: '0x0200C29006150606B650577BBE7B6248F58470c1',
    name: 'USD₮0',
    source: 'https://docs.usdt0.to/technical-documentation/deployments',
  },
  {
    address: '0x4200000000000000000000000000000000000006',
    name: 'Wrapped Ether',
    source: 'https://docs.inkonchain.com/useful-information/contracts',
  },
]
export const knownToken = (address: string) =>
  KNOWN.find((token) => token.address.toLowerCase() === address.toLowerCase())

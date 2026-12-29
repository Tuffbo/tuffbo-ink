import type { Address } from 'viem'

export const INK_ID = 57073
export type Dollar = {
  symbol: string
  address: Address
  /** Both are part of every signature. */ name: string
  version: string
}
export const DECIMALS = 6

/** Dollars on Ink that can be paid by signature. Name and version were compared with the domain separator on the chain on December 29, 2026. */
export const DOLLARS: readonly Dollar[] = [
  { symbol: 'USDC', address: '0x2D270e6886d130D724215A266106e6832161EAEd', name: 'USDC', version: '2' },
  { symbol: 'USDT0', address: '0x0200C29006150606B650577BBE7B6248F58470c1', name: 'USD₮0', version: '1' },
]
export const dollarNamed = (symbol: string | null): Dollar | undefined =>
  DOLLARS.find((d) => d.symbol === symbol)

export const domainOf = ({ address, name, version }: Dollar) =>
  ({ name, version, chainId: INK_ID, verifyingContract: address }) as const
export const AUTHORIZATION = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
} as const

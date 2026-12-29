import type { Address } from 'viem'

/** A signature is good for this long, so an old one that leaked can not connect the wallet to another chat. */
export const MESSAGE_LIFE_MS = 10 * 60_000

/** The text that the owner of a wallet signs. The page and the server build the same one. */
export const guardMessage = (owner: Address, issued: number): string =>
  [
    'Connect this wallet to Night Watch on tuffbo.com.',
    `Wallet: ${owner}`,
    `Time: ${new Date(issued).toISOString()}`,
    'This is not a transaction. It moves nothing and costs nothing.',
  ].join('\n\n')

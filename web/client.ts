import type { Address } from 'viem'
import spenderList from '../data/ink-spenders.json' with { type: 'json' }
import tokenList from '../data/ink-tokens.json' with { type: 'json' }
import { inkClient } from '../src/ink.ts'
import type { Spender } from '../src/wallet/approvals.ts'

/** The one connection of the page to Ink. */
export const ink = inkClient()
const TOKENS = tokenList.tokens as {
  address: Address
  symbol: string
  name: string
  decimals: number
}[]
export const TOKEN_ADDRESSES = TOKENS.map((token) => token.address)
export const SPENDERS = spenderList as Spender[]
export const tokenAt = (address: Address) =>
  TOKENS.find((token) => token.address.toLowerCase() === address.toLowerCase())

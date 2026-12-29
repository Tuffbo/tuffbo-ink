import type { Address, Hex, PublicClient } from 'viem'
import { moveOut } from './moveOut.ts'
import { moveToken } from './moveToken.ts'

export type Emptied =
  /** `stuck` are tokens that refuse to move. Everything else has left. */
  | { state: 'done'; stuck: Address[] }
  | { state: 'needs-eth'; missing: bigint }
  /** Sent, but the end was not seen. Nothing may be sent again before the address was read again. */
  | { state: 'unknown'; hash: Hex }
  | { state: 'too-little' | 'fee-too-high' | 'failed' }

/** Moves everything out of a one-time address: first the tokens, then the ETH, because the ETH pays for the tokens. Stops at the first problem. */
export async function emptyOut(
  client: PublicClient,
  key: Hex,
  tokens: Address[],
  to: Address,
  { token: move = moveToken, eth = moveOut } = {},
): Promise<Emptied> {
  const stuck: Address[] = []
  for (const token of tokens) {
    const moved = await move(client, key, token, to)
    if (moved.state === 'token-refuses') stuck.push(token)
    else if (moved.state === 'unknown') return { state: 'unknown', hash: moved.hash }
    else if (moved.state === 'needs-eth') return moved
    else if (moved.state !== 'done' && moved.state !== 'empty') return { state: moved.state }
  }
  const rest = await eth(client, key, to)
  if (rest.state === 'unknown') return { state: 'unknown', hash: rest.hash }
  if (rest.state === 'done' || (rest.state === 'too-little' && stuck.length < tokens.length))
    return { state: 'done', stuck }
  return { state: rest.state }
}

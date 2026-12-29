import { isHex, type Address, type Hex, type PublicClient } from 'viem'
import { codeOf, INK, sendFrom, type Provider } from './provider.ts'
import { settled } from './settled.ts'

export type Sent =
  | { state: 'done'; hash: Hex }
  /** Sent, but the result is not known yet. Sending it again could pay twice. */
  | { state: 'unknown'; hash: Hex }
  | { state: 'refused' | 'wrong-wallet' | 'wrong-network' | 'failed' }

/** Asks the wallet for one transaction and waits until the chain shows it. Never throws, and never sends twice. */
export async function sendAndWait(
  wallet: Provider,
  client: PublicClient,
  owner: Address,
  call: { to: Address; data: Hex; value?: bigint; gas?: bigint },
  { waitMs = 60_000, chainId = INK }: { waitMs?: number; chainId?: number } = {},
): Promise<Sent> {
  try {
    const hash = await sendFrom(wallet, owner, call, chainId)
    if (hash === 'wrong-wallet' || hash === 'wrong-network') return { state: hash }
    if (!isHex(hash)) return { state: 'failed' }
    const receipt = await settled(client, hash, waitMs)
    if (!receipt) return { state: 'unknown', hash }
    if (receipt.status !== 'success') return { state: 'failed' }
    return { state: 'done', hash: receipt.transactionHash }
  } catch (error) {
    return { state: codeOf(error) === 4001 ? 'refused' : 'failed' }
  }
}

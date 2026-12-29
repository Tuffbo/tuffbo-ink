import { encodeFunctionData, parseAbi, parseEther, type Address, type Hex, type PublicClient } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { askMany, numberIn } from '../wallet/calls.ts'
import { settled } from '../wallet/settled.ts'
import { broadcast } from './broadcast.ts'

/** Ink also charges for storing the transaction on Ethereum. This contract tells how much. */
const FEE_ORACLE: Address = '0x420000000000000000000000000000000000000F'
const oracleAbi = parseAbi(['function getL1FeeUpperBound(uint256 size) view returns (uint256)'])
/** A plain payment is smaller than this. */
const BYTES = 150n

/** A transaction costs far less than this on Ink. Anything above comes from a node that is broken or dishonest. */
export const MOST_FEE = parseEther('0.001')

export async function storageFee(client: PublicClient, bytes: bigint): Promise<bigint> {
  const [answer] = await askMany(client, [
    {
      to: FEE_ORACLE,
      data: encodeFunctionData({ abi: oracleAbi, functionName: 'getL1FeeUpperBound', args: [bytes] }),
    },
  ])
  return numberIn(answer) ?? 0n
}

/**
 * Sends all ETH of a one-time address to `to`. This connects the two addresses in public, so the
 * screen must say so before. Never throws, and never sends twice.
 */
export async function moveOut(
  client: PublicClient,
  key: Hex,
  to: Address,
  waitMs = 60_000,
): Promise<
  | { state: 'done' | 'unknown'; hash: Hex; moved: bigint }
  | { state: 'too-little' | 'fee-too-high' | 'failed' }
> {
  const account = privateKeyToAccount(key),
    { address } = account
  try {
    const [balance, chainId, nonce, fees, storage] = await Promise.all([
      client.getBalance({ address }),
      client.getChainId(),
      client.getTransactionCount({ address, blockTag: 'pending' }),
      client.estimateFeesPerGas(),
      storageFee(client, BYTES),
    ])
    const gas =
      balance > 0n ? await client.estimateGas({ account: address, to, value: 1n, gasPrice: 0n }) : 21_000n
    const fee = gas * fees.maxFeePerGas + 2n * storage,
      value = balance - fee
    if (fee > MOST_FEE) return { state: 'fee-too-high' }
    if (value <= 0n) return { state: 'too-little' }
    const serializedTransaction = await account.signTransaction({
      type: 'eip1559',
      chainId,
      nonce,
      gas,
      to,
      value,
      maxFeePerGas: fees.maxFeePerGas,
      maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
    })
    const hash = await broadcast(client, serializedTransaction)
    const receipt = await settled(client, hash, waitMs)
    if (!receipt) return { state: 'unknown', hash, moved: value }
    return receipt.status === 'success' ? { state: 'done', hash, moved: value } : { state: 'failed' }
  } catch {
    return { state: 'failed' }
  }
}

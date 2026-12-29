import {
  encodeFunctionData,
  erc20Abi,
  isAddressEqual,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { simulate } from '../bite/simulate.ts'
import { numberIn } from '../wallet/calls.ts'
import { type Provider } from '../wallet/provider.ts'
import { settled } from '../wallet/settled.ts'
import { broadcast } from './broadcast.ts'
import { MOST_FEE, storageFee } from './moveOut.ts'
import { balanceData, tokenBalance } from '../wallet/balance.ts'
import { sendAndWait, type Sent } from '../wallet/sendAndWait.ts'

type TokenMove =
  /** `arrives` comes from the simulation just before. It is less than what was sent if the token keeps a part. */
  | { state: 'done' | 'unknown'; hash: Hex; arrives: bigint }
  /** Every transaction is paid in ETH, and this address has too little. `payFee` can send it. */
  | { state: 'needs-eth'; missing: bigint }
  | { state: 'empty' | 'token-refuses' | 'fee-too-high' | 'failed' }

/**
 * Sends all of one token from a one-time address to `to`. This connects the two addresses in public,
 * so the screen must say so before. Move the tokens before the ETH, because each move is paid in ETH.
 * Never throws, and never sends twice.
 */
export async function moveToken(
  client: PublicClient,
  key: Hex,
  token: Address,
  to: Address,
  waitMs = 60_000,
): Promise<TokenMove> {
  const account = privateKeyToAccount(key),
    { address } = account
  if ([address, token, zeroAddress].some((bad) => isAddressEqual(bad, to))) return { state: 'failed' }
  const balanceOf = (who: Address) => ({
    from: address,
    to: token,
    data: balanceData(who),
  })
  try {
    const amount = await tokenBalance(client, token, address)
    if (amount === 0n) return { state: 'empty' }
    const data = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, amount] })
    // Some tokens answer "done" and move nothing, so the balances decide.
    const [before, , after] = (
      await simulate(client, [], [[balanceOf(to), { from: address, to: token, data }, balanceOf(to)]])
    )[0]!
    const [had, has] = [numberIn(before), numberIn(after)]
    if (had === null || has === null || has <= had) return { state: 'token-refuses' }

    const [eth, chainId, nonce, fees, storage, estimate] = await Promise.all([
      client.getBalance({ address }),
      client.getChainId(),
      client.getTransactionCount({ address, blockTag: 'pending' }),
      client.estimateFeesPerGas(),
      storageFee(client, 250n),
      client.estimateGas({ account: address, to: token, data, gasPrice: 0n }),
    ])
    const gas = (estimate * 15n) / 10n,
      cost = gas * fees.maxFeePerGas + 2n * storage
    if (2n * cost > MOST_FEE) return { state: 'fee-too-high' }
    // Twice the cost, because the price can rise until the ETH has arrived.
    if (eth < cost) return { state: 'needs-eth', missing: 2n * cost - eth }
    const hash = await broadcast(
      client,
      await account.signTransaction({
        type: 'eip1559',
        chainId,
        nonce,
        gas,
        to: token,
        data,
        value: 0n,
        maxFeePerGas: fees.maxFeePerGas,
        maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
      }),
    )
    const receipt = await settled(client, hash, waitMs)
    if (!receipt) return { state: 'unknown', hash, arrives: has - had }
    if (receipt.status !== 'success') return { state: 'failed' }
    const left = await tokenBalance(client, token, address, receipt.blockNumber).catch(() => null)
    if (left === null) return { state: 'unknown', hash, arrives: has - had }
    return left < amount ? { state: 'done', hash, arrives: has - had } : { state: 'failed' }
  } catch {
    return { state: 'failed' }
  }
}

/** Sends the missing ETH from the user's wallet. This connects the wallet with the one-time address in public. */
export async function payFee(
  wallet: Provider,
  client: PublicClient,
  owner: Address,
  to: Address,
  missing: bigint,
  waitMs = 60_000,
): Promise<Sent> {
  if (missing <= 0n || missing > MOST_FEE) return { state: 'failed' }
  return sendAndWait(wallet, client, owner, { to, data: '0x', value: missing }, { waitMs })
}

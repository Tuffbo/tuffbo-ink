import { hexToBigInt, numberToHex, parseEther, type Address, type Hex, type PublicClient } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import type { Provider } from '../wallet/provider.ts'
import { broadcast } from './broadcast.ts'

/** Far above normal, so that a dishonest node can not burn the money of the address as a fee. */
const MOST_FEE = { ethereum: parseEther('0.01'), ink: parseEther('0.001') }

type Params = [{ to: Address; data?: Hex; value?: Hex; gas?: Hex }]

/** Lets a one-time address act like a wallet. The key stays in this function and is never sent. */
export function keyWallet(client: PublicClient, key: Hex): Provider {
  const account = privateKeyToAccount(key)
  return {
    async request({ method, params }) {
      if (method === 'eth_requestAccounts') return [account.address]
      if (method === 'eth_chainId') return numberToHex(await client.getChainId())
      if (method !== 'eth_sendTransaction') throw Object.assign(new Error('not supported'), { code: 4200 })
      const [{ to, data, value, gas: limit }] = params as Params
      const call = { to, ...(data && { data }), value: value ? hexToBigInt(value) : 0n }
      const [chainId, nonce, gas, fees] = await Promise.all([
        client.getChainId(),
        client.getTransactionCount({ address: account.address, blockTag: 'pending' }),
        limit
          ? hexToBigInt(limit)
          : client.estimateGas({ account: account.address, ...call }).then((gas) => (gas * 15n) / 10n),
        client.estimateFeesPerGas(),
      ])
      if (gas * fees.maxFeePerGas > (chainId === 1 ? MOST_FEE.ethereum : MOST_FEE.ink))
        throw new Error('the fee is too high')
      const serializedTransaction = await account.signTransaction({
        type: 'eip1559',
        chainId,
        nonce,
        gas,
        ...call,
        maxFeePerGas: fees.maxFeePerGas,
        maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
      })
      return broadcast(client, serializedTransaction)
    },
  }
}

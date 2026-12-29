import { encodeFunctionData, erc20Abi, type Address, type Hex, type PublicClient } from 'viem'

/** The question "how much does `owner` hold?" as call data, for simulations and for many questions at once. */
export const balanceData = (owner: Address): Hex =>
  encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [owner] })

export const tokenBalance = (
  client: PublicClient,
  token: Address,
  owner: Address,
  blockNumber?: bigint,
): Promise<bigint> =>
  client.readContract({
    address: token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [owner],
    ...(blockNumber !== undefined && { blockNumber }),
  })

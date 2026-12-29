import {
  BaseError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  erc20Abi,
  getAddress,
  isAddress,
  type PublicClient,
} from 'viem'
import { findSecret, type Secret } from '../src/secrets.ts'

export type Way = 'bite' | 'smell' | 'unread' | 'nothing' | Secret

/** Decides which tool fits what was pasted. Only a lone address is looked up, everything else stays on the device. */
export async function detect(
  client: Pick<PublicClient, 'getCode' | 'readContract'>,
  pasted: string,
): Promise<Way> {
  const text = pasted.trim()
  if (!isAddress(text, { strict: false })) return findSecret(text) ?? 'nothing'
  const address = getAddress(text)
  try {
    const code = await client.getCode({ address })
    if (!code || code === '0x') return 'smell'
    await Promise.all([
      client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
      client.readContract({ address, abi: erc20Abi, functionName: 'totalSupply' }),
    ])
    return 'bite'
  } catch (error) {
    const refused =
      error instanceof BaseError &&
      error.walk(
        (e) => e instanceof ContractFunctionRevertedError || e instanceof ContractFunctionZeroDataError,
      )
    return refused ? 'smell' : 'unread'
  }
}

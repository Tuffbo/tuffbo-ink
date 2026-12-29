import { encodeFunctionData, isAddressEqual, parseAbi, type Address, type PublicClient } from 'viem'
import { numberIn } from '../wallet/calls.ts'
import { randomAddress, simulate, type SimCall } from './simulate.ts'
import { POOL_MANAGER, type Pool } from './trade.ts'

const V2_FACTORY: Address = '0xfe57A6BA1951F69aE2Ed4abe23e0f095DF500C04',
  V3_FACTORY: Address = '0x640887A9ba3A9C53Ed27D0F7e8246A4F933f3424'
const factoryAbi = parseAbi([
  'function getPair(address, address) view returns (address)',
  'function getPool(address, address, uint24) view returns (address)',
])

/** Asks Uniswap itself, because any contract can have the same functions as one of its pools. */
export async function isOnUniswap(client: PublicClient, pool: Pool): Promise<boolean> {
  if (pool.kind === 'v4') return isAddressEqual(pool.manager, POOL_MANAGER)
  const from = randomAddress()
  const answer: SimCall =
    pool.kind === 'v2'
      ? {
          from,
          to: V2_FACTORY,
          data: encodeFunctionData({
            abi: factoryAbi,
            functionName: 'getPair',
            args: [pool.token, pool.quote],
          }),
        }
      : {
          from,
          to: V3_FACTORY,
          data: encodeFunctionData({
            abi: factoryAbi,
            functionName: 'getPool',
            args: [pool.token, pool.quote, pool.fee],
          }),
        }
  const found = numberIn((await simulate(client, [], [[answer]]))[0]![0])
  return found !== null && found === BigInt(pool.address)
}

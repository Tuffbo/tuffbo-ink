import {
  encodeFunctionData,
  getAddress,
  hexToBigInt,
  isAddressEqual,
  parseAbi,
  zeroAddress,
  type Address,
  type PublicClient,
} from 'viem'
import { gasMoney, randomAddress, simulate, type CallResult, type SimCall } from './simulate.ts'
import { buildBuyCalls, buyThen, type Pool } from './trade.ts'
import type { Finding } from './types.ts'

const abi = parseAbi([
  'function owner() view returns (address)',
  'function balanceOf(address) view returns (uint256)',
  'function transferFrom(address,address,uint256) returns (bool)',
])

async function readOwner(client: PublicClient, token: Address): Promise<Address | null> {
  const blocks = await simulate(
    client,
    [],
    [[{ from: randomAddress(), to: token, data: encodeFunctionData({ abi, functionName: 'owner' }) }]],
  )
  const call = blocks[0]![0]
  if (!call?.ok || call.data.length !== 66) return null
  const owner = getAddress(`0x${call.data.slice(26)}`)
  return isAddressEqual(owner, zeroAddress) ? null : owner
}

const amountOf = (r: CallResult | undefined) => (r?.ok && r.data !== '0x' ? hexToBigInt(r.data) : null)

/** The victim has bought tokens in the simulation and never approved anyone. */
export async function checkTheft(
  client: PublicClient,
  pool: Pool,
  creator: Address | null,
): Promise<Finding> {
  const finding = (status: Finding['status'], evidence: string): Finding => ({
    check: 'theft',
    status,
    evidence,
  })
  const tasted = await buyThen(client, pool, () => [])
  if ('buyError' in tasted) return finding('unknown', `simulated buy failed: ${tasted.buyError}`)
  if (tasted.bought === 0n) return finding('unknown', 'simulated buy returned no tokens')

  const owner = await readOwner(client, pool.token)
  const attackers: [string, Address][] = [
    ...(owner ? [['owner', owner] as [string, Address]] : []),
    ...(creator ? [['creator', creator] as [string, Address]] : []),
    ['any address', randomAddress()],
  ]
  const { stateOverrides, calls } = buildBuyCalls(pool, tasted.bite)
  const victim = tasted.bite.holder
  const loot = tasted.bought / 10n || tasted.bought
  const balance = (who: Address): SimCall => ({
    from: randomAddress(),
    to: pool.token,
    data: encodeFunctionData({ abi, functionName: 'balanceOf', args: [who] }),
  })

  // Some backdoors pay only the thief itself, others pay anyone.
  const attempts = attackers.flatMap(([label, attacker]) =>
    [attacker, randomAddress()].map((receiver) => ({ label, attacker, receiver })),
  )
  const results = await Promise.all(
    attempts.map(async ({ label, attacker, receiver }) => {
      const steal: SimCall = {
        from: attacker,
        to: pool.token,
        data: encodeFunctionData({ abi, functionName: 'transferFrom', args: [victim, receiver, loot] }),
      }
      const watch = [balance(victim), balance(receiver)]
      const [buy, after] = await simulate(
        client,
        [...stateOverrides, { address: attacker, balance: gasMoney() }],
        [calls, [...watch, steal, ...watch]],
      )
      const stealing = after![2]!
      const [had, owned, , has, owns] = after!.map(amountOf)
      if (buy!.some((r) => !r.ok) || had == null || owned == null || has == null || owns == null)
        return { label, attacker, stolen: null }
      // Either balance is proof, because a token can keep showing the victim the old one.
      if (has < had || owns > owned) return { label, attacker, stolen: true }
      // A call that succeeds without an explicit `false` and moves nothing contradicts itself.
      return { label, attacker, stolen: stealing.ok && amountOf(stealing) !== 0n ? null : false }
    }),
  )

  const thief = results.find((r) => r.stolen)
  if (thief) return finding('danger', `${thief.label} (${thief.attacker}) can take tokens without approval`)
  const tried = `could not take tokens without approval: ${attackers.map(([label]) => label).join(', ')}`
  if (results.some((r) => r.stolen === null))
    return finding('unknown', 'theft simulation gave no clear answer')
  // The creator is the most likely thief, so without that test the token is not cleared.
  return creator ? finding('clear', tried) : finding('unknown', `${tried}; creator not tested`)
}

import {
  concatHex,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  erc20Abi,
  isAddressEqual,
  pad,
  parseAbi,
  parseAbiParameters,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem'
import type { Pool } from '../bite/trade.ts'
import { PERMIT2 } from '../wallet/approvals.ts'

/** Uniswap Universal Router 2.1.2 on Ink. Its trades have one more field than those of 2.0. */
export const ROUTER: Address = '0x661E93cca42AfacB172121EF892830cA3b70F08d'
export const WETH: Address = '0x4200000000000000000000000000000000000006'

export type Side = 'buy' | 'sell'
export type StepName = 'approve-token' | 'approve-router' | 'swap'
export type Step = { name: StepName; to: Address; data: Hex; value?: bigint }
/** `amount` is ETH for a purchase and tokens for a sale. `held` is the token balance before a purchase. */
type Plan = {
  pool: Pool
  side: Side
  owner: Address
  amount: bigint
  minimum: bigint
  held: bigint
  deadline: bigint
}

/** The taste uses it too, because a token can read this time and behave well only in a simulation. */
export const tradeDeadline = (): bigint => BigInt(Math.floor(Date.now() / 1000) + 600)

const CMD = {
  v3: '0x00',
  sweep: '0x04',
  v2: '0x08',
  wrap: '0x0b',
  unwrap: '0x0c',
  balanceCheck: '0x0e',
  v4: '0x10',
} as const
const ACTION = { swap: '0x06', settle: '0x0b', settleAll: '0x0c', take: '0x0e', takeAll: '0x0f' } as const
/** The router replaces these with the sender and with itself. */
const SENDER: Address = '0x0000000000000000000000000000000000000001',
  ITSELF: Address = '0x0000000000000000000000000000000000000002'

const routerAbi = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable'])
const permitAbi = parseAbi([
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
])
const V4_SWAP = parseAbiParameters([
  'Swap swap',
  'struct Swap { Key key; bool zeroForOne; uint128 amountIn; uint128 minimum; uint256 minHopPrice; bytes hookData; }',
  'struct Key { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
])

const isEth = (pool: Pool) => isAddressEqual(pool.quote, zeroAddress)
export const tradesAgainstEth = (pool: Pool): boolean => isEth(pool) || isAddressEqual(pool.quote, WETH)

function v4Input({ pool, side, owner, amount, minimum }: Plan & { pool: Pool & { kind: 'v4' } }): Hex {
  const [from, to] = side === 'buy' ? [pool.quote, pool.token] : [pool.token, pool.quote]
  const wrapped = !isEth(pool),
    pair = (address: Address, value: bigint) =>
      encodeAbiParameters(parseAbiParameters('address, uint256'), [address, value])
  const steps: [Hex, Hex][] = [
    // The limit is on the amount that leaves the pool below, because hooks can take a part after the swap.
    [
      ACTION.swap,
      encodeAbiParameters(V4_SWAP, [
        {
          key: pool.key,
          zeroForOne: isAddressEqual(pool.key.currency0, from),
          amountIn: amount,
          minimum: 0n,
          minHopPrice: 0n,
          hookData: pad(owner),
        },
      ]),
    ],
    // Zero means "all that is owed", which is less than the amount if the pool runs out of tokens.
    side === 'buy' && wrapped
      ? [ACTION.settle, encodeAbiParameters(parseAbiParameters('address, uint256, bool'), [from, 0n, false])]
      : [ACTION.settleAll, pair(from, amount)],
    side === 'sell' && wrapped
      ? [ACTION.take, encodeAbiParameters(parseAbiParameters('address, address, uint256'), [to, ITSELF, 0n])]
      : [ACTION.takeAll, pair(to, minimum)],
  ]
  return encodeAbiParameters(parseAbiParameters('bytes, bytes[]'), [
    concatHex(steps.map(([a]) => a)),
    steps.map(([, p]) => p),
  ])
}

function swapStep(plan: Plan): Step {
  const { pool, side, owner, amount, minimum, held, deadline } = plan
  const buying = side === 'buy',
    [from, to] = buying ? [pool.quote, pool.token] : [pool.token, pool.quote]
  const recipient = buying ? SENDER : ITSELF,
    commands: [Hex, Hex][] = []
  if (buying && !isEth(pool))
    commands.push([CMD.wrap, encodeAbiParameters(parseAbiParameters('address, uint256'), [ITSELF, amount])])
  if (pool.kind === 'v2') {
    commands.push([
      CMD.v2,
      encodeAbiParameters(parseAbiParameters('address, uint256, uint256, address[], bool, uint256[]'), [
        recipient,
        amount,
        minimum,
        [from, to],
        !buying,
        [],
      ]),
    ])
  } else if (pool.kind === 'v3') {
    const path = encodePacked(['address', 'uint24', 'address'], [from, pool.fee, to])
    commands.push([
      CMD.v3,
      encodeAbiParameters(parseAbiParameters('address, uint256, uint256, bytes, bool, uint256[]'), [
        recipient,
        amount,
        minimum,
        path,
        !buying,
        [],
      ]),
    ])
  } else {
    commands.push([CMD.v4, v4Input({ ...plan, pool })])
  }
  if (!buying && !isEth(pool))
    commands.push([
      CMD.unwrap,
      encodeAbiParameters(parseAbiParameters('address, uint256'), [SENDER, minimum]),
    ])
  // A pool that runs out of tokens uses only a part of the money. Anyone could take what stays in the router.
  if (buying) {
    commands.push(
      isEth(pool)
        ? [
            CMD.sweep,
            encodeAbiParameters(parseAbiParameters('address, address, uint256'), [zeroAddress, SENDER, 0n]),
          ]
        : [CMD.unwrap, encodeAbiParameters(parseAbiParameters('address, uint256'), [SENDER, 0n])],
    )
  }
  // The pool only knows what it sent. A token with a tax delivers less, so the router looks at the wallet itself.
  if (buying)
    commands.push([
      CMD.balanceCheck,
      encodeAbiParameters(parseAbiParameters('address, address, uint256'), [
        owner,
        pool.token,
        held + minimum,
      ]),
    ])
  return {
    name: 'swap',
    to: ROUTER,
    ...(buying && { value: amount }),
    data: encodeFunctionData({
      abi: routerAbi,
      functionName: 'execute',
      args: [concatHex(commands.map(([c]) => c)), commands.map(([, i]) => i), deadline],
    }),
  }
}

/** The transactions of one trade. Approvals cover exactly this amount and end with the deadline. */
export function planTrade(plan: Plan): Step[] {
  const { pool, side, amount, deadline } = plan
  const swap = swapStep(plan)
  return side === 'buy'
    ? [swap]
    : [
        {
          name: 'approve-token',
          to: pool.token,
          data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [PERMIT2, amount] }),
        },
        {
          name: 'approve-router',
          to: PERMIT2,
          data: encodeFunctionData({
            abi: permitAbi,
            functionName: 'approve',
            args: [pool.token, ROUTER, amount, Number(deadline)],
          }),
        },
        swap,
      ]
}

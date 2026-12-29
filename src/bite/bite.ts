import {
  decodeAbiParameters,
  encodeFunctionData,
  hexToBytes,
  isAddress,
  isAddressEqual,
  parseAbi,
  type Address,
  type PublicClient,
} from 'viem'
import { findCreator } from './creator.ts'
import { checkImpostor } from './impostor.ts'
import { checkDrain } from './drain.ts'
import { isOnUniswap } from './exchange.ts'
import { readExit } from './exit.ts'
import { checkRoute } from './route.ts'
import { findPool, logsClient } from './pools.ts'
import { randomAddress, simulate, type CallResult } from './simulate.ts'
import { checkTheft } from './theft.ts'
import { recentHolders } from './holders.ts'
import { CALAMARI_MANAGER, checkSell, holdersCanSell, type Pool } from './trade.ts'
import { findTwin } from './twins.ts'
import { aggregate, type BiteReport, type CheckId, type Finding } from './types.ts'

const abi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
])

export function textIn(result: CallResult | undefined): string | null {
  if (!result?.ok) return null
  try {
    // Some old tokens store their name as 32 bytes, filled up with zeros.
    if (result.data.length === 66) {
      return (
        new TextDecoder('utf-8', { fatal: true }).decode(hexToBytes(result.data)).replace(/\0+$/, '') || null
      )
    }
    return decodeAbiParameters([{ type: 'string' }], result.data)[0]
  } catch {
    return null
  }
}

/** Null means that the address answers, but not like a token. */
async function readToken(
  client: PublicClient,
  token: Address,
): Promise<{ name: string; symbol: string } | null> {
  const names = ['symbol', 'decimals', 'totalSupply', 'name'] as const
  const from = randomAddress()
  const blocks = await simulate(
    client,
    [],
    [names.map((functionName) => ({ from, to: token, data: encodeFunctionData({ abi, functionName }) }))],
  )
  const [symbol, decimals, supply, name] = blocks[0]!
  const isWord = (r: CallResult | undefined) => r?.ok && r.data.length === 66
  const readable = textIn(symbol)
  return readable !== null && isWord(decimals) && isWord(supply)
    ? { symbol: readable, name: textIn(name) ?? '' }
    : null
}

const unknown = (check: CheckId, evidence: string): Finding => ({ check, status: 'unknown', evidence })
const NETWORK = 'network request failed'

/** Without this, a reader who sees many sales elsewhere would think that the warning is wrong. */
async function explainSell<F extends Finding>(client: PublicClient, pool: Pool, finding: F): Promise<F> {
  if (finding.status !== 'danger') return finding
  const favoured = await recentHolders(client, pool)
    .then((holders) => holdersCanSell(client, pool, holders))
    .catch(() => false)
  if (!favoured) return finding
  return {
    ...finding,
    evidence: `${finding.evidence}; wallets that already hold it can sell at a normal price, so sales by others do not show that you can sell`,
  }
}

/** Tries a direct sale, and on Uniswap also the way that people really use. */
async function checkSale(client: PublicClient, pool: Pool, onUniswap: Promise<boolean>): Promise<Finding> {
  const { waitSeconds, ...sell } = await checkSell(client, pool)
  if (sell.status !== 'clear') return explainSell(client, pool, sell)
  if (pool.usd === undefined)
    return unknown(
      'sell',
      'it pays with a token that we do not know, or without a known price, so a sale may bring nothing of value',
    )
  const route = (await onUniswap) ? await checkRoute(client, pool, waitSeconds) : null
  return route ? { check: 'sell', ...route } : sell
}

type Deps = {
  fetchFn?: typeof fetch
  checkDrain?: typeof checkDrain
  /** Reads old events, because the main node allows only short searches. */
  logs?: PublicClient
  /** Called once for each finished check, before the report is ready. */
  onFinding?(finding: Finding): void
}

/** Runs every check. Never throws: a check that can not finish is reported as unknown. */
export async function bite(
  client: PublicClient,
  token: string,
  deps: Deps = {},
): Promise<BiteReport & { pool?: Pool }> {
  const report = (
    findings: Finding[],
    more: Pick<BiteReport, 'notChecked' | 'twin' | 'exit'> & { pool?: Pool } = {},
  ) => ({ token: token as Address, verdict: aggregate(findings), findings, ...more })
  if (!isAddress(token)) return report([unknown('sell', 'not an address')])

  let info: { name: string; symbol: string } | null
  try {
    info = await readToken(client, token)
  } catch {
    return report([unknown('sell', NETWORK)])
  }
  if (!info) return report([unknown('sell', 'not a token contract')])

  // Needs no pool, so an imitation is found before anyone can trade it.
  const impostor = checkImpostor(info.name, info.symbol, token)
  deps.onFinding?.(impostor)
  const [found, creator, larger] = await Promise.all([
    findPool(client, token, deps.fetchFn, deps.logs).catch(() => ({ reason: NETWORK })),
    findCreator(client, token),
    findTwin(token, info.symbol, deps.fetchFn),
  ])
  const twin = larger && { twin: larger }
  if ('reason' in found)
    return report([impostor, unknown('sell', found.reason), unknown('theft', found.reason)], { ...twin })

  const arrived = (finding: Finding): Finding => {
    deps.onFinding?.(finding)
    return finding
  }
  const uniswap = isOnUniswap(client, found.pool)
  const others = Promise.all(
    found.others.map((pool) =>
      checkSale(client, pool, isOnUniswap(client, pool)).catch(() => unknown('sell', NETWORK)),
    ),
  )
  const [sell, theft, drain] = await Promise.all([
    checkSale(client, found.pool, uniswap)
      .catch(() => unknown('sell', NETWORK))
      .then(async (result) => {
        const trap = (await others).find((o) => o.status === 'danger')
        if (trap && result.status !== 'danger')
          return arrived({ ...trap, evidence: `another pool of this token: ${trap.evidence}` })
        return arrived(
          found.skipped && result.status === 'clear'
            ? unknown('sell', `the largest pool could not be tested: ${found.skipped}`)
            : result,
        )
      }),
    checkTheft(client, found.pool, creator)
      .catch(() => unknown('theft', NETWORK))
      .then(arrived),
    (deps.checkDrain ?? checkDrain)(client, deps.logs ?? logsClient(), found.pool)
      .catch(() => unknown('drain', NETWORK))
      .then((result) => ('gap' in result ? result : arrived(result))),
  ])
  const known = await uniswap.catch(() => null)
  const untested = found.untested + (await others).filter((o) => o.status === 'unknown').length
  // A gap is named on the screen, but it does not make the other checks worthless.
  const notChecked = [
    ...(untested > 0 ? [`${untested} other pool${untested === 1 ? '' : 's'} of this token`] : []),
    ...('gap' in drain ? [drain.gap] : []),
    ...(found.pool.kind === 'v4' && isAddressEqual(found.pool.manager, CALAMARI_MANAGER)
      ? ['the code of Calamari, the exchange where this token trades']
      : known === false
        ? ['the code of the exchange where this token trades, which is not Uniswap']
        : known === null
          ? ['whether this token trades on Uniswap']
          : []),
  ]
  return report([impostor, sell, theft, ...('gap' in drain ? [] : [drain])], {
    pool: found.pool,
    exit: readExit(found.pool),
    ...twin,
    ...(notChecked.length > 0 && { notChecked }),
  })
}

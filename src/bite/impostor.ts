import { isAddressEqual, type Address } from 'viem'
import { mixesScripts, toLatin } from '../lookalikes.ts'
import { OUR_TOKEN } from '../ourToken.ts'
import type { Finding } from './types.ts'

/** Words that turn "INK" into a claim to be the chain's own token. "INK ROUTER" is a project's name. */
const CLAIMS = [
  'official',
  'the',
  'token',
  'coin',
  'chain',
  'onchain',
  'network',
  'airdrop',
  'drop',
  'claim',
  'reward',
  'rewards',
  'foundation',
  'wrapped',
  'staked',
  'kraken',
  'mainnet',
  'protocol',
  'governance',
  'dao',
  'l2',
  'layer2',
  'v2',
  'by',
  'of',
  'on',
]

/** The Latin l, the digit 1 and | also look like I. */
export const skeleton = (text: string) =>
  toLatin(text.normalize('NFKD'))
    .replace(/[l1|]/g, 'I')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toUpperCase()

const claims = new Set(CLAIMS.flatMap((word) => [skeleton(word), skeleton(word.toUpperCase())]))
const joined = new Set([...claims].map((word) => `INK${word}`))

/** "INK2" and "INK2021" are INK too. */
const isInk = (text: string) =>
  skeleton(text) === 'INK' || skeleton(text.replace(/\d+\P{L}*$/u, '')) === 'INK'

function claimsInk(raw: string): boolean {
  const text = raw.normalize('NFKC').replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
  const words = text.split(/[^\p{L}\p{N}\p{M}|]+/u).filter(Boolean)
  if (
    words.some(isInk) &&
    (words.every((word) => isInk(word) || claims.has(skeleton(word))) || words.some(mixesScripts))
  )
    return true
  return isInk(text) || joined.has(skeleton(text))
}

/** "IN" with a letter that we do not know in place of the K, and the like. */
function nearlyInk(raw: string): boolean {
  const letters = [...skeleton(raw)]
  const strange = letters.filter((c) => /\P{ASCII}/u.test(c)).length
  return (
    letters.length === 3 &&
    strange > 0 &&
    strange < 3 &&
    letters.every((c, i) => c === 'INK'[i] || /\P{ASCII}/u.test(c))
  )
}

const MAX_NAME = 128

export function checkImpostor(name: string, symbol: string, token?: Address): Finding {
  if (token && isAddressEqual(token, OUR_TOKEN))
    return { check: 'impostor', status: 'clear', evidence: 'this is our own token, $TUFF' }
  if ([name, symbol].some((field) => skeleton(field.slice(0, MAX_NAME)).includes('TUFFBO')))
    return {
      check: 'impostor',
      status: 'danger',
      evidence: `it uses our name, but our token has another address: ${OUR_TOKEN}`,
    }
  const fields = [name.trim(), symbol.trim()]
  const fake = fields.some((field) => claimsInk(field.slice(0, MAX_NAME)))
  if (!fake && fields.some((field) => field.length > MAX_NAME))
    return { check: 'impostor', status: 'unknown', evidence: 'the name is too long to check' }
  if (!fake && fields.some(nearlyInk))
    return {
      check: 'impostor',
      status: 'unknown',
      evidence: 'the name is close to INK and has a letter that we do not know',
    }
  return fake
    ? { check: 'impostor', status: 'danger', evidence: 'No official INK token exists as of 2026-12-28' }
    : { check: 'impostor', status: 'clear', evidence: 'not one of the INK names we check' }
}

import type { Address, Hex } from 'viem'
import type { BiteReport } from '../bite/types.ts'

/** A token that took coins out of a wallet without permission, proven on a wallet that never gave any. */
export type Case = {
  token: Address
  /** Written by the maker of the token, so it can say anything. */ name: string
  thief: Address
  /** The first theft that we proved. */ tx: Hex
  firstAt: number
  lastAt: number
  /** How many wallets were robbed. */ victims: number
  thefts: number
  /** Victims who got their first coins after the first theft. Known only for cases that we read back later. */ late?: number
}
export type SirenView = {
  at: number
  /** From when on we have read every block. */ since: number
  /** Coin movements that we read in the last 24 hours, or since then. */ read: number
  /** The newest first. */ cases: Case[]
}

const wallets = (n: number) => `${n} ${n === 1 ? 'wallet' : 'wallets'}`

/** After a proven theft no test counts any more, whatever it says. */
export function withCase<T extends BiteReport>(report: T, robbed: Case | undefined): T {
  if (!robbed) return report
  const theft = {
    check: 'theft',
    status: 'danger',
    evidence: `${robbed.thief} already took it out of ${wallets(robbed.victims)} without permission`,
  } as const
  return {
    ...report,
    verdict: 'danger',
    findings: [...report.findings.filter(({ check }) => check !== 'theft'), theft],
  }
}

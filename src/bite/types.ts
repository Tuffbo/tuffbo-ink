import type { Address } from 'viem'
import type { Exit } from './exit.ts'
import type { Twin } from './twins.ts'

export type CheckId = 'sell' | 'theft' | 'impostor' | 'drain'
export type Finding = { check: CheckId; status: 'danger' | 'clear' | 'unknown'; evidence: string }
export type Verdict = 'danger' | 'no-danger-found' | 'cannot-check'
export type BiteReport = {
  token: Address
  verdict: Verdict
  findings: Finding[]
  notChecked?: string[]
  twin?: Twin | 'unknown'
  exit?: Exit
}

const REQUIRED: readonly CheckId[] = ['sell', 'theft', 'impostor']

/** Clean needs every check to be present and clear, so a partial check can not reassure the user. */
export function aggregate(findings: Finding[]): Verdict {
  if (findings.some((f) => f.status === 'danger')) return 'danger'
  const complete = REQUIRED.every((id) => findings.some((f) => f.check === id))
  return complete && findings.every((f) => f.status === 'clear') ? 'no-danger-found' : 'cannot-check'
}

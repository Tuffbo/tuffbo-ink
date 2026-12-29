import type { Counts } from '../src/shortlist/list.ts'
import { SHORTLIST } from './copy.ts'

/** How few new tokens are left after each question. The bars are true to scale. */
export function Funnel({ counts }: { counts: Counts }) {
  const most = Math.max(counts.launched, 1)
  return (
    <ol className="funnel">
      {(['launched', 'shown', 'funded', 'passed'] as const).map((step) => (
        <li key={step} className={step}>
          <b>{counts[step].toLocaleString('en-US')}</b> <span>{SHORTLIST.steps[step]}</span>
          <i style={{ width: `${(100 * counts[step]) / most}%` }} aria-hidden="true" />
        </li>
      ))}
    </ol>
  )
}

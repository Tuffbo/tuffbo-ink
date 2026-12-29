import { OUR_TOKEN } from '../src/ourToken.ts'
import { useCopy } from './arms/useCopy.ts'
import { toolPath } from './route.ts'

const LINKS = [
  { name: 'See the chart', href: `https://dexscreener.com/ink/${OUR_TOKEN}` },
  { name: 'Look it up on the explorer', href: `https://explorer.inkonchain.com/token/${OUR_TOKEN}` },
]

/** The address of $TUFF, for the home page and the docs. */
export function TokenAddress() {
  const { copied, copy } = useCopy()
  return (
    <div className="ca">
      <p>
        <code>{OUR_TOKEN}</code>
        <button type="button" className="second" onClick={() => void copy(OUR_TOKEN)}>
          {copied === 'yes' ? 'Address copied' : 'Copy the address'}
        </button>
      </p>
      {copied === 'no' && <p role="status">Your browser didn’t let us copy it. Select it by hand.</p>}
      <p className="actions">
        <a className="main" href={toolPath('bite', OUR_TOKEN)}>
          Test it, then buy
        </a>
        {LINKS.map(({ name, href }) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer">
            {name}
          </a>
        ))}
      </p>
    </div>
  )
}

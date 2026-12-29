import { useState } from 'react'
import { readNote, readRequest } from '../src/pay/link.ts'
import { Untrusted } from './arms/Untrusted.tsx'
import { FOOTER, PAY_PAGE, PRODUCT_NAME } from './copy.ts'
import { money } from './money.ts'
import { Mascot } from './mascot/Mascot.tsx'
import type { Mood } from './mascot/Mascot.tsx'
import { PayStep } from './PayStep.tsx'
import { Connect, useWallet } from './useWallet.tsx'

/** What the person sees who got a payment link. */
export function PayPage({
  search = location.search,
  hash = location.hash,
}: {
  search?: string
  hash?: string
}) {
  const [request] = useState(() => readRequest(new URLSearchParams(search))),
    [note] = useState(() => readNote(hash)),
    [mood, setMood] = useState<Mood>('calm'),
    { wallet, ...rest } = useWallet()
  return (
    <div className="page open">
      <header className="top">
        <a href="/" className="brand">
          {PRODUCT_NAME}
        </a>
      </header>
      <main>
        <div className="work">
          <Mascot mood={request ? mood : 'alarmed'} />
          <section className="sheet pay" aria-label={PAY_PAGE.label}>
            {!request ? (
              <>
                <h1>{PAY_PAGE.broken.title}</h1>
                <p>{PAY_PAGE.broken.text}</p>
              </>
            ) : (
              <>
                <h1>
                  <span className="ask-line">{PAY_PAGE.asks}</span> {money(request.amount)}{' '}
                  {request.dollar.symbol}
                </h1>
                {note && (
                  <figure className="said">
                    <blockquote>
                      <Untrusted text={note} max={140} />
                    </blockquote>
                    <figcaption>{PAY_PAGE.note}</figcaption>
                  </figure>
                )}
                <dl className="facts">
                  <div>
                    <dt>{PAY_PAGE.to}</dt>
                    <dd>
                      <code>{request.to}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>{PAY_PAGE.network}</dt>
                    <dd>Ink</dd>
                  </div>
                </dl>
                <p>{PAY_PAGE.verify}</p>
                {wallet ? (
                  <PayStep key={wallet.address} wallet={wallet} request={request} onMood={setMood} />
                ) : (
                  <Connect {...rest} button={PAY_PAGE.button} />
                )}
                <p className="note">{request.id ? PAY_PAGE.once : PAY_PAGE.many}</p>
              </>
            )}
          </section>
        </div>
      </main>
      <footer>{FOOTER}</footer>
    </div>
  )
}

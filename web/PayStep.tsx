import { useEffect, useRef, useState } from 'react'
import { checkPayment, type PaymentCheck } from '../src/account/send.ts'
import type { PayRequest } from '../src/pay/link.ts'
import { payRequest, type PayResult } from '../src/pay/pay.ts'
import { loadContacts } from '../src/wallet/contacts.ts'
import { Untrusted } from './arms/Untrusted.tsx'
import { ink } from './client.ts'
import { PAY_STEP } from './copy.ts'
import { money } from './money.ts'
import type { Mood } from './mascot/Mascot.tsx'
import type { Wallet } from './useWallet.tsx'

/** Checks one payment and lets its owner sign it. Every danger closes the button. */
export function PayStep({
  wallet,
  request,
  onMood,
  onPaid,
}: {
  wallet: Wallet
  request: PayRequest
  onMood(mood: Mood): void
  onPaid?(): void
}) {
  const [check, setCheck] = useState<PaymentCheck>(),
    [end, setEnd] = useState<PayResult>(),
    [busy, setBusy] = useState(false),
    [round, setRound] = useState(0),
    [contacts] = useState(() => loadContacts())
  const { to, amount, dollar } = request,
    payment = { owner: wallet.address, to, token: dollar.address, amount },
    sum = `${money(amount)} ${dollar.symbol}`
  useEffect(() => {
    let current = true
    setCheck(undefined)
    onMood('tasting')
    void checkPayment(ink, payment, contacts, { feeIsPaid: true }).then((found) => {
      if (current) {
        setCheck(found)
        onMood(found.state === 'danger' ? 'alarmed' : found.state === 'clear' ? 'calm' : 'unsure')
      }
    })
    return () => {
      current = false
    }
  }, [round])
  const atWork = useRef(false)
  const take = async (work: () => Promise<PayResult>) => {
    // A button can be pressed twice before the screen changes.
    if (atWork.current) return
    atWork.current = true
    setBusy(true)
    const result = await work().finally(() => {
      atWork.current = false
      setBusy(false)
    })
    setEnd(result)
    const paid = result.state === 'paid' || result.state === 'already'
    onMood(paid ? 'pleased' : 'unsure')
    if (paid) onPaid?.()
  }

  if (end) {
    const hash = 'hash' in end ? end.hash : undefined,
      self = end.state === 'not-paid' && 'self' in end ? end.self : undefined
    const text = end.state === 'not-paid' ? PAY_STEP.notPaid[end.why] : PAY_STEP.end[end.state],
      paid = end.state === 'paid' || end.state === 'already'
    return (
      <>
        <p role="status" className={`verdict ${paid ? 'plain' : 'unsure'}`}>
          {end.state === 'paid' ? `You paid ${sum}` : text.title}
        </p>
        <p>{text.text}</p>
        {hash && (
          <p>
            <a href={`https://explorer.inkonchain.com/tx/${hash}`} target="_blank" rel="noreferrer">
              {PAY_STEP.receipt}
            </a>
          </p>
        )}
        <p className="actions">
          {end.state === 'unknown' && (
            <button
              type="button"
              className="main"
              aria-busy={busy}
              disabled={busy}
              onClick={() => void take(end.again)}
            >
              {PAY_STEP.lookAgain}
            </button>
          )}
          {self && (
            <button
              type="button"
              className="main"
              aria-busy={busy}
              disabled={busy}
              onClick={() => void take(self)}
            >
              {busy ? PAY_STEP.signing : PAY_STEP.ownFee}
            </button>
          )}
          {!paid && end.state !== 'unknown' && !self && (
            <button
              type="button"
              className="main"
              onClick={() => {
                setEnd(undefined)
                setRound((n) => n + 1)
              }}
            >
              {PAY_STEP.tryAgain}
            </button>
          )}
        </p>
      </>
    )
  }
  const title = !check
    ? PAY_STEP.checking
    : check.state === 'danger'
      ? PAY_STEP.danger[check.why].title
      : check.state === 'clear'
        ? PAY_STEP.clear
        : check.state === 'short'
          ? `You need ${money(check.missing)} ${dollar.symbol} more`
          : PAY_STEP.unchecked.title
  return (
    <>
      <p
        role="status"
        className={`verdict ${check?.state === 'danger' ? 'danger' : check && check.state !== 'clear' ? 'unsure' : 'plain'}`}
      >
        {title}
      </p>
      {check?.state === 'danger' && (
        <p>
          {PAY_STEP.danger[check.why].text}
          {check.why === 'lookalike' && (
            <>
              {' '}
              You saved <Untrusted text={check.contact.name} max={40} /> with another address.
            </>
          )}
        </p>
      )}
      {check?.state === 'short' && <p>{PAY_STEP.short}</p>}
      {check?.state === 'unchecked' && <p>{PAY_STEP.unchecked.text}</p>}
      {check?.state === 'clear' && (
        <>
          <p>
            {check.known ? (
              <>
                You saved this address as <Untrusted text={check.known} max={40} />.
              </>
            ) : (
              PAY_STEP.stranger
            )}
          </p>
          {check.receiver.kind === 'contract' && <p>{PAY_STEP.contract}</p>}
          <p className="actions">
            <button
              type="button"
              className="main"
              aria-busy={busy}
              disabled={busy}
              onClick={() => void take(() => payRequest(wallet.provider, ink, wallet.address, request))}
            >
              {busy ? PAY_STEP.signing : `Pay ${sum}`}
            </button>
          </p>
          <p className="note">{PAY_STEP.fee}</p>
        </>
      )}
      {check && check.state !== 'clear' && check.state !== 'danger' && (
        <p className="actions">
          <button type="button" onClick={() => setRound((n) => n + 1)}>
            {PAY_STEP.checkAgain}
          </button>
        </p>
      )}
    </>
  )
}

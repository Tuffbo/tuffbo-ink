import { useEffect, useState } from 'react'
import { formatUnits, getAddress, isAddress, isAddressEqual, type Address } from 'viem'
import { readKind } from '../../src/wallet/address.ts'
import { readApprovals, type Approval, type Spender } from '../../src/wallet/approvals.ts'
import { revoke } from '../../src/wallet/revoke.ts'
import { ink, SPENDERS, TOKEN_ADDRESSES, tokenAt } from '../client.ts'
import { HOME, LETGO } from '../copy.ts'
import { findWallets, type WalletApp } from '../wallets.ts'
import { Ask, useLatest, Verdict, type ArmProps } from './parts.tsx'
import { Untrusted } from './Untrusted.tsx'

type Result =
  | ({ owner: Address; delegated: boolean; kindRead: boolean } & Awaited<ReturnType<typeof readApprovals>>)
  | { bad: string }
type Told = Awaited<ReturnType<typeof revoke>> | 'no-wallet' | 'waiting' | { choose: WalletApp[] }

/** Has the owner in it, so that a late answer for one wallet never shows up at another. */
const keyOf = (owner: Address, { token, spender, via }: Approval) => `${owner}:${via}:${token}:${spender}`
const symbolOf = (token: Address) => tokenAt(token)?.symbol ?? token
const amountOf = ({ token, amount, unlimited }: Approval) => {
  const known = tokenAt(token)
  if (unlimited) return 'any amount of'
  return known ? `up to ${formatUnits(amount, known.decimals)}` : 'a limited amount of'
}
/** A warning of Night Watch links to a wallet, or to one permission: /let-go/wallet/token/contract. */
const readLink = (rest: string[]) => {
  if (![1, 3].includes(rest.length) || !rest.every((part) => isAddress(part, { strict: false })))
    return undefined
  const [owner, token, spender] = rest.map((part) => getAddress(part)) as [Address, Address?, Address?]
  return { owner, right: token && spender && { token, spender } }
}

export function LetGo({ rest, onMood }: ArmProps) {
  const [linked] = useState(() => readLink(rest)),
    right = linked?.right,
    tokens = right ? [...new Set([...TOKEN_ADDRESSES, right.token])] : TOKEN_ADDRESSES,
    isListed = !right || SPENDERS.some((s) => isAddressEqual(s.address, right.spender)),
    spenders: Spender[] = isListed
      ? SPENDERS
      : [...SPENDERS, { address: right.spender, name: right.spender, status: 'active' }]
  const { busy, result, run } = useLatest<Result>(),
    [told, setTold] = useState<Record<string, Told>>({})
  const look = (text: string) =>
    run(async (isLatest) => {
      setTold({})
      if (!isAddress(text, { strict: false })) {
        onMood('unsure')
        return { bad: HOME.notAnAddress }
      }
      onMood('tasting')
      const owner = getAddress(text)
      try {
        const [found, kind] = await Promise.all([
          readApprovals(ink, owner, tokens, spenders),
          readKind(ink, owner).catch(() => null),
        ])
        const delegated = kind?.kind === 'delegated'
        if (isLatest())
          onMood(
            delegated || found.approvals.some((a) => a.status !== 'active')
              ? 'alarmed'
              : found.unread > 0
                ? 'unsure'
                : 'calm',
          )
        return { owner, delegated, kindRead: kind !== null, ...found }
      } catch {
        if (isLatest()) onMood('unsure')
        return { bad: 'Can’t be checked, because Ink did not answer. Try again in a minute.' }
      }
    })
  useEffect(() => {
    if (linked) void look(linked.owner)
    // Only once, when the page opens from the link.
  }, [])
  const done = result && !('bad' in result) ? result : undefined
  const left = done?.approvals.filter((a) => told[keyOf(done.owner, a)] !== 'revoked') ?? []
  const letGo = async (approval: Approval, app?: WalletApp) => {
    const { owner } = done!,
      say = (what: Told) => setTold((all) => ({ ...all, [keyOf(owner, approval)]: what }))
    say('waiting')
    const apps = app ? [app] : await findWallets()
    if (apps.length === 0) return say('no-wallet')
    if (apps.length > 1) return say({ choose: apps })
    say(await revoke(apps[0]!.provider, ink, owner, approval))
  }
  return (
    <>
      <p>{LETGO.intro}</p>
      <Ask label="Your wallet address" button="Look" initial={linked?.owner} busy={busy} onAsk={look} />
      <Verdict
        {...(done && {
          tone: left.some((a) => a.status !== 'active') ? 'danger' : done.unread > 0 ? 'unsure' : 'plain',
        })}
      >
        {busy
          ? 'Looking for permissions'
          : result && 'bad' in result
            ? result.bad
            : done && (
                <>
                  {left.length === 0
                    ? LETGO.none
                    : left.length === 1
                      ? 'You gave 1 permission'
                      : `You gave ${left.length} permissions`}
                  {done.unread > 0 && `. ${done.unread} permissions could not be read`}
                </>
              )}
      </Verdict>
      {done && (
        <>
          {done.delegated && <p>{LETGO.delegated}</p>}
          {!done.kindRead && <p>We could not check whether another program can act for this wallet.</p>}
          <ul className="findings">
            {done.approvals
              .toSorted((a, b) => Number(a.status === 'active') - Number(b.status === 'active'))
              .map((approval) => {
                const key = keyOf(done.owner, approval),
                  state = told[key],
                  name = `${approval.name}, ${symbolOf(approval.token)}`
                return (
                  <li key={key} className={approval.status === 'active' ? 'plain' : 'danger'}>
                    <span>
                      <Untrusted text={approval.name} /> can move {amountOf(approval)}{' '}
                      <Untrusted text={symbolOf(approval.token)} />
                      {approval.via === 'permit2' && ' through Permit2'}. {LETGO.status[approval.status]}
                    </span>
                    {state !== 'revoked' && (
                      <button
                        type="button"
                        aria-label={`Let go of ${name}`}
                        aria-busy={state === 'waiting'}
                        disabled={state === 'waiting'}
                        onClick={() => void letGo(approval)}
                      >
                        Let go
                      </button>
                    )}
                    {typeof state === 'object' ? (
                      <span className="choose">
                        Which wallet app?{' '}
                        {state.choose.map((app, i) => (
                          <button key={i} type="button" onClick={() => void letGo(approval, app)}>
                            <Untrusted text={app.name} max={30} />
                          </button>
                        ))}
                      </span>
                    ) : (
                      state && (
                        <small role="alert">
                          {state === 'waiting'
                            ? 'Look at your wallet app. Then we wait for Ink.'
                            : state === 'no-wallet'
                              ? LETGO.noWallet
                              : LETGO.result[state]}
                        </small>
                      )
                    )}
                  </li>
                )
              })}
          </ul>
          {done.approvals.length > 0 && <p className="note">{LETGO.cost}</p>}
          {done.builtIn.length > 0 && (
            <p>
              {LETGO.builtIn} {[...new Set(done.builtIn.map((a) => symbolOf(a.token)))].join(', ')}.
            </p>
          )}
          <p>{LETGO.incomplete}</p>
        </>
      )}
    </>
  )
}

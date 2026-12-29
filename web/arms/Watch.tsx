import { useEffect, useState } from 'react'
import { stringToHex } from 'viem'
import type { GuardState } from '../../src/guard/guard.ts'
import { guardMessage } from '../../src/guard/message.ts'
import { API_CHECKS_A_DAY, MORE_WALLETS, OUR_TOKEN } from '../../src/ourToken.ts'
import { codeOf } from '../../src/wallet/provider.ts'
import { WATCH } from '../copy.ts'
import { goTo } from '../navigate.ts'
import { toolPath } from '../route.ts'
import { Connect, useWallet, type Wallet } from '../useWallet.tsx'
import {
  ask,
  forgetKey,
  savedKey,
  saveKey,
  tryNotice,
  turnOffNotices,
  turnOnNotices,
  type Notices,
  type Refused,
} from '../watch.ts'
import { Ask, Verdict, type ArmProps } from './parts.tsx'
import { Untrusted } from './Untrusted.tsx'
import { useCopy } from './useCopy.ts'

type Mood = ArmProps['onMood']
type Said = keyof typeof WATCH.problem
type Change = (request: Parameters<typeof ask>[0]) => Promise<boolean>

const REFRESH_MS = 60_000,
  FIRST_LOOK_MS = 10_000
const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`
const timeOf = (at: number) => new Date(at).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })

export function Watch({ onMood }: ArmProps) {
  const [key, setKey] = useState(savedKey),
    [notice, setNotice] = useState<string>()
  const enter = (newKey: string) => {
    saveKey(newKey)
    setNotice(undefined)
    setKey(newKey)
    onMood('pleased')
  }
  const leave = (why?: string) => {
    forgetKey()
    setNotice(why)
    setKey(null)
    onMood('calm')
  }
  return (
    <>
      <p>{WATCH.intro}</p>
      {key ? (
        <OnDuty key={key} secret={key} onLeave={leave} onMood={onMood} />
      ) : (
        <>
          <Verdict>{notice}</Verdict>
          <SignIn onEnter={enter} />
        </>
      )}
    </>
  )
}

function SignIn({ onEnter }: { onEnter(key: string): void }) {
  const { wallet, ...connection } = useWallet(),
    [said, setSaid] = useState<Said>(),
    [busy, setBusy] = useState(false)
  const start = async ({ address, provider }: Wallet) => {
    setBusy(true)
    setSaid(undefined)
    const issued = Date.now()
    try {
      const signature = await provider.request({
        method: 'personal_sign',
        params: [stringToHex(guardMessage(address, issued)), address],
      })
      const answer = await ask<{ key: string }>({ do: 'connect', address, issued, signature })
      if ('key' in answer) return onEnter(answer.key)
      setSaid(answer.problem)
    } catch (error) {
      setSaid(codeOf(error) === 4001 ? 'refused' : 'not-signed')
    } finally {
      setBusy(false)
    }
  }
  const join = async (code: string) => {
    const answer = await ask<{ key: string }>({ do: 'join', code })
    if ('key' in answer) onEnter(answer.key)
    else setSaid(answer.problem)
  }
  return (
    <>
      {wallet ? (
        <p className="actions">
          <button type="button" className="main" aria-busy={busy} onClick={() => void start(wallet)}>
            {WATCH.start}
          </button>
          <span className="note">{short(wallet.address)}</span>
        </p>
      ) : (
        <Connect {...connection} />
      )}
      {said && <p role="alert">{WATCH.problem[said]}</p>}
      {said === 'too-few' && (
        <p className="actions">
          <button type="button" onClick={() => goTo(toolPath('bite', OUR_TOKEN))}>
            {WATCH.getTuff}
          </button>
        </p>
      )}
      <h3>{WATCH.get.title}</h3>
      <dl className="facts">
        {WATCH.get.rows.map(([name, text]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      <h3>{WATCH.join.title}</h3>
      <Ask
        label={WATCH.join.label}
        button={WATCH.join.button}
        note={WATCH.join.note}
        onAsk={(code) => void join(code)}
      />
    </>
  )
}

function OnDuty({ secret, onLeave, onMood }: { secret: string; onLeave(why?: string): void; onMood: Mood }) {
  const [state, setState] = useState<GuardState>(),
    [said, setSaid] = useState<Said>(),
    [round, setRound] = useState(0)
  const take = (answer: GuardState | Refused): boolean => {
    if (!('problem' in answer)) {
      setState(answer)
      setSaid(undefined)
      onMood(moodOf(answer))
      return true
    }
    if (answer.problem === 'signed-out') onLeave(WATCH.problem['signed-out'])
    else setSaid(answer.problem)
    return false
  }
  const change: Change = async (request) => take(await ask({ ...request, key: secret }))
  const isNew = state?.wallets.some((wallet) => !wallet.looked)
  useEffect(() => {
    let current = true
    void ask({ do: 'state', key: secret }).then((answer) => current && take(answer))
    const next = setTimeout(() => setRound((n) => n + 1), isNew ? FIRST_LOOK_MS : REFRESH_MS)
    return () => {
      current = false
      clearTimeout(next)
    }
  }, [round, isNew])

  const bad = state?.wallets.flatMap((wallet) => wallet.tokens.filter((token) => token.bad)).length ?? 0
  const watched = state?.wallets.reduce((sum, wallet) => sum + wallet.tokens.length, 0) ?? 0
  return (
    <>
      <Verdict tone={bad ? 'danger' : state?.paused || said ? 'unsure' : 'plain'}>
        {said
          ? WATCH.problem[said]
          : !state
            ? WATCH.asking
            : state.paused
              ? WATCH.paused
              : isNew
                ? WATCH.looking
                : bad
                  ? WATCH.bad(bad)
                  : WATCH.quiet(watched)}
      </Verdict>
      {state && (
        <>
          <NoticeSwitch secret={secret} on={state.pushes} onChange={() => setRound((n) => n + 1)} />
          <Warnings notes={state.notes} />
          <Topics quiet={state.quiet} change={change} />
          <Wallets state={state} change={change} />
          <MoreBrowsers secret={secret} />
          <ApiKey secret={secret} has={state.hasApiKey} />
          <Stop
            onStop={async () => {
              const answer = await ask<{ deleted: true }>({ do: 'leave', key: secret })
              if ('problem' in answer && answer.problem !== 'signed-out') return setSaid(answer.problem)
              await turnOffNotices().catch(() => undefined)
              onLeave(WATCH.stop.done)
            }}
          />
        </>
      )}
    </>
  )
}

const moodOf = (state: GuardState) =>
  state.wallets.some((wallet) => wallet.tokens.some((token) => token.bad))
    ? 'alarmed'
    : state.paused
      ? 'unsure'
      : 'calm'

function NoticeSwitch({ secret, on, onChange }: { secret: string; on: boolean; onChange(): void }) {
  const [told, setTold] = useState<Notices | 'asking'>(),
    [tested, setTested] = useState<'sent' | 'failed'>()
  const test = async () =>
    setTested((await tryNotice(WATCH.notices.testTitle, WATCH.notices.testText)) ? 'sent' : 'failed')
  const turnOn = async () => {
    setTold('asking')
    const answer = await turnOnNotices(secret)
    setTold(answer)
    if (answer !== 'on') return
    onChange()
    await test()
  }
  const isOn = on || told === 'on'
  return (
    <section>
      <h3>{WATCH.notices.title}</h3>
      <p>{isOn ? WATCH.notices.on : WATCH.notices.off}</p>
      {!isOn && (
        <p className="actions">
          <button type="button" className="main" aria-busy={told === 'asking'} onClick={() => void turnOn()}>
            {WATCH.notices.button}
          </button>
        </p>
      )}
      {isOn && (
        <p className="actions">
          <button type="button" onClick={() => void test()}>
            {WATCH.notices.test}
          </button>
        </p>
      )}
      {isOn && tested && <p role="alert">{tested === 'sent' ? WATCH.notices.sent : WATCH.notices.failed}</p>}
      {(told === 'blocked' || told === 'unsupported' || told === 'failed') && (
        <p role="alert">{WATCH.notices[told]}</p>
      )}
    </section>
  )
}

const buttonFor = (path: string) => {
  if (path.startsWith('/let-go/')) return WATCH.warnings.letGo
  if (path.startsWith('/bite-first/')) return WATCH.warnings.look
  return WATCH.warnings.open
}

function Warnings({ notes }: { notes: GuardState['notes'] }) {
  return (
    <section>
      <h3>{WATCH.warnings.title}</h3>
      {notes.length === 0 ? (
        <p>{WATCH.warnings.none}</p>
      ) : (
        <ul className="findings">
          {notes.map(({ at, wallet, text, path }, i) => (
            <li key={`${at}-${i}`}>
              <span>
                <Untrusted text={text} max={400} />
              </span>
              {path && (
                <button type="button" onClick={() => goTo(path)}>
                  {buttonFor(path)}
                </button>
              )}
              <small>
                {timeOf(at)}, wallet {short(wallet)}
              </small>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Topics({ quiet, change }: { quiet: GuardState['quiet']; change: Change }) {
  return (
    <section>
      <h3>{WATCH.topics.title}</h3>
      {(['out', 'in'] as const).map((topic) => (
        <label key={topic} className="switch">
          <input
            type="checkbox"
            checked={!quiet.includes(topic)}
            onChange={(event) => void change({ do: 'quiet', topic, on: !event.target.checked })}
          />
          <span>{WATCH.topics[topic]}</span>
        </label>
      ))}
      <p className="note">{WATCH.topics.always}</p>
    </section>
  )
}

function Wallets({ state, change }: { state: GuardState; change: Change }) {
  return (
    <section>
      <h3>{WATCH.wallets.title}</h3>
      {state.wallets.map((wallet, i) => (
        <div key={wallet.address} className="watched">
          <p className="actions">
            <strong>{short(wallet.address)}</strong>
            {i > 0 && (
              <button
                type="button"
                aria-label={`Stop watching ${wallet.address}`}
                onClick={() => void change({ do: 'wallet', address: wallet.address, on: false })}
              >
                {WATCH.wallets.remove}
              </button>
            )}
          </p>
          {wallet.tokens.length === 0 ? (
            <p className="note">{wallet.looked ? WATCH.wallets.empty : WATCH.looking}</p>
          ) : (
            <ul className="findings">
              {wallet.tokens.map((token) => (
                <li key={token.address} className={token.bad ? 'danger' : 'plain'}>
                  <span>
                    <Untrusted text={token.name} max={40} />
                    {token.bad && `. ${WATCH.wallets.bad}`}
                  </span>
                  <button
                    type="button"
                    aria-label={`Test ${token.address}`}
                    onClick={() => goTo(toolPath('bite', token.address))}
                  >
                    {WATCH.wallets.test}
                  </button>
                  <button
                    type="button"
                    aria-label={`Take ${token.address} off the list`}
                    onClick={() => void change({ do: 'token', address: token.address, on: false })}
                  >
                    {WATCH.wallets.drop}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
      <Ask
        label={WATCH.wallets.addToken}
        button={WATCH.wallets.add}
        onAsk={(address) => void change({ do: 'token', address, on: true })}
      />
      {state.wallets.length <= MORE_WALLETS && (
        <Ask
          label={WATCH.wallets.addWallet}
          button={WATCH.wallets.watch}
          note={WATCH.wallets.addNote}
          onAsk={(address) => void change({ do: 'wallet', address, on: true })}
        />
      )}
    </section>
  )
}

function MoreBrowsers({ secret }: { secret: string }) {
  const [code, setCode] = useState<string>(),
    [said, setSaid] = useState<Said>()
  const make = async () => {
    const answer = await ask<{ code: string }>({ do: 'pair', key: secret })
    if ('problem' in answer) return setSaid(answer.problem)
    setSaid(undefined)
    setCode(answer.code)
  }
  return (
    <section>
      <h3>{WATCH.browsers.title}</h3>
      <p>{WATCH.browsers.text}</p>
      {code && (
        <>
          <p className="secret">{`${code.slice(0, 5)}-${code.slice(5)}`}</p>
          <p className="note">{WATCH.browsers.once}</p>
        </>
      )}
      <p className="actions">
        <button type="button" onClick={() => void make()}>
          {WATCH.browsers.button}
        </button>
      </p>
      {said && <p role="alert">{WATCH.problem[said]}</p>}
    </section>
  )
}

function ApiKey({ secret, has }: { secret: string; has: boolean }) {
  const [apiKey, setApiKey] = useState<string>(),
    [said, setSaid] = useState<Said>(),
    { copied, copy, reset } = useCopy()
  const make = async () => {
    const answer = await ask<{ apiKey: string }>({ do: 'api-key', key: secret })
    if ('problem' in answer) return setSaid(answer.problem)
    reset()
    setSaid(undefined)
    setApiKey(answer.apiKey)
  }
  return (
    <section>
      <h3>{WATCH.api.title}</h3>
      <p>{WATCH.api.text(API_CHECKS_A_DAY)}</p>
      {apiKey && (
        <>
          <p className="secret">{apiKey}</p>
          <p className="note">{WATCH.api.once}</p>
          <pre className="secret" tabIndex={0}>
            {`curl "https://tuffbo.com/api/token?address=${OUR_TOKEN}" \\\n  -H "Authorization: Bearer YOUR_KEY"`}
          </pre>
        </>
      )}
      <p className="actions">
        {apiKey && (
          <button type="button" className="main" onClick={() => void copy(apiKey)}>
            {copied === 'yes' ? WATCH.api.copied : WATCH.api.copy}
          </button>
        )}
        <button type="button" onClick={() => void make()}>
          {has || apiKey ? WATCH.api.again : WATCH.api.button}
        </button>
      </p>
      {(has || apiKey) && <p className="note">{WATCH.api.replaces}</p>}
      {copied === 'no' && <p role="alert">{WATCH.api.notCopied}</p>}
      {said && <p role="alert">{WATCH.problem[said]}</p>}
    </section>
  )
}

function Stop({ onStop }: { onStop(): Promise<void> }) {
  const [sure, setSure] = useState(false)
  return (
    <section>
      <h3>{WATCH.stop.title}</h3>
      <p>{WATCH.stop.text}</p>
      <p className="actions">
        {sure ? (
          <>
            <button type="button" className="main" onClick={() => void onStop()}>
              {WATCH.stop.yes}
            </button>
            <button type="button" onClick={() => setSure(false)}>
              {WATCH.stop.no}
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setSure(true)}>
            {WATCH.stop.button}
          </button>
        )}
      </p>
    </section>
  )
}

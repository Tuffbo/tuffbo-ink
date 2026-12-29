import { useEffect, useState } from 'react'
import { getAddress, isAddress, type Address } from 'viem'
import { readKind, type AddressKind } from '../../src/wallet/address.ts'
import {
  compareWithContacts,
  loadContacts,
  removeContact,
  saveContact,
  type Comparison,
} from '../../src/wallet/contacts.ts'
import type { Case } from '../../src/siren/case.ts'
import { ink } from '../client.ts'
import { HOME, SMELL } from '../copy.ts'
import { casesBy } from '../siren.ts'
import { Ask, useLatest, Verdict, type ArmProps } from './parts.tsx'
import { Untrusted } from './Untrusted.tsx'

type Result =
  { address: Address; compared: Comparison; kind: AddressKind | null; thefts: Case[] } | { bad: string }

export function Smell({ given, onMood }: ArmProps) {
  const { busy, result, run } = useLatest<Result>(),
    [contacts, setContacts] = useState(() => loadContacts()),
    [full, setFull] = useState(false),
    [start] = useState(given)
  const check = (text: string) =>
    run(async (isLatest) => {
      if (!isAddress(text, { strict: false })) {
        onMood('unsure')
        return { bad: HOME.notAnAddress }
      }
      onMood('tasting')
      const address = getAddress(text),
        compared = compareWithContacts(address, contacts)
      const [kind, thefts] = await Promise.all([readKind(ink, address).catch(() => null), casesBy(address)])
      if (isLatest())
        onMood(
          thefts.length > 0 || compared.result === 'lookalike'
            ? 'alarmed'
            : compared.result === 'same'
              ? 'pleased'
              : 'unsure',
        )
      return { address, compared, kind, thefts }
    })
  useEffect(() => {
    if (start) void check(start.trim())
  }, [])
  const done = result && !('bad' in result) ? result : undefined,
    compared = done?.compared
  const save = (name: string) => {
    setFull(!saveContact({ name: name.slice(0, 40), address: done!.address }))
    setContacts(loadContacts())
  }
  return (
    <>
      <p>{SMELL.intro}</p>
      <Ask label="Address" button="Smell" busy={busy} initial={start?.trim() ?? ''} onAsk={check} />
      <Verdict
        {...(compared && {
          tone: compared.result === 'lookalike' ? 'danger' : compared.result === 'same' ? 'plain' : 'unsure',
        })}
      >
        {busy
          ? 'Smelling'
          : result && 'bad' in result
            ? result.bad
            : compared &&
              ('contact' in compared ? (
                <>
                  This is {compared.result === 'same' ? '' : 'not '}the address of{' '}
                  <Untrusted text={compared.contact.name} max={40} />
                </>
              ) : compared.result === 'new' ? (
                SMELL.new
              ) : (
                SMELL.empty
              ))}
      </Verdict>
      {done && done.thefts.length > 0 && (
        <p className="verdict danger" role="alert">
          {SMELL.thief(
            done.thefts.length,
            done.thefts.reduce((sum, { victims }) => sum + victims, 0),
          )}
        </p>
      )}
      {done && compared && (
        <>
          {compared.result === 'lookalike' && (
            <Difference saved={compared.contact.address} given={done.address} />
          )}
          <p>
            {compared.result === 'lookalike'
              ? SMELL.lookalikeNext
              : compared.result === 'same'
                ? SMELL.sameNext
                : SMELL.newNext}
          </p>
          <p>{done.kind ? SMELL.kind[done.kind.kind] : SMELL.failed}</p>
          {(compared.result === 'new' || compared.result === 'no-contacts') &&
            !contacts.some((c) => c.address === done.address) && (
              <Ask label="Name for this address" button="Save this address" onAsk={save} />
            )}
          {full && <p>This browser did not let us save the address.</p>}
        </>
      )}
      {contacts.length > 0 && (
        <>
          <h3>{SMELL.saved}</h3>
          <ul className="contacts">
            {contacts.map(({ name, address }) => (
              <li key={address}>
                <Untrusted text={name} max={40} />
                <code>{address}</code>
                <button
                  type="button"
                  className="link"
                  aria-label={`Remove ${name}`}
                  onClick={() => {
                    removeContact(address)
                    setContacts(loadContacts())
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <p className="note">{SMELL.savedNote}</p>
        </>
      )}
    </>
  )
}

/** Both addresses under each other, in groups of four, with every group that differs marked. */
function Difference({ saved, given }: { saved: Address; given: Address }) {
  const groups = (address: Address) => address.slice(2).toLowerCase().match(/.{4}/g)!
  const [a, b] = [groups(saved), groups(given)]
  const line = (own: string[], other: string[]) => (
    <code className="compare">
      0x{' '}
      {own.map((part, i) =>
        part === other[i] ? (
          <span key={i}>{part} </span>
        ) : (
          <span key={i}>
            <mark>{part}</mark>{' '}
          </span>
        ),
      )}
    </code>
  )
  return (
    <dl className="difference">
      <dt>Saved</dt>
      <dd>{line(a, b)}</dd>
      <dt>Pasted</dt>
      <dd>{line(b, a)}</dd>
    </dl>
  )
}

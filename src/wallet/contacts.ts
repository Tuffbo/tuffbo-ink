import { getAddress, isAddress, isAddressEqual, type Address } from 'viem'

export type Contact = { name: string; address: Address }
type Store = Pick<Storage, 'getItem' | 'setItem'>
const KEY = 'contacts'

/** Contacts stay in this browser. Damaged or blocked storage gives an empty list. */
export function loadContacts(store: Store = localStorage): Contact[] {
  try {
    const saved: unknown = JSON.parse(store.getItem(KEY) ?? '[]')
    if (!Array.isArray(saved)) return []
    return saved
      .filter(
        (c) =>
          typeof c?.name === 'string' &&
          typeof c.address === 'string' &&
          isAddress(c.address, { strict: false }),
      )
      .map(({ name, address }) => ({ name, address: getAddress(address) }))
  } catch {
    return []
  }
}

function write(contacts: Contact[], store: Store): boolean {
  try {
    store.setItem(KEY, JSON.stringify(contacts))
    return true
  } catch {
    return false
  }
}
const without = (address: Address, store: Store) =>
  loadContacts(store).filter((c) => !isAddressEqual(c.address, address))

/** False means that the browser did not keep the contact. */
export const saveContact = ({ name, address }: Contact, store: Store = localStorage): boolean =>
  write([...without(address, store), { name, address: getAddress(address) }], store)
export const removeContact = (address: Address, store: Store = localStorage): boolean =>
  write(without(address, store), store)

export type Comparison =
  { result: 'same' | 'lookalike'; contact: Contact } | { result: 'new' | 'no-contacts' }

function sharedStart(a: string, b: string): number {
  let n = 0
  while (n < a.length && a[n] === b[n]) n++
  return n
}
const reversed = (text: string) => [...text].reverse().join('')

/**
 * Scammers make addresses whose visible ends match one that you know. Three digits on both sides, or
 * six on one side, happen by chance about once in 16 million addresses.
 */
function looksLike(a: Address, b: Address): boolean {
  const [x, y] = [a.slice(2).toLowerCase(), b.slice(2).toLowerCase()]
  const start = sharedStart(x, y)
  const end = sharedStart(reversed(x), reversed(y))
  return (start >= 3 && end >= 3) || start >= 6 || end >= 6
}

export function compareWithContacts(address: Address, contacts: Contact[]): Comparison {
  if (contacts.length === 0) return { result: 'no-contacts' }
  const same = contacts.find((c) => isAddressEqual(c.address, address))
  if (same) return { result: 'same', contact: same }
  const lookalike = contacts.find((c) => looksLike(c.address, address))
  return lookalike ? { result: 'lookalike', contact: lookalike } : { result: 'new' }
}

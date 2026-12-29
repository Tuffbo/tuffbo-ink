import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Address } from 'viem'
import type { Known } from './look.ts'
import type { Subscription } from './push.ts'

export type Watched = {
  address: Address
  /** Everything up to this block was read. Zero means that nobody looked yet. */
  seenTo: number
  tokens: Record<Address, Known & { name?: string; byHand?: true }>
  /** Permissions that the owner was told about. */
  rights: string[]
  /** Who this wallet paid, the newest first. An address that only looks like one of them is a trap. */
  known?: Address[]
  /** Traps that the owner was told about. */
  traps?: Address[]
  /** The ETH at the last look, in wei. */
  eth?: string
}
/** News that the owner can turn off: money that leaves, and dollars that come in. */
export type Topic = 'out' | 'in'
export type Note = { at: number; wallet: Address; text: string; path?: string }
export type Account = {
  owner: Address
  /** The first one is the wallet of the owner. */
  wallets: Watched[]
  /** Browsers that are signed in. Only a fingerprint of their key is kept. */
  devices: { key: string; push?: Subscription }[]
  /** Fingerprint of the key for programs. */
  api?: string
  /** The owner wants a message when a token gets on the Shortlist. */
  pings?: true
  /** The owner wants to hear about every theft on Ink, also of tokens that nobody here holds. */
  sirens?: true
  /** News that the owner does not want. */
  quiet?: Topic[]
  /** The newest first. */
  notes: Note[]
  /** Since when the wallet holds too few $TUFF. */
  pausedAt?: number
}

/** Keeps the watched wallets in one file. This is the only thing that our server writes down. */
export function openBook(folder: string): { accounts: Account[]; save(): void } {
  mkdirSync(folder, { recursive: true })
  const file = join(folder, 'night-watch.json')
  let accounts: Account[] = []
  try {
    accounts = JSON.parse(readFileSync(file, 'utf8')) as Account[]
  } catch (error) {
    // A damaged file must stop the start. Going on would forget everybody and then overwrite the file.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return {
    accounts,
    save() {
      writeFileSync(`${file}.new`, JSON.stringify(accounts), { mode: 0o600 })
      renameSync(`${file}.new`, file)
    },
  }
}

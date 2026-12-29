import { createHash, randomBytes } from 'node:crypto'
import {
  encodeFunctionData,
  erc20Abi,
  getAddress,
  isAddress,
  isHex,
  verifyMessage,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { API_CHECKS_A_DAY, HOLD, MORE_WALLETS, OUR_TOKEN } from '../ourToken.ts'
import { randomAddress } from '../bite/simulate.ts'
import { DOLLARS } from '../pay/dollars.ts'
import { rightIn, rightQuestion, type Spender } from '../wallet/approvals.ts'
import { askMany, numberIn } from '../wallet/calls.ts'
import { openBook, type Account, type Note, type Topic, type Watched } from './book.ts'
import { readMoves, readRights, type Move, type Right } from './history.ts'
import { both, compare, isNews, lookAt, readDecimals, readNames, type Look } from './look.ts'
import { guardMessage, MESSAGE_LIFE_MS } from './message.ts'
import { amountText, ethThatLeft, readTheMoves } from './moves.ts'
import type { Notice, Pusher, Subscription } from './push.ts'
import {
  aboutLeft,
  aboutPaid,
  aboutRight,
  aboutTheft,
  aboutTheftElsewhere,
  aboutToken,
  aboutTraps,
  SAY,
  type Taker,
} from './words.ts'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** Ink makes one block every second. */
const HISTORY = 30n * 24n * 60n * 60n
const LOOKS_AT_ONCE = 3
/** A token without a pool can not change much, so it is tested less often. */
const REST_WITHOUT_POOL = 6 * 60 * MINUTE
const MOST_TOKENS = 40
const MOST_DEVICES = 5
const MOST_NOTES = 30
const PAGE = '/night-watch'
const CODE_LIFE_MS = 10 * 60_000
/** 32 signs, without the ones that look alike. */
const CODE_SIGNS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

type Options = {
  client: PublicClient
  /** The node that reads old events. */
  logs: PublicClient
  pusher: Pusher
  folder: string
  spenders: Spender[]
  /** Well-known tokens. They are not tested, but permissions for them count. */
  trusted: Address[]
  hold?: { watch: bigint; more: bigint }
  look?: (client: PublicClient, token: Address) => Promise<Look>
  roundMs?: number
  confirmMs?: number
  mostAccounts?: number
}
export type Problem =
  | 'bad-request'
  | 'too-old'
  | 'not-signed'
  | 'too-few'
  | 'too-few-for-more'
  | 'full'
  | 'too-many'
  | 'not-a-token'
  | 'signed-out'
  | 'bad-code'
  | 'no-answer'
export type GuardState = {
  owner: Address
  paused: boolean
  wallets: { address: Address; looked: boolean; tokens: { address: Address; name: string; bad: boolean }[] }[]
  notes: Note[]
  pushes: boolean
  hasApiKey: boolean
  quiet: Topic[]
  pings: boolean
  sirens: boolean
}
export type Guard = ReturnType<typeof openGuard>
type Reply<T> = T | { problem: Problem }

const fingerprint = (key: string) => createHash('sha256').update(key).digest('base64url')
const newKey = () => randomBytes(32).toString('base64url')
const newCode = () => Array.from(randomBytes(10), (byte) => CODE_SIGNS[byte % 32]).join('')
const fresh = (address: Address): Watched => ({ address, seenTo: 0, tokens: {}, rights: [] })
const tokensOf = (wallet: Watched): Address[] => Object.keys(wallet.tokens) as Address[]

async function inTurns<T>(items: T[], atOnce: number, work: (item: T) => Promise<void>): Promise<void> {
  const left = [...items]
  await Promise.all(
    Array.from({ length: Math.min(atOnce, left.length) }, async () => {
      for (let item; (item = left.shift()) !== undefined;) await work(item)
    }),
  )
}

/** Watches the wallets of $TUFF holders and warns them in their browser when something changes for the worse. */
export function openGuard({
  client,
  logs,
  pusher,
  folder,
  spenders,
  trusted,
  hold = HOLD,
  look = lookAt,
  roundMs = 5 * MINUTE,
  confirmMs = 15_000,
  mostAccounts = 500,
}: Options) {
  const { accounts, save: write } = openBook(folder)
  const used = new Map<string, number>()
  const resting = new Map<Address, number>()
  const codes = new Map<Address, { code: string; until: number }>()
  const known = new Map(spenders.map((s) => [s.address.toLowerCase(), s]))
  const wellKnown = new Set([...trusted, ...DOLLARS.map((d) => d.address)].map((t) => getAddress(t)))
  let asked = new Map<Address, number>(),
    day = 0,
    stopped = false,
    isClosed = false,
    running: Promise<void> = Promise.resolve(),
    isAsked = false,
    wake = () => {
      isAsked = true
    }

  /** After the end another server owns the file, so a late change must fail and not be lost in silence. */
  const save = () => {
    if (isClosed) throw new Error('Night Watch was handed over.')
    write()
  }
  const balances = async (questions: { owner: Address; token: Address }[]): Promise<(bigint | null)[]> =>
    (
      await askMany(
        client,
        questions.map(({ owner, token }) => ({
          to: token,
          data: encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [owner] }),
        })),
      )
    ).map(numberIn)
  const heldBy = async (owner: Address): Promise<bigint | null> =>
    (await balances([{ owner, token: OUR_TOKEN }]).catch(() => [null]))[0] ?? null
  const forget = (account: Account) => {
    const at = accounts.indexOf(account)
    if (at >= 0) accounts.splice(at, 1)
  }

  /** Puts the news on the page of the owner and sends one message to every browser that wants it. */
  async function tell(account: Account, notes: Omit<Note, 'at'>[]): Promise<void> {
    if (notes.length === 0) return
    account.notes = [...notes.map((note) => ({ at: Date.now(), ...note })), ...account.notes].slice(
      0,
      MOST_NOTES,
    )
    const text = [
      ...notes.slice(0, 3).map((note) => note.text),
      ...(notes.length > 3 ? [SAY.more(notes.length - 3)] : []),
    ].join('\n\n')
    await push(account, { text, path: (notes.length === 1 && notes[0]!.path) || PAGE })
  }
  async function push(account: Account, notice: Notice): Promise<void> {
    await Promise.all(
      account.devices.map(async (device) => {
        if (!device.push) return
        const to = device.push
        let sent = await pusher.send(to, notice)
        if (sent === 'failed') {
          await new Promise((resolve) => setTimeout(resolve, 2_000))
          sent = await pusher.send(to, notice)
        }
        if (sent === 'gone' && device.push === to) delete device.push
      }),
    )
  }

  /** Checks that the owner signed and holds enough, and signs this browser in. */
  async function connect(request: {
    address: string
    issued: number
    signature: string
  }): Promise<Reply<{ key: string }>> {
    const { address, issued, signature } = request
    if (!isAddress(address, { strict: false }) || !Number.isSafeInteger(issued) || !isHex(signature))
      return { problem: 'bad-request' }
    const now = Date.now(),
      owner = getAddress(address)
    if (Math.abs(now - issued) > MESSAGE_LIFE_MS) return { problem: 'too-old' }
    for (const [old, until] of used) if (until < now) used.delete(old)
    const once = `${owner}:${issued}`
    if (used.has(once)) return { problem: 'too-old' }
    const signed = { address: owner, message: guardMessage(owner, issued), signature: signature as Hex }
    // A smart wallet has no key of its own, so its contract has to answer.
    const isOwner =
      (await verifyMessage(signed).catch(() => false)) ||
      (await client.verifyMessage(signed).catch(() => false))
    if (!isOwner) return { problem: 'not-signed' }
    const held = await heldBy(owner)
    if (held === null) return { problem: 'no-answer' }
    if (held < hold.watch) return { problem: 'too-few' }
    // Two requests with the same signature can get here together.
    if (used.has(once)) return { problem: 'too-old' }
    let account = accounts.find((a) => a.owner === owner)
    if (!account && accounts.length >= mostAccounts) return { problem: 'full' }
    used.set(once, now + 2 * MESSAGE_LIFE_MS)
    if (!account) accounts.push((account = { owner, wallets: [fresh(owner)], devices: [], notes: [] }))
    const key = addDevice(account)
    save()
    wake()
    return { key }
  }
  const addDevice = (account: Account): string => {
    const key = newKey()
    account.devices = [{ key: fingerprint(key) }, ...account.devices].slice(0, MOST_DEVICES)
    return key
  }

  /** Makes a code for a second browser. The browser inside a wallet app often can't show notifications. */
  function pair(key: string): Reply<{ code: string }> {
    const found = signedIn(key)
    if (!found) return { problem: 'signed-out' }
    const code = newCode()
    codes.set(found.account.owner, { code, until: Date.now() + CODE_LIFE_MS })
    return { code }
  }
  /** Signs a browser in with a code. Every code works once. */
  function join(given: string): Reply<{ key: string }> {
    const code = given.toUpperCase().replace(/[^A-Z0-9]/g, ''),
      now = Date.now()
    for (const [owner, { until }] of codes) if (until < now) codes.delete(owner)
    const owner = [...codes].find(([, made]) => made.code === code)?.[0],
      account = owner && accounts.find((a) => a.owner === owner)
    if (!account) return { problem: 'bad-code' }
    codes.delete(owner)
    const key = addDevice(account)
    save()
    return { key }
  }

  const signedIn = (key: string) => {
    const print = fingerprint(key),
      account = accounts.find((a) => a.devices.some((d) => d.key === print))
    return account && { account, device: account.devices.find((d) => d.key === print)! }
  }
  function state(key: string): Reply<GuardState> {
    const found = signedIn(key)
    if (!found) return { problem: 'signed-out' }
    const { account, device } = found
    return {
      owner: account.owner,
      paused: account.pausedAt !== undefined,
      wallets: account.wallets.map((wallet) => ({
        address: wallet.address,
        looked: wallet.seenTo > 0,
        tokens: Object.entries(wallet.tokens).map(([token, { name, told }]) => ({
          address: token as Address,
          name: name ?? token,
          bad: told.length > 0,
        })),
      })),
      notes: account.notes,
      pushes: device.push !== undefined,
      hasApiKey: account.api !== undefined,
      quiet: account.quiet ?? [],
      pings: account.pings === true,
      sirens: account.sirens === true,
    }
  }
  /** Changes something for a browser that is signed in, and answers with the new state. */
  async function change(
    key: string,
    work: (found: NonNullable<ReturnType<typeof signedIn>>) => Promise<Problem | void> | Problem | void,
  ): Promise<Reply<GuardState>> {
    const found = signedIn(key)
    if (!found) return { problem: 'signed-out' }
    const problem = await work(found)
    if (problem) return { problem }
    save()
    return state(key)
  }

  const setPush = (key: string, push: Subscription) =>
    change(key, ({ device }) => {
      device.push = push
    })

  const setQuiet = (key: string, topic: string, isQuiet: boolean) =>
    change(key, ({ account }) => {
      if (topic !== 'out' && topic !== 'in') return 'bad-request'
      const others = (account.quiet ?? []).filter((t) => t !== topic)
      account.quiet = isQuiet ? [...others, topic] : others
    })

  const setPings = (key: string, isOn: boolean) =>
    change(key, ({ account }) => {
      if (isOn) account.pings = true
      else delete account.pings
    })
  const setSirens = (key: string, isOn: boolean) =>
    change(key, ({ account }) => {
      if (isOn) account.sirens = true
      else delete account.sirens
    })
  /** A token just robbed somebody. Everybody who holds it hears about it now, not at the next round. */
  async function warnOfTheft({ token, name, thief }: { token: Address; name: string; thief: Address }) {
    const path = `/bite-first/${token}`
    const pairs = accounts
      .filter((account) => account.pausedAt === undefined)
      .flatMap((account) =>
        account.wallets.map((wallet) => ({ account, wallet, owner: wallet.address, token })),
      )
    const amounts = await balances(pairs)
    const holders = new Map<Account, Watched[]>()
    pairs.forEach(({ account, wallet }, i) => {
      // Without an answer the owner should rather hear it once too often.
      const isIn = amounts[i] === null ? wallet.tokens[token] !== undefined : amounts[i]! > 0n
      if (isIn) holders.set(account, [...(holders.get(account) ?? []), wallet])
    })
    await inTurns([...new Set(pairs.map(({ account }) => account))], 10, async (account) => {
      const robbable = holders.get(account)
      if (!robbable) {
        if (account.sirens) await push(account, { text: aboutTheftElsewhere(name, thief), path })
        return
      }
      for (const { tokens } of robbable)
        if (tokens[token]) tokens[token].told = [...new Set([...tokens[token].told, 'theft' as const])]
      await tell(account, [{ wallet: robbable[0]!.address, text: aboutTheft(name, thief), path }])
    })
    save()
  }
  /** Tells every holder who asked for it that a token got on the Shortlist. */
  const ping = (notice: Notice): Promise<void> =>
    inTurns(
      accounts.filter((a) => a.pings && a.pausedAt === undefined),
      10,
      (account) => push(account, notice),
    )
  /** Says whether this browser belongs to somebody who holds enough. */
  const isHolder = (key: string): boolean => {
    const found = signedIn(key)
    return found !== undefined && found.account.pausedAt === undefined
  }

  const setToken = (key: string, given: string, isOn: boolean) =>
    change(key, async ({ account }) => {
      if (!isAddress(given, { strict: false })) return 'bad-request'
      const token = getAddress(given)
      if (!isOn) {
        for (const wallet of account.wallets) delete wallet.tokens[token]
        return
      }
      const supply = await askMany(client, [
        { to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'totalSupply' }) },
      ]).catch(() => null)
      if (!supply) return 'no-answer'
      if (numberIn(supply[0]) === null) return 'not-a-token'
      const name = (await readNames(client, [token]).catch(() => null))?.get(token)
      const [wallet] = account.wallets
      if (!wallet!.tokens[token] && tokensOf(wallet!).length >= MOST_TOKENS) return 'too-many'
      wallet!.tokens[token] = { told: [], ...wallet!.tokens[token], ...(name && { name }), byHand: true }
      resting.delete(token)
      wake()
    })

  const setWallet = (key: string, given: string, isOn: boolean) =>
    change(key, async ({ account }) => {
      if (!isAddress(given, { strict: false })) return 'bad-request'
      const address = getAddress(given)
      if (!isOn) {
        account.wallets = account.wallets.filter((w) => w.address === account.owner || w.address !== address)
        return
      }
      const held = await heldBy(account.owner)
      if (held === null) return 'no-answer'
      if (held < hold.more) return 'too-few-for-more'
      if (account.wallets.some((w) => w.address === address)) return
      if (account.wallets.length > MORE_WALLETS) return 'too-many'
      account.wallets.push(fresh(address))
      wake()
    })

  /** Makes a new key for programs. The old one stops working. */
  async function makeApiKey(key: string): Promise<Reply<{ apiKey: string }>> {
    const apiKey = newKey()
    const done = await change(key, ({ account }) => {
      account.api = fingerprint(apiKey)
    })
    return 'problem' in done ? done : { apiKey }
  }
  const ownerOfApi = (apiKey: string) => {
    const print = fingerprint(apiKey)
    return accounts.find((a) => a.api === print)
  }
  /** Says whether the owner of this key for programs holds enough now. */
  async function checkApiKey(apiKey: string): Promise<'ok' | 'unknown' | 'too-few'> {
    const account = ownerOfApi(apiKey)
    if (!account) return 'unknown'
    const held = await heldBy(account.owner)
    return (held !== null ? held < hold.watch : account.pausedAt !== undefined) ? 'too-few' : 'ok'
  }
  /** Takes one of the checks of today for the program with this key. */
  async function useApiKey(apiKey: string): Promise<'ok' | 'unknown' | 'too-few' | 'used-up'> {
    const allowed = await checkApiKey(apiKey),
      account = ownerOfApi(apiKey)
    if (allowed !== 'ok') return allowed
    if (!account) return 'unknown'
    const today = Math.floor(Date.now() / DAY)
    if (today !== day) [day, asked] = [today, new Map()]
    const count = asked.get(account.owner) ?? 0
    if (count >= API_CHECKS_A_DAY) return 'used-up'
    asked.set(account.owner, count + 1)
    return 'ok'
  }
  /** Deletes everything that we know about this owner. */
  function leave(key: string): Reply<{ deleted: true }> {
    const found = signedIn(key)
    if (!found) return { problem: 'signed-out' }
    forget(found.account)
    save()
    return { deleted: true }
  }

  /** Pauses owners that hold too few $TUFF. Returns the wallets to look at. */
  async function entitled(head: number): Promise<Watched[]> {
    const all = [...accounts]
    const held = await balances(all.map(({ owner }) => ({ owner, token: OUR_TOKEN })))
    const active: Watched[] = []
    for (const [i, account] of all.entries()) {
      const amount = held[i] ?? null
      // Without an answer nobody loses the watch.
      const isEnough = amount === null ? account.pausedAt === undefined : amount >= hold.watch
      if (isEnough && account.pausedAt !== undefined) {
        delete account.pausedAt
        for (const wallet of account.wallets) {
          if (wallet.seenTo > 0) wallet.seenTo = head
          delete wallet.eth
        }
        await tell(account, [{ wallet: account.owner, text: SAY.resumed }])
      } else if (!isEnough && account.pausedAt === undefined) {
        account.pausedAt = Date.now()
        await tell(account, [{ wallet: account.owner, text: SAY.paused }])
      } else if (!isEnough && Date.now() - account.pausedAt! > 30 * DAY) forget(account)
      if (isEnough)
        active.push(
          ...(amount !== null && amount < hold.more ? account.wallets.slice(0, 1) : account.wallets),
        )
    }
    return active
  }

  /** Who got a permission that is still open, is not a well-known app, and did not come from the token itself. */
  async function openRights(rights: Right[]): Promise<{ right: Right; key: string; taker: Taker }[]> {
    const strange = rights.filter((r) => known.get(r.spender.toLowerCase())?.status !== 'active')
    if (strange.length === 0) return []
    const nobody = randomAddress()
    const answers = await askMany(
      client,
      strange.flatMap(({ owner, token, spender, via }) => [
        rightQuestion(owner, token, spender, via),
        rightQuestion(nobody, token, spender, via),
      ]),
    )
    const open = strange.filter(
      ({ via }, i) => (rightIn(answers[2 * i], via) ?? 0n) > 0n && !rightIn(answers[2 * i + 1], via),
    )
    return Promise.all(
      open.map(async (right) => {
        const listed = known.get(right.spender.toLowerCase()),
          code = await client.getCode({ address: right.spender })
        const taker: Taker =
          listed && listed.status !== 'active'
            ? { name: listed.name, status: listed.status }
            : code
              ? 'contract'
              : 'wallet'
        return { right, key: `${right.token}:${right.spender}:${right.via}`, taker }
      }),
    )
  }

  /** Looks at every token once, however many wallets hold it. */
  async function lookAtAll(held: Map<Watched, Address[]>): Promise<Map<Address, Look>> {
    const looks = new Map<Address, Look>()
    const wallets = [...held.keys()]
    const due = [...new Set([...held.values()].flat())].filter(
      (token) =>
        (resting.get(token) ?? 0) < Date.now() ||
        wallets.some((w) => w.seenTo === 0 && held.get(w)!.includes(token)),
    )
    await inTurns(due, LOOKS_AT_ONCE, async (token) => {
      // One token that can not be tested must not end the round for everybody.
      const seen = await look(client, token).catch(() => null)
      if (!seen) return
      looks.set(token, seen)
      if (seen.noPool) resting.set(token, Date.now() + REST_WITHOUT_POOL)
      else resting.delete(token)
    })
    const doubtful = [...looks].filter(([token, seen]) =>
      wallets.some(
        (w) => held.get(w)!.includes(token) && isNews(compare(w.tokens[token] ?? { told: [] }, seen).news),
      ),
    )
    if (doubtful.length === 0) return looks
    await new Promise((resolve) => setTimeout(resolve, confirmMs))
    await inTurns(doubtful, LOOKS_AT_ONCE, async ([token, first]) => {
      const second = await look(client, token).catch(() => null)
      if (second) looks.set(token, both(first, second))
      else looks.delete(token)
    })
    return looks
  }

  async function readEth(owners: Address[]): Promise<Map<Address, bigint>> {
    const found = new Map<Address, bigint>()
    await inTurns(owners, 10, async (address) => {
      const amount = await client.getBalance({ address }).catch(() => null)
      if (amount !== null) found.set(address, amount)
    })
    return found
  }

  /** One walk around all wallets. */
  async function round(): Promise<void> {
    isAsked = false
    if (accounts.length === 0) return
    const head = await logs.getBlockNumber({ cacheTime: 0 })
    const wallets = await entitled(Number(head))
    const unseen = wallets.filter((w) => w.seenTo === 0),
      old = wallets.filter((w) => w.seenTo > 0)
    const start = head > HISTORY ? head - HISTORY : 0n
    const last = BigInt(Math.min(...old.map((w) => w.seenTo), Number(head)))
    const from = last + 1n > start ? last + 1n : start
    const addresses = [...new Set(old.map((w) => w.address))]
    const [before, since, rights] = await Promise.all([
      readMoves(logs, [...new Set(unseen.map((w) => w.address))], start, head),
      readMoves(logs, addresses, from, head),
      readRights(logs, addresses, from, head),
    ])
    const moves = new Map<Address, Move[]>()
    for (const move of [...before, ...since]) moves.set(move.owner, [...(moves.get(move.owner) ?? []), move])
    const found = new Map<Address, Set<Address>>(wallets.map((w) => [w.address, new Set()]))
    const came = [...before, ...since].filter(({ isOut }) => !isOut)
    for (const { owner, token } of [...came, ...rights])
      if (!wellKnown.has(token)) found.get(owner)?.add(token)

    // Only tokens that are still in the wallet are watched, except those that the owner asked for.
    const pairs = wallets.flatMap((wallet) =>
      [...new Set([...tokensOf(wallet), ...found.get(wallet.address)!])].map((token) => ({
        wallet,
        owner: wallet.address,
        token,
      })),
    )
    const had = new Map(wallets.map((w) => [w, new Set(tokensOf(w))]))
    const amounts = await balances(pairs)
    const held = new Map(wallets.map((w) => [w, [] as Address[]]))
    pairs.forEach(({ wallet, token }, i) => {
      const list = held.get(wallet)!
      if ((amounts[i] !== 0n || wallet.tokens[token]?.byHand) && list.length < MOST_TOKENS) list.push(token)
    })
    const looks = await lookAtAll(held)
    const open = await openRights(rights)
    const sold = new Set(since.filter(({ isOut, amount }) => isOut && amount > 0n).map(({ token }) => token)),
      worth = [...sold].filter((token) => wellKnown.has(token) || wallets.some((w) => w.tokens[token]?.usd))
    const [names, decimals, eth] = await Promise.all([
      readNames(client, [
        ...new Set([...[...held.values()].flat(), ...open.map(({ right }) => right.token), ...worth]),
      ]),
      readDecimals(client, worth),
      readEth([...new Set(wallets.map((w) => w.address))]),
    ])

    for (const account of [...accounts]) {
      const notes: Omit<Note, 'at'>[] = []
      for (const wallet of account.wallets) {
        // The owner may have left, or changed the list, while we looked.
        const list = held.get(wallet)
        if (!list) continue
        const isFirst = wallet.seenTo === 0,
          before = wallet.tokens,
          tokens: Watched['tokens'] = {}
        for (const token of list) {
          const past = before[token],
            seen = looks.get(token),
            name = names.get(token)!
          // The owner took it off the list a moment ago.
          if (!past && had.get(wallet)!.has(token)) continue
          const { news, next } = seen
            ? compare(past ?? { told: [] }, seen)
            : { news: { dangers: [] }, next: past ?? { told: [] } }
          tokens[token] = { ...next, name, ...(past?.byHand && { byHand: true }) }
          for (const text of aboutToken(name, news))
            notes.push({ wallet: wallet.address, text, path: `/bite-first/${token}` })
        }
        for (const token of tokensOf(wallet)) if (before[token]!.byHand) tokens[token] ??= before[token]!
        // A worthless token can invent permissions to scare people, so only tokens with a pool count.
        const mine = open.filter(
          ({ right, key }) =>
            right.owner === wallet.address &&
            !wallet.rights.includes(key) &&
            (wellKnown.has(right.token) || (tokens[right.token]?.usd ?? 0) > 0),
        )
        for (const { right, taker } of mine)
          notes.unshift({
            wallet: wallet.address,
            text: aboutRight(names.get(right.token)!, taker),
            path: `/let-go/${wallet.address}/${right.token}/${right.spender}`,
          })
        const isReal = (token: Address) => {
          const watched = tokens[token] ?? before[token]
          return wellKnown.has(token) || ((watched?.usd ?? 0) > 0 && watched!.told.length === 0)
        }
        const seen = readTheMoves(
          wallet.address,
          (moves.get(wallet.address) ?? []).filter((move) => move.block > wallet.seenTo),
          { known: wallet.known ?? [], traps: wallet.traps ?? [] },
          isReal,
        )
        const say = (text: string, path?: string) =>
          notes.unshift({ wallet: wallet.address, text, ...(path && { path }) })
        const textOf = (sum: (typeof seen.left)[number]) => amountText(sum, names, decimals)
        const othersOf = (sums: typeof seen.left) => [...new Set(sums.flatMap(({ others }) => others))]
        const now = eth.get(wallet.address) ?? null,
          left = [...ethThatLeft(wallet.eth, now), ...seen.left]
        if (!isFirst && seen.paid.length && !account.quiet?.includes('in'))
          say(aboutPaid(seen.paid.map(textOf), othersOf(seen.paid)), '/dollar-account')
        for (const text of aboutTraps(seen.traps.map((t) => ({ ...t, isPaid: t.isPaid && !isFirst }))))
          say(text, '/smell-the-address')
        if (!isFirst && left.length && !account.quiet?.includes('out'))
          say(aboutLeft(left.map(textOf), othersOf(left)), `/let-go/${wallet.address}`)
        wallet.known = seen.known
        wallet.traps = [...new Set([...(wallet.traps ?? []), ...seen.traps.map(({ fake }) => fake)])].slice(
          -200,
        )
        if (now !== null) wallet.eth = String(now)
        if (isFirst) notes.push({ wallet: wallet.address, text: SAY.ready(list.length) })
        wallet.tokens = tokens
        wallet.rights = [...wallet.rights, ...mine.map(({ key }) => key)].slice(-200)
        wallet.seenTo = Number(head)
      }
      await tell(account, notes)
    }
    save()
  }

  const repeat = async (work: () => Promise<void>, pause: () => Promise<void>, name: string) => {
    while (!stopped) {
      let failed = false
      // The message could name a wallet, so only the kind of error is written.
      running = work().catch((error: Error) => {
        failed = true
        console.error(`Night Watch: ${name} failed (${error.name})`)
      })
      await running
      if (!stopped) await (failed ? new Promise<void>((r) => setTimeout(r, 10_000)) : pause())
    }
  }
  return {
    publicKey: pusher.publicKey,
    hold,
    connect,
    pair,
    join,
    state,
    setPush,
    setQuiet,
    setPings,
    setSirens,
    ping,
    warnOfTheft,
    isHolder,
    setToken,
    setWallet,
    makeApiKey,
    checkApiKey,
    useApiKey,
    leave,
    round,
    start() {
      void repeat(
        round,
        () =>
          new Promise((resolve) => {
            // Somebody came while the last round was running.
            if (isAsked) return resolve()
            const timer = setTimeout(resolve, roundMs)
            wake = () => {
              isAsked = true
              clearTimeout(timer)
              resolve()
            }
          }),
        'a round',
      )
    },
    /** Ends the watch. A round that is running gets time to finish, so that nobody is warned twice. */
    async close(waitMs = 60_000) {
      stopped = true
      wake()
      await Promise.race([running, new Promise((resolve) => setTimeout(resolve, waitMs).unref())])
      isClosed = true
    },
  }
}

import type { GuardState, Problem } from '../src/guard/guard.ts'

const KEY = 'tuffbo.watch'
const PAGE_TIMEOUT_MS = 30_000

export type Refused = { problem: Problem }
export type Notices = 'on' | 'blocked' | 'unsupported' | 'failed'

/** The key that signs this browser in. The server keeps only a fingerprint of it. */
export const savedKey = (): string | null => localStorage.getItem(KEY)
export const saveKey = (key: string): void => localStorage.setItem(KEY, key)
export const forgetKey = (): void => localStorage.removeItem(KEY)

/** Asks our server. No answer is a problem like the others, so that nothing has to be caught. */
export async function ask<T extends object = GuardState>(request: {
  do:
    | 'connect'
    | 'pair'
    | 'join'
    | 'state'
    | 'push'
    | 'quiet'
    | 'pings'
    | 'shortlist'
    | 'token'
    | 'wallet'
    | 'api-key'
    | 'leave'
  [more: string]: unknown
}): Promise<T | Refused> {
  try {
    const answer = await fetch('/guard', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    })
    return (await answer.json()) as T | Refused
  } catch {
    return { problem: 'no-answer' }
  }
}

const canNotify = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** Must start from a press on a button, because browsers ignore the question otherwise. */
export async function turnOnNotices(key: string): Promise<Notices> {
  if (!canNotify()) return 'unsupported'
  try {
    if ((await Notification.requestPermission()) !== 'granted') return 'blocked'
    const { publicKey } = (await (await fetch('/guard')).json()) as { publicKey: string }
    await navigator.serviceWorker.register('/watch-sw.js')
    const { pushManager } = await navigator.serviceWorker.ready
    // An older subscription may belong to another wallet or to an old key of our server.
    await (await pushManager.getSubscription())?.unsubscribe()
    const push = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })
    return 'problem' in (await ask({ do: 'push', key, push })) ? 'failed' : 'on'
  } catch {
    return 'failed'
  }
}

/** Shows a notification from this page. The system can hide it without telling us, so the owner has to look. */
export async function tryNotice(title: string, body: string): Promise<boolean> {
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration) return false
    await registration.showNotification(title, { body, icon: '/icon-192.png' })
    return true
  } catch {
    return false
  }
}

export async function turnOffNotices(): Promise<void> {
  if (!canNotify()) return
  const registration = await navigator.serviceWorker.getRegistration().catch(() => undefined)
  await (await registration?.pushManager.getSubscription())?.unsubscribe()
}

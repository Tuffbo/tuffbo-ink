import type { Provider } from '../src/wallet/provider.ts'

export type WalletApp = { name: string; provider: Provider }
type Announcement = CustomEvent<{ info?: { name?: unknown; uuid?: unknown }; provider?: Provider }>

/** Asks the wallet apps in this browser to name themselves (EIP-6963). Older ones are found at `window.ethereum`. */
export async function findWallets(waitMs = 60): Promise<WalletApp[]> {
  const found = new Map<unknown, WalletApp>()
  const hear = (event: Event) => {
    const { info, provider } = (event as Announcement).detail ?? {}
    if (provider)
      found.set(info?.uuid ?? provider, {
        name: typeof info?.name === 'string' ? info.name : 'Wallet app',
        provider,
      })
  }
  window.addEventListener('eip6963:announceProvider', hear)
  window.dispatchEvent(new Event('eip6963:requestProvider'))
  await new Promise((resolve) => setTimeout(resolve, waitMs))
  window.removeEventListener('eip6963:announceProvider', hear)
  const old = (window as { ethereum?: Provider }).ethereum
  return found.size > 0 ? [...found.values()] : old ? [{ name: 'Wallet app', provider: old }] : []
}

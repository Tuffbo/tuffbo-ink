import { useState } from 'react'
import { getAddress, isAddress, type Address } from 'viem'
import { codeOf, type Provider } from '../src/wallet/provider.ts'
import { WALLET } from './copy.ts'
import { findWallets, type WalletApp } from './wallets.ts'

export type Wallet = { address: Address; provider: Provider }
type State = 'idle' | 'asking' | 'no-wallet' | 'refused' | 'failed' | { choose: WalletApp[] }

/** Asks a wallet app for the address, and for nothing else. */
export function useWallet() {
  const [wallet, setWallet] = useState<Wallet>(),
    [state, setState] = useState<State>('idle')
  const connect = async (app?: WalletApp) => {
    setState('asking')
    const apps = app ? [app] : await findWallets()
    if (apps.length === 0) return setState('no-wallet')
    if (apps.length > 1) return setState({ choose: apps })
    try {
      const [address] = (await apps[0]!.provider.request({ method: 'eth_requestAccounts' })) as unknown[]
      if (typeof address !== 'string' || !isAddress(address, { strict: false })) return setState('failed')
      setWallet({ address: getAddress(address), provider: apps[0]!.provider })
      setState('idle')
    } catch (error) {
      setState(codeOf(error) === 4001 ? 'refused' : 'failed')
    }
  }
  return { wallet, state, connect }
}

export function Connect({
  state,
  connect,
  button = WALLET.button,
}: Omit<ReturnType<typeof useWallet>, 'wallet'> & { button?: string }) {
  const choose = typeof state === 'object' ? state.choose : undefined
  return (
    <div className="connect">
      {choose ? (
        <>
          <p>{WALLET.choose}</p>
          <p className="actions">
            {choose.map((app, i) => (
              <button key={i} type="button" onClick={() => void connect(app)}>
                {app.name}
              </button>
            ))}
          </p>
        </>
      ) : (
        <button type="button" className="main" aria-busy={state === 'asking'} onClick={() => void connect()}>
          {button}
        </button>
      )}
      <p role="status" className="note">
        {typeof state === 'object' || state === 'idle' ? WALLET.note : WALLET.state[state]}
      </p>
    </div>
  )
}

import { isAddressEqual, numberToHex, type Address, type Hex } from 'viem'

/** A wallet in the browser (EIP-1193). */
export type Provider = { request(args: { method: string; params?: unknown }): Promise<unknown> }

export const INK = 57073
const NETWORK = {
  chainId: numberToHex(INK),
  chainName: 'Ink',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: ['https://rpc-gel.inkonchain.com'],
  blockExplorerUrls: ['https://explorer.inkonchain.com'],
}
export const codeOf = (error: unknown): number | undefined => (error as { code?: number } | null)?.code

const isOn = async (wallet: Provider, chainId: number) =>
  Number(await wallet.request({ method: 'eth_chainId' })) === chainId

/** Makes sure that the wallet uses the account of `owner` and the right network. Throws if the wallet refuses or fails. */
export async function onInk(
  wallet: Provider,
  owner: Address,
  chainId = INK,
): Promise<'ready' | 'wrong-wallet' | 'wrong-network'> {
  const accounts = (await wallet.request({ method: 'eth_requestAccounts' })) as Address[]
  if (!accounts.some((account) => isAddressEqual(account, owner))) return 'wrong-wallet'
  if (!(await isOn(wallet, chainId))) {
    try {
      await wallet.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: numberToHex(chainId) }],
      })
    } catch (error) {
      if (codeOf(error) !== 4902 || chainId !== INK) throw error
      await wallet.request({ method: 'wallet_addEthereumChain', params: [NETWORK] })
    }
    // Some wallets answer before they switch, or add the network without switching.
    if (!(await isOn(wallet, chainId))) return 'wrong-network'
  }
  return 'ready'
}

/** Asks the wallet to sign one transaction of `owner`, on Ink if nothing else is asked for. Throws if the wallet refuses or fails. */
export async function sendFrom(
  wallet: Provider,
  owner: Address,
  call: { to: Address; data: Hex; value?: bigint; gas?: bigint },
  chainId = INK,
): Promise<Hex | 'wrong-wallet' | 'wrong-network'> {
  const ready = await onInk(wallet, owner, chainId)
  if (ready !== 'ready') return ready
  const { to, data, value, gas } = call
  return (await wallet.request({
    method: 'eth_sendTransaction',
    params: [
      {
        from: owner,
        to,
        data,
        ...(value !== undefined && { value: numberToHex(value) }),
        ...(gas !== undefined && { gas: numberToHex(gas) }),
      },
    ],
  })) as Hex
}

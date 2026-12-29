import { getAddress, type Address, type PublicClient } from 'viem'

export type AddressKind =
  | { kind: 'contract' }
  | { kind: 'unused' }
  | { kind: 'delegated'; to: Address; sent: number }
  | { kind: 'wallet'; sent: number }

/** EIP-7702: a wallet that lets a contract act for it has this code. */
const DELEGATION = /^0xef0100([0-9a-f]{40})$/i

export async function readKind(client: PublicClient, address: Address): Promise<AddressKind> {
  const [code, sent, balance] = await Promise.all([
    client.getCode({ address }),
    client.getTransactionCount({ address }),
    client.getBalance({ address }),
  ])
  const to = DELEGATION.exec(code ?? '')?.[1]
  if (to) return { kind: 'delegated', to: getAddress(`0x${to}`), sent }
  if (code && code !== '0x') return { kind: 'contract' }
  return sent === 0 && balance === 0n ? { kind: 'unused' } : { kind: 'wallet', sent }
}

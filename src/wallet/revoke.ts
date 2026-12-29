import { encodeFunctionData, erc20Abi, type Address, type Hex, type PublicClient } from 'viem'
import { PERMIT2, permit2Abi, rightIn, rightQuestion, type Approval } from './approvals.ts'
import { askMany } from './calls.ts'
import { type Provider } from './provider.ts'
import { sendAndWait } from './sendAndWait.ts'

export type { Provider }

/** The only transaction that this arm makes. It sets a right to zero. */
export const revokeCall = ({ token, spender, via }: Approval): { to: Address; data: Hex } =>
  via === 'token'
    ? { to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, 0n] }) }
    : {
        to: PERMIT2,
        data: encodeFunctionData({ abi: permit2Abi, functionName: 'lockdown', args: [[{ token, spender }]] }),
      }

/** Says `revoked` only after the chain shows that the right is gone. Never throws. */
export async function revoke(
  wallet: Provider,
  client: PublicClient,
  owner: Address,
  approval: Approval,
): Promise<'revoked' | 'refused' | 'wrong-wallet' | 'failed'> {
  const sent = await sendAndWait(wallet, client, owner, revokeCall(approval))
  if (sent.state === 'refused' || sent.state === 'wrong-wallet') return sent.state
  if (sent.state !== 'done') return 'failed'
  try {
    const [answer] = await askMany(client, [
      rightQuestion(owner, approval.token, approval.spender, approval.via),
    ])
    return rightIn(answer, approval.via) === 0n ? 'revoked' : 'failed'
  } catch {
    return 'failed'
  }
}

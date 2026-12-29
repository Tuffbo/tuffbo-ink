import { keccak256, type Hex, type PublicClient } from 'viem'

/** The node surely did not take the transaction. After any other error it may still be included. */
const REJECTED =
  /insufficient funds|intrinsic gas|fee cap|max fee per gas|exceeds block gas|invalid (sender|signature|chain)|underpriced/i

/**
 * Sends a signed transaction. If the answer gets lost, it still returns the number of the
 * transaction, so that the caller waits for it. Calling it "failed" would invite a second payment.
 */
export async function broadcast(client: PublicClient, serializedTransaction: Hex): Promise<Hex> {
  try {
    await client.sendRawTransaction({ serializedTransaction })
  } catch (error) {
    if (REJECTED.test(String((error as { details?: string }).details ?? '') + String(error))) throw error
  }
  return keccak256(serializedTransaction)
}

const REMEMBER_MS = 30 * 60_000

type Order<Answer> = { request: string; at: number; answer: Promise<Answer> }

/**
 * Remembers the answer to every signed payment, so that a buyer who lost the connection and asks again
 * gets the same answer and does not pay twice.
 */
export function openOrders<Answer extends { status: number }>({
  most,
  isPending,
  onForget,
}: {
  most: number
  /** The payment was sent, but its result is not known yet. */
  isPending(answer: Answer): boolean
  onForget(payment: string): void
}) {
  const orders = new Map<string, Order<Answer>>()

  const forgetOld = () => {
    const oldest = Date.now() - REMEMBER_MS
    for (const [payment, { at }] of orders) {
      if (at > oldest && orders.size <= most) break
      orders.delete(payment)
      onForget(payment)
    }
  }

  /** Returns null if this payment already belongs to another request. `work` gets the earlier answer, if there is one. */
  return async (
    payment: string,
    request: string,
    work: (earlier?: Promise<Answer>) => Promise<Answer>,
  ): Promise<Answer | null> => {
    forgetOld()
    const earlier = orders.get(payment)
    if (earlier && earlier.request !== request) return null
    const answer = work(earlier?.answer)
    orders.set(payment, { request, at: earlier?.at ?? Date.now(), answer })
    const result = await answer
    // Without a charge the payment is still good, so the buyer may try again.
    const isFree = result.status !== 200 && !isPending(result)
    if (isFree && orders.get(payment)?.answer === answer) orders.delete(payment)
    return result
  }
}

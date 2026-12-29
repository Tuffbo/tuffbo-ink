/**
 * Asks our server whether trading is on. Only a clear yes counts, so trading also stops when the
 * server is down. It protects only trades on this website and can not move or lock money.
 */
export async function isTradingOpen(fetchFn: typeof fetch = fetch, timeoutMs = 5_000): Promise<boolean> {
  try {
    const res = await fetchFn('/trading', { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) })
    return res.ok && ((await res.json()) as { open?: unknown } | null)?.open === true
  } catch {
    return false
  }
}

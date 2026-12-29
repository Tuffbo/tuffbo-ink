/** All messages of an error, from the outside to its cause. The kit packs the useful one at the bottom. */
export function reasonOf(error: unknown): string {
  const parts: string[] = []
  for (let e = error; e && parts.length < 5; e = (e as { cause?: unknown }).cause)
    parts.push(e instanceof Error ? e.message : String(e))
  return parts.join(' <- ')
}

/** Leaves the reason in the console of the browser. The page itself only says what the chain shows. */
export const tell = (what: string, error: unknown): void =>
  console.warn(`Ghost Trade: ${what}: ${reasonOf(error)}`)

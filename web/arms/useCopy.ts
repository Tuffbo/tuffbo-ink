import { useState } from 'react'

/** Copies text. `copied` says how it went, because a browser may refuse. */
export function useCopy() {
  const [copied, setCopied] = useState<'yes' | 'no'>()
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied('yes')
    } catch {
      setCopied('no')
    }
  }
  return { copied, copy, reset: () => setCopied(undefined) }
}

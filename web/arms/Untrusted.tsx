/** Text from a chain, a message, or another person. Shown as plain text, without control characters, and cut to a limit. */
export function Untrusted({ text, max = 64 }: { text: string; max?: number }) {
  const clean = [...text.replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').trim()]
  return (
    <bdi className="untrusted">
      {clean.length > max ? `${clean.slice(0, max).join('')}…` : clean.join('')}
    </bdi>
  )
}

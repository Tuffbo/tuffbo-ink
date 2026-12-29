import { parseUnits } from 'viem'

/** Reads an amount that a person typed. A comma is refused, because it means a thousand in one country and a tenth in another. */
export function readAmount(text: string, decimals: number): bigint | 'comma' | 'too-fine' | null {
  const typed = text.trim()
  if (typed.includes(',')) return 'comma'
  if (!/^(\d{1,30}(\.\d*)?|\.\d+)$/.test(typed)) return null
  if ((typed.split('.')[1] ?? '').replace(/0+$/, '').length > decimals) return 'too-fine'
  return parseUnits(typed as `${number}`, decimals)
}

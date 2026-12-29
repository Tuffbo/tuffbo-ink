import { formatUnits } from 'viem'

/** An amount for people, always with a point and never with a comma, because a comma means different things in different countries. */
export function money(amount: bigint, decimals = 6): string {
  const [whole, part = ''] = formatUnits(amount, decimals).split('.')
  return `${whole}.${part.padEnd(2, '0')}`
}

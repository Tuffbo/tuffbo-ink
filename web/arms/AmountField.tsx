import type { ReactNode } from 'react'
import { DOLLARS, type Dollar } from '../../src/pay/dollars.ts'
import { PAY } from '../copy.ts'

/** An amount with the dollar it is meant in. */
export function AmountField({
  amount,
  dollar,
  onAmount,
  onDollar,
}: {
  amount: string
  dollar: Dollar
  onAmount(amount: string): void
  onDollar(dollar: Dollar): void
}): ReactNode {
  return (
    <div className="amount">
      <label>
        {PAY.amount}
        <input
          value={amount}
          onChange={(e) => onAmount(e.target.value)}
          inputMode="decimal"
          autoComplete="off"
          placeholder="25.00"
          required
        />
      </label>
      <label>
        {PAY.dollar}
        <select
          value={dollar.symbol}
          onChange={(e) => onDollar(DOLLARS.find((d) => d.symbol === e.target.value)!)}
        >
          {DOLLARS.map(({ symbol }) => (
            <option key={symbol}>{symbol}</option>
          ))}
        </select>
      </label>
    </div>
  )
}

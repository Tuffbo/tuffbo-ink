import type { Address } from 'viem'

/** $TUFF on Ink. Everything that shows or checks the address of our token takes it from here. */
export const OUR_TOKEN: Address = '0x5B2b5fF510b7A72aCB8ecDdB5037D9Fcbb0DDe08'

const whole = (tokens: bigint) => tokens * 10n ** 18n
/** What a wallet has to hold for Night Watch, and for more wallets on top of it. The token has 18 decimals. */
export const HOLD = { watch: whole(100_000n), more: whole(500_000n) } as const
export const MORE_WALLETS = 5
/** Checks that the programs of one holder can ask for. */
export const API_CHECKS_A_DAY = 100

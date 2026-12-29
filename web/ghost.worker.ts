import { startKit, type Kit, type Modules, type Started } from '../src/ghost/kit.ts'
import { readGhostFile } from '../src/ghost/railgunFile.ts'
import type { Keys } from '../src/shadow/oneTime.ts'
import { serve, type Side } from './beside.ts'
import { proofFiles } from './proofFiles.ts'
import { findOurs } from './trial.ts'

let started: Started, kit: Kit

/** The whole private engine. It needs seconds of pure computing, which would freeze the page, above all on a phone. */
serve(self as unknown as Side, {
  /** Loads the private part and reads the history, which needs no keys. */
  async start(node: string) {
    const [res, wallet, shared, engine, snarkjs, memdown] = await Promise.all([
      fetch('/ghost/week', { cache: 'no-store' }),
      import('@railgun-community/wallet'),
      import('@railgun-community/shared-models'),
      import('@railgun-community/engine'),
      import('snarkjs'),
      import('memdown'),
    ])
    if (!res.ok) throw new Error('the history is not ready')
    const file = readGhostFile(await res.json()),
      modules: Modules = { wallet, shared, engine, snarkjs, memdown: (memdown as any).default ?? memdown }
    started = await startKit(modules, { file, node, files: proofFiles(), find: findOurs })
    const { tree, from, head, crowd } = file
    return { tree, from, head, crowd }
  },
  async open(keys: Keys) {
    kit = await started.open(keys)
    return { address: kit.address, adapt: kit.adapt }
  },
  balance: (news: (all: bigint) => void) => kit.balance(news),
  putIn: (...given: Parameters<Kit['putIn']>) => kit.putIn(given[0]),
  quote: (...[amount, to, offers, gasPrice]: Parameters<Kit['quote']>) =>
    kit.quote(amount, to, offers, gasPrice),
  prove: (...[quote, offer]: Parameters<Kit['prove']>) => kit.prove(quote, offer),
  takeBack: (...[amount, owner, gasPrice]: Parameters<Kit['takeBack']>) =>
    kit.takeBack(amount, owner, gasPrice),
  lastDeposit: () => kit.lastDeposit(),
})

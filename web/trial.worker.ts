import init, { scalarMultiply } from '@railgun-community/curve25519-scalarmult-wasm'
import { isOurs, type Riddle } from '../src/ghost/trial.ts'

// The types describe the package for Node, where nothing has to be loaded first.
const ready = (init as unknown as () => Promise<unknown>)()
self.onmessage = async ({ data }: MessageEvent<{ scalar: Uint8Array; riddles: Riddle[] }>) => {
  try {
    await ready
    self.postMessage(data.riddles.map((r) => isOurs(r, data.scalar, scalarMultiply)))
  } catch {
    self.postMessage(null)
  }
}

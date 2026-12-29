import { proofFiles } from '../../web/proofFiles.ts'

/** The store of a browser: it keeps bytes and headers, and forgets whether something was text. */
function browserStore() {
  const kept = new Map<string, Response>()
  vi.stubGlobal('caches', {
    open: async () => ({
      match: async (at: string) => kept.get(at)?.clone(),
      put: async (at: string, answer: Response) => void kept.set(at, answer),
    }),
  })
}
afterEach(() => vi.unstubAllGlobals())

test('a proof file comes back in a later visit as it was given: text as text, bytes as bytes', async () => {
  browserStore()
  const first = proofFiles()
  await first.set('v/vkey.json', '{"protocol":"groth16"}')
  await first.set('v/zkey', new Uint8Array([1, 2, 3]))
  const later = proofFiles()
  expect(await later.get('v/vkey.json')).toBe('{"protocol":"groth16"}')
  expect(await later.get('v/zkey')).toEqual(new Uint8Array([1, 2, 3]))
  expect(await later.get('v/other')).toBeNull()
})

import { agreed, openBlocked } from '../src/server/railgunSource.ts'

const node = (answer: unknown) => ({ answer }) as never,
  work = async (n: any) => {
    if (n.answer === 'dead') throw new Error('x')
    return n.answer as string
  },
  same = (x: string) => x
test('an answer counts only when two different nodes give it', async () => {
  expect(await agreed([node('a'), node('a')], work, same, 1)).toBe('a')
  expect(await agreed([node('lie'), node('dead'), node('a'), node('a')], work, same, 1)).toBe('a')
})
test('one node alone, also when asked twice, is not enough', async () => {
  await expect(agreed([node('a'), node('dead')], work, same, 1)).rejects.toThrow('no two nodes')
  await expect(agreed([node('a'), node('b')], work, same, 1)).rejects.toThrow('no two nodes')
})
test('the list of blocked deposits is read in pages, and a missing answer is never an empty list', async () => {
  const pages = [[{ commitmentHash: '0x0b' }], []],
    answers = (body: unknown) => (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch
  expect([
    ...(await openBlocked(
      'k',
      (async () => new Response(JSON.stringify({ result: pages.shift() }))) as unknown as typeof fetch,
    )()),
  ]).toEqual(['b'.padStart(64, '0')])
  await expect(openBlocked('k', answers({ error: 'x' }))()).rejects.toThrow()
  await expect(openBlocked('k', answers({ result: [{}] }))()).rejects.toThrow()
})

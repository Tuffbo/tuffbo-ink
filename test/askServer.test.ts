import { askServer } from '../web/askServer.ts'

afterEach(() => vi.unstubAllGlobals())
const answers = (...list: Response[]) => {
  const fetchFn = vi.fn(async () => list.shift()!)
  vi.stubGlobal('fetch', fetchFn)
  return fetchFn
}
const later = () => new Response('{}', { status: 503, headers: { 'retry-after': '3' } })

test('asks again while a new server takes over', async () => {
  const asked = answers(later(), later(), new Response('ok'))
  expect(await (await askServer('/guard', {}, 1)).text()).toBe('ok')
  expect(asked).toHaveBeenCalledTimes(3)
})
test('a service that is closed is not asked again, and a long break ends', async () => {
  const closed = answers(new Response('{}', { status: 503 }), new Response('ok'))
  expect((await askServer('/guard', {}, 1)).status).toBe(503)
  expect(closed).toHaveBeenCalledTimes(1)
  const long = answers(...Array.from({ length: 20 }, later))
  expect((await askServer('/guard', {}, 1)).status).toBe(503)
  expect(long).toHaveBeenCalledTimes(8)
})

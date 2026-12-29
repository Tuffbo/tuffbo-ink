import { limitWaits, within } from '../src/ghost/within.ts'

test('an answer in time passes through, and silence ends in an error', async () => {
  await expect(within(50, Promise.resolve(7))).resolves.toBe(7)
  await expect(within(20, new Promise(() => {}))).rejects.toThrow('no answer')
})
test('every request of a server gets the limit, and keeps its own object', async () => {
  class Server {
    name = 'list'
    async ask(x: number) {
      return this.name + x
    }
    silent() {
      return new Promise(() => {})
    }
    plain() {
      return true
    }
  }
  const server = limitWaits(new Server(), 20)
  await expect(server.ask(1)).resolves.toBe('list1')
  await expect(server.silent()).rejects.toThrow('no answer')
  expect(server.plain()).toBe(true)
})

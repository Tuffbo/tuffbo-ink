import { mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openDuty } from '../src/server/duty.ts'

const FAST = { beatMs: 10, deadMs: 200 }
const newFolder = () => mkdtempSync('.scratch/tmp-duty-')
const soon = async (check: () => boolean) => {
  for (let i = 0; i < 300 && !check(); i++) await new Promise((r) => setTimeout(r, 5))
  expect(check()).toBe(true)
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
function server(folder: string, id: string, endMs = 0) {
  const log: string[] = []
  const duty = openDuty({
    folder,
    id,
    ...FAST,
    begin: () => {
      log.push('begin')
      return async () => {
        log.push('ending')
        await wait(endMs)
        log.push('ended')
      }
    },
  })
  return { duty, log }
}

test('a server alone starts at once', async () => {
  const { duty, log } = server(newFolder(), 'a')
  expect(duty.isAlone).toBe(true)
  await soon(() => duty.isOn())
  expect(log).toEqual(['begin'])
  await duty.close()
  expect(log).toEqual(['begin', 'ending', 'ended'])
})

test('a new server waits, asks, and begins only after the old one has ended', async () => {
  const folder = newFolder(),
    old = server(folder, 'old', 60)
  await soon(() => old.duty.isOn())
  const next = server(folder, 'next')
  expect(next.duty.isAlone).toBe(false)
  await wait(60)
  // It is still warming up, so the old one keeps working.
  expect([old.duty.isOn(), next.duty.isOn()]).toEqual([true, false])
  next.duty.ask()
  await soon(() => old.log.includes('ending'))
  expect(next.log).toEqual([])
  await soon(() => next.duty.isOn())
  expect(old.log).toEqual(['begin', 'ending', 'ended'])
  expect(old.duty.isOn()).toBe(false)
  // The old one does not ask for it back.
  await wait(80)
  expect([old.duty.isOn(), next.duty.isOn()]).toEqual([false, true])
  await Promise.all([old.duty.close(), next.duty.close()])
})

test('when the new server disappears, the old one takes the work back', async () => {
  const folder = newFolder(),
    old = server(folder, 'old')
  await soon(() => old.duty.isOn())
  const next = server(folder, 'next')
  next.duty.ask()
  await soon(() => next.duty.isOn())
  await next.duty.close()
  await soon(() => old.duty.isOn())
  expect(old.log).toEqual(['begin', 'ending', 'ended', 'begin'])
  await old.duty.close()
})

test('a server that crashed is replaced, and its own restart does not wait', async () => {
  const folder = newFolder(),
    file = join(folder, 'on-duty.json')
  writeFileSync(file, JSON.stringify({ id: 'crashed' }))
  const again = server(folder, 'crashed')
  expect(again.duty.isAlone).toBe(true)
  await soon(() => again.duty.isOn())
  await again.duty.close()
  writeFileSync(file, JSON.stringify({ id: 'dead' }))
  const long = new Date(Date.now() - 60_000)
  utimesSync(file, long, long)
  const other = server(folder, 'other')
  expect(other.duty.isAlone).toBe(true)
  await soon(() => other.duty.isOn())
  expect(readFileSync(file, 'utf8')).toContain('other')
  await other.duty.close()
})

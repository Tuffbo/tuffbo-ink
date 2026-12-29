import type { IncomingMessage } from 'node:http'
import { visitorOf } from '../src/server/visitor.ts'

const from = (remoteAddress: string, forwarded?: string) =>
  ({
    headers: forwarded ? { 'x-forwarded-for': forwarded } : {},
    socket: { remoteAddress },
  }) as unknown as IncomingMessage
test.each([
  ['2001:db8:1:2:aaaa::1', '2001:db8:1:2'],
  ['2001:0db8:1:2::9', '2001:db8:1:2'],
  ['2001:db8::1', '2001:db8:0:0'],
  ['::ffff:192.0.2.7', '192.0.2.7'],
])('%s counts as %s', (address, visitor) => {
  expect(visitorOf(from(address), false)).toBe(visitor)
})
test('a visitor can not choose its own address', () => {
  expect(visitorOf(from('192.0.2.7', '198.51.100.1'), false)).toBe('192.0.2.7')
})
test('behind our proxy, only the last address counts', () => {
  expect(visitorOf(from('127.0.0.1', '203.0.113.9, 198.51.100.2'), true)).toBe('198.51.100.2')
})

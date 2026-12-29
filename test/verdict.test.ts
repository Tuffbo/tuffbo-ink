import { aggregate, type CheckId, type Finding } from '../src/bite/types.ts'

const f = (status: Finding['status'], check: CheckId = 'sell'): Finding => ({ check, status, evidence: 'x' })

test('one danger outweighs everything', () => {
  expect(aggregate([f('clear'), f('unknown'), f('danger')])).toBe('danger')
})
test('unknown never counts as clean', () => {
  expect(aggregate([f('clear'), f('unknown')])).toBe('cannot-check')
})
test('everything is clear', () => {
  expect(aggregate([f('clear'), f('clear', 'theft'), f('clear', 'impostor')])).toBe('no-danger-found')
})
test('no checks means cannot-check', () => {
  expect(aggregate([])).toBe('cannot-check')
})
test('a missing check does not count as clean', () => {
  expect(aggregate([f('clear', 'sell')])).toBe('cannot-check')
  expect(aggregate([f('clear', 'sell'), f('clear', 'theft')])).toBe('cannot-check')
})

import { reasonOf } from '../src/ghost/reason.ts'

test('the reason names every cause, also when it is not an error', () => {
  const error = new Error('outside', { cause: new Error('inside', { cause: 'plain words' }) })
  expect(reasonOf(error)).toBe('outside <- inside <- plain words')
  expect(reasonOf(undefined)).toBe('')
})

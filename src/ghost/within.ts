/** Fails if there is no answer in time. */
export function within<T>(ms: number, answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const silence = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error('no answer')), ms)
  })
  return Promise.race([answer, silence]).finally(() => clearTimeout(timer))
}

/** The same object, but none of its requests can wait longer than this. */
export const limitWaits = <T extends object>(server: T, ms: number): T =>
  new Proxy(server, {
    get(target, name) {
      const part = Reflect.get(target, name, target)
      if (typeof part !== 'function') return part
      return (...given: unknown[]) => {
        const answer = part.apply(target, given)
        return answer instanceof Promise ? within(ms, answer) : answer
      }
    },
  })

/** One end of the line between a page and its worker. */
export type Side = {
  onmessage: ((event: { data: any }) => void) | null
  postMessage(data: unknown): void
}
type News = (news: any) => void
type Handlers = Record<string, (...given: any[]) => unknown>

/** The worker's end. Each handler gets what the page gave, and then a function that sends news before the answer. */
export function serve(side: Side, handlers: Handlers): void {
  side.onmessage = async ({ data: { id, name, given } }) => {
    try {
      if (!Object.hasOwn(handlers, name)) throw new Error(`nobody answers ${name}`)
      const answer = await handlers[name]!(...given, (news: unknown) => side.postMessage({ id, news }))
      side.postMessage({ id, answer })
    } catch (error) {
      side.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
    }
  }
}

/** The page's end. When the worker ends or breaks, every open question fails, so nobody waits for nothing. */
export function caller(worker: Worker) {
  type Open = { done: (answer: any) => void; fail: (error: Error) => void; news?: News }
  const open = new Map<number, Open>()
  let last = 0,
    over: Error | undefined
  const stop = (why: string) => {
    if (over) return
    over = new Error(why)
    worker.terminate()
    for (const { fail } of open.values()) fail(over)
    open.clear()
  }
  worker.onerror = () => stop('the worker broke')
  worker.onmessage = ({ data }) => {
    const question = open.get(data.id)
    if (!question) return
    if ('news' in data) return question.news?.(data.news)
    open.delete(data.id)
    if ('error' in data) question.fail(new Error(data.error))
    else question.done(data.answer)
  }
  return {
    ask: <T>(name: string, given: unknown[] = [], news?: News) =>
      new Promise<T>((done, fail) => {
        if (over) return fail(over)
        const id = ++last
        worker.postMessage({ id, name, given })
        open.set(id, { done, fail, news })
      }),
    end: () => stop('the worker was ended'),
  }
}

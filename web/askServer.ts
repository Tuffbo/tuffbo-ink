const TRIES = 8,
  PAUSE_MS = 2_000

/** Asks our server. During an update it can say "in a moment" for some seconds, so we ask again before anybody sees an error. */
export async function askServer(path: string, init: RequestInit = {}, pauseMs = PAUSE_MS): Promise<Response> {
  for (let i = 1; ; i++) {
    const answer = await fetch(path, { signal: AbortSignal.timeout(30_000), ...init })
    if (answer.status !== 503 || !answer.headers.has('retry-after') || i === TRIES) return answer
    await new Promise((resolve) => setTimeout(resolve, pauseMs))
  }
}

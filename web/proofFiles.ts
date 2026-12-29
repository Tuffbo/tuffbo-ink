import type { Files } from '../src/ghost/kit.ts'

/** The proof files are 9 MB, so the browser keeps them. The kit checks each one against a known hash when it is loaded. */
export function proofFiles(): Files {
  const memory = new Map<string, Uint8Array | string>(),
    box = () => caches.open('octopus-proofs-1').catch(() => null),
    at = (path: string) => `/proofs/${encodeURIComponent(path)}`
  const get = async (path: string) => {
    const known =
      memory.get(path) ??
      (await (await box())?.match(at(path)).then(
        // The browser marks an answer made from a string as text.
        async (r) =>
          r &&
          (r.headers.get('content-type')?.startsWith('text/')
            ? r.text()
            : new Uint8Array(await r.arrayBuffer())),
        () => undefined,
      ))
    if (known) memory.set(path, known)
    return known ?? null
  }
  return {
    get,
    has: async (path) => !!(await get(path)),
    set: async (path, data) => {
      memory.set(path, data)
      await (await box())?.put(at(path), new Response(data as BodyInit)).catch(() => {})
    },
  }
}

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig } from 'vitest/config'

// Temporary files stay in the project folder, because the system drive has little room.
const temporary = join(import.meta.dirname, '.scratch', 'tmp')
mkdirSync(temporary, { recursive: true })
for (const name of ['TMP', 'TEMP', 'TMPDIR']) process.env[name] = temporary

export default defineConfig({
  test: { globals: true, include: ['test/**/*.test.{ts,tsx}'], testTimeout: 30_000, hookTimeout: 30_000 },
})

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Plugin, Rollup } from 'vite'

const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.|-|$)/i

type Package = { name: string; version: string; license: string; source: string; texts: string[] }

/** The folder of the package that a file belongs to, or null for our own files. */
function packageOf(file: string): string | null {
  if (!file.includes('node_modules')) return null
  for (let folder = dirname(file); folder.includes('node_modules'); folder = dirname(folder)) {
    const about = join(folder, 'package.json')
    // Some packages put a second package.json without a name into their inner folders.
    if (existsSync(about) && JSON.parse(readFileSync(about, 'utf8')).version) return folder
  }
  return null
}

function readPackage(folder: string): Package {
  const about = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  const texts = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
    .map(({ name }) => readFileSync(join(folder, name), 'utf8').trim())
  const { name, version, license, repository } = about
  return {
    name,
    version,
    license: license?.type ?? license ?? 'see the text below',
    source: repository?.url ?? repository ?? `https://www.npmjs.com/package/${name}`,
    texts,
  }
}

/** Writes `licenses.txt`: every package whose code is really in the website, with its license. */
export function licenses(): { collect: Plugin; write: Plugin } {
  const folders = new Set<string>()
  const add = (bundle: Rollup.OutputBundle) => {
    for (const part of Object.values(bundle)) {
      const files = part.type === 'chunk' ? part.moduleIds : part.originalFileNames
      for (const file of files) {
        const folder = packageOf(file.replace(/^\0+/, '').split('?')[0]!)
        if (folder) folders.add(folder)
      }
    }
  }
  /** For the workers. They are finished before the page that starts them. */
  const collect: Plugin = {
    name: 'licenses-of-workers',
    apply: 'build',
    generateBundle: (_, bundle) => add(bundle),
  }
  const write: Plugin = {
    name: 'licenses',
    apply: 'build',
    generateBundle(_, bundle) {
      add(bundle)
      const packages = [...folders].map(readPackage).sort((a, b) => a.name.localeCompare(b.name))
      const list = packages.map(({ name, version, license, source, texts }) =>
        [`${name} ${version}`, `License: ${license}`, `Source: ${source}`, ...texts].join('\n\n'),
      )
      const intro = `Tuffbo uses the work of other people. These ${packages.length} packages are part of the website.`
      this.emitFile({
        type: 'asset',
        fileName: 'licenses.txt',
        source: [intro, ...list].join(`\n\n${'-'.repeat(72)}\n\n`) + '\n',
      })
    },
  }
  return { collect, write }
}

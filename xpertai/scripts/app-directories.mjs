import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Prepack scripts select an application by directory name, independent of its group.
export function appDirectories() {
  const directories = new Map()
  for (const group of ['apps', 'artifacts']) {
    const root = fileURLToPath(new URL(`../${group}/`, import.meta.url))
    for (const name of readdirSync(root).sort()) {
      const directory = join(root, name)
      if (!existsSync(join(directory, 'package.json'))) continue
      if (directories.has(name)) throw new Error(`Ambiguous application directory: ${name}`)
      directories.set(name, directory)
    }
  }
  return directories
}

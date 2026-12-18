import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const source = join(root, 'src/remote/opentv.html')
const destination = join(root, 'dist/remote/opentv.html')
const templateSource = join(root, 'src/opentv-assistant.yaml')
const templateDestination = join(root, 'dist/opentv-assistant.yaml')
const check = process.argv.includes('--check')

const html = await readFile(source, 'utf8')
const template = await readFile(templateSource, 'utf8')
if (!html.includes('OpenTV Studio') || !html.includes('xpert.view.action')) {
  throw new Error('The remote entry is missing the OpenTV smoke-test surface')
}

if (check) {
  const [builtHtml, builtTemplate] = await Promise.all([
    readFile(destination, 'utf8'),
    readFile(templateDestination, 'utf8')
  ])
  if (builtHtml !== html) throw new Error('Remote HTML is stale; run build')
  if (builtTemplate !== template) throw new Error('Assistant template output is stale; run build')
  console.log('OpenTV remote entry and Assistant template match source')
} else {
  await mkdir(dirname(destination), { recursive: true })
  await writeFile(destination, html)
  await writeFile(templateDestination, template)
  console.log(`Built OpenTV remote entry (${Buffer.byteLength(html)} bytes)`)
}

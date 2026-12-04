import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'

const require = createRequire(new URL('../package.json', import.meta.url))
await build({
  entryPoints: ['remote/settings.tsx', 'remote/results.tsx'],
  outdir: 'dist/remote',
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  jsx: 'automatic',
  minify: true,
  legalComments: 'none',
  // Shared workspace components must use the same React dispatcher as this view's renderer.
  alias: {
    react: dirname(require.resolve('react/package.json')),
    'react-dom': dirname(require.resolve('react-dom/package.json')),
  },
  define: { 'process.env.NODE_ENV': '"production"' },
})

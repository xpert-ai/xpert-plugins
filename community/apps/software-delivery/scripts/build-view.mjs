import { build } from 'esbuild'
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
  define: { 'process.env.NODE_ENV': '"production"' },
})

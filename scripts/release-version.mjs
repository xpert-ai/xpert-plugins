import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';

const cwd = process.cwd();
const require = createRequire(join(cwd, 'package.json'));
const cli = require.resolve('@changesets/cli/bin.js');
const { getPackages } = createRequire(cli)('@manypkg/get-packages');
const before = await getPackages(cwd);
const versions = new Map(before.packages.map((pkg) => [pkg.dir, pkg.packageJson.version]));

execFileSync(process.execPath, [cli, 'version'], { cwd, stdio: 'inherit' });

// Each workspace uses its own Changesets installation and configuration.
const after = await getPackages(cwd);
// Bundle metadata is shipped alongside package.json and must advance in the
// same version PR, before build/prepack validates the distribution.
const changedManifests = new Set();
for (const pkg of after.packages) {
  const manifestPath = join(pkg.dir, '.xpertai-plugin/plugin.json');
  if (!existsSync(manifestPath)) continue;
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (manifest.name !== pkg.packageJson.name) {
    throw new Error(`Plugin bundle name does not match package.json: ${manifestPath}`);
  }
  if (manifest.version === pkg.packageJson.version) continue;
  manifest.version = pkg.packageJson.version;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  changedManifests.add(manifestPath);
}
// Include shared packages outside the workspace without staging unrelated files.
const paths = after.packages.flatMap((pkg) => {
  const path = relative(cwd, pkg.dir);
  const outside = path === '..' || path.startsWith('../') || isAbsolute(path);
  if (!outside) return [];
  const changedVersion = versions.get(pkg.dir) !== pkg.packageJson.version;
  const manifestPath = join(pkg.dir, '.xpertai-plugin/plugin.json');
  return [
    ...(changedVersion ? [join(pkg.dir, 'package.json'), join(pkg.dir, 'CHANGELOG.md')] : []),
    ...(changedManifests.has(manifestPath) ? [manifestPath] : []),
  ].filter(existsSync);
});
if (paths.length > 0) execFileSync('git', ['add', '--', ...paths], { cwd, stdio: 'inherit' });

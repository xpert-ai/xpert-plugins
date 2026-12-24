import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// Run from the workspace so each CI matrix entry tests its own installed CLI.
const workspace = process.cwd();
const script = fileURLToPath(new URL('./release-version.mjs', import.meta.url));
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const put = async (root, path, value) => {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
};

async function fixture(run) {
  const root = await mkdtemp(join(tmpdir(), 'plugin-bundle-version-'));
  try {
    const config = await readJson(join(workspace, '.changeset/config.json'));
    await put(root, '.changeset/config.json', { ...config, ignore: [], changelog: false });
    await put(root, 'package.json', { name: 'release-fixture', private: true, version: '1.0.0' });
    await put(root, 'pnpm-workspace.yaml', 'packages:\n  - packages/*\n');
    await symlink(join(workspace, 'node_modules'), join(root, 'node_modules'), 'dir');
    for (const [name, isPrivate] of [['factory', true], ['role', false], ['unchanged', false]]) {
      await put(root, `packages/${name}/package.json`, {
        name: `@fixture/${name}`, version: '1.0.0', private: isPrivate,
      });
      await put(root, `packages/${name}/.xpertai-plugin/plugin.json`, {
        name: `@fixture/${name}`, version: '1.0.0', description: 'Preserve authored metadata',
      });
    }
    await put(root, '.changeset/bump.md', '---\n"@fixture/factory": patch\n"@fixture/role": minor\n---\n\nRelease plugins.\n');
    const version = () => spawnSync(process.execPath, [script], {
      cwd: root, encoding: 'utf8', timeout: 30000,
    });
    await run(root, version);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('release versions synchronize private and public bundles and repair existing drift', async () => {
  await fixture(async (root, version) => {
    const unchangedPath = join(root, 'packages/unchanged/.xpertai-plugin/plugin.json');
    const unchanged = await readJson(unchangedPath);
    await writeFile(unchangedPath, JSON.stringify({ ...unchanged, version: '0.9.0' }));
    const result = version();
    assert.equal(result.status, 0, result.stderr + result.stdout);
    for (const [name, expected] of [['factory', '1.0.1'], ['role', '1.1.0'], ['unchanged', '1.0.0']]) {
      const pkg = await readJson(join(root, `packages/${name}/package.json`));
      const bundle = await readJson(join(root, `packages/${name}/.xpertai-plugin/plugin.json`));
      assert.equal(pkg.version, expected);
      assert.deepEqual(bundle, { name: pkg.name, version: expected, description: 'Preserve authored metadata' });
    }
    await assert.rejects(readFile(join(root, '.changeset/bump.md')), { code: 'ENOENT' });
    const before = await readFile(unchangedPath, 'utf8');
    const repeated = version();
    assert.equal(repeated.status, 0, repeated.stderr + repeated.stdout);
    assert.equal(await readFile(unchangedPath, 'utf8'), before);
  });
});

test('release versions reject an unrelated bundle identity instead of overwriting it', async () => {
  await fixture(async (root, version) => {
    const path = join(root, 'packages/factory/.xpertai-plugin/plugin.json');
    const bundle = { name: '@fixture/wrong-plugin', version: '1.0.0' };
    await writeFile(path, JSON.stringify(bundle));
    const result = version();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Plugin bundle name does not match package.json/);
    assert.deepEqual(await readJson(path), bundle);
  });
});

import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const workspaces = ['xpertai', 'community'];
const pending = workspaces.filter((workspace) =>
  readdirSync(join(root, workspace, '.changeset'), { withFileTypes: true })
    .some((entry) => entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'README.md'),
);

if (process.argv[2] === '--plan') {
  for (const workspace of workspaces) console.log(`${workspace}=${pending.includes(workspace)}`);
  console.log(`any=${pending.length > 0}`);
} else {
  for (const workspace of pending) {
    execFileSync('pnpm', ['run', 'release:version'], { cwd: join(root, workspace), stdio: 'inherit' });
  }
  if (pending.length > 0) {
    // The official version command also stages shared packages outside its workspace.
    execFileSync('git', ['add', '--', ...pending], { cwd: root, stdio: 'inherit' });
  }
}

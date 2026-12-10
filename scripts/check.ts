import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

function run(command: string, args: string[]) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '--noEmit']);
const suites = readdirSync(join(root, 'tests')).filter(name => name.endsWith('.test.ts'));
run(process.execPath, ['--test', ...suites.map(name => join('tests', name))]);
for (const args of [['diff', '--check'], ['diff', '--cached', '--check'], ['show', '--format=', '--check', 'HEAD']]) {
  run('git', ['-c', 'safe.directory=' + root, ...args]);
}

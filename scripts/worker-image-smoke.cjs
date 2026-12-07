#!/usr/bin/env node

// Exercise the actual image without network, credentials, persistent volumes, or
// model requests. Keep the same privilege restrictions as compose.worker.yml.
const { spawnSync } = require('node:child_process');
const image = process.argv[2];
const existingLayout = process.argv[3] === '--existing-layout';
if (!image || image.startsWith('-') || process.argv.length > 4 || (process.argv[3] && !existingLayout)) {
  console.error('Usage: node scripts/worker-image-smoke.cjs IMAGE [--existing-layout]');
  process.exit(1);
}
function run(command) {
  // Existing private workers can use /opt/hapla, a root-owned workspace and an
  // entrypoint that requires their mounted account. Test their actual image as
  // an unprivileged user in disposable state, without that entrypoint or mounts.
  const layout = existingLayout ? ['--user', '1000:1000', '--entrypoint', '', '--workdir', '/tmp',
    '-e', 'HOME=/tmp/hapla-smoke', '-e', 'HAPLA_HOME_DIR=/tmp/hapla-smoke/.hapla',
    '-e', 'CODEX_HOME=/tmp/hapla-smoke/.codex', '-e', 'CLAUDE_CONFIG_DIR=/tmp/hapla-smoke/.claude',
    '-e', 'HAPLA_WORKSPACE_ROOT=/tmp/hapla-smoke/workspace'] : [];
  const result = spawnSync('docker', ['run', '--rm', '--network', 'none', '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges:true', ...layout, image, ...command], { stdio: 'inherit', timeout: 30_000 });
  if (result.error || result.status !== 0) throw new Error(`Worker image smoke failed${result.error ? `: ${result.error.message}` : ''}`);
}
try {
  run(['hapla', 'auth', '--help']);
  run(['codex', '--version']);
  run(['node', '-e', `
    const fs = require('node:fs');
    const assert = require('node:assert/strict');
    assert.equal(process.getuid(), 1000);
    const directories = ${existingLayout ? "[process.env.HAPLA_WORKSPACE_ROOT, process.env.HAPLA_HOME_DIR, process.env.CODEX_HOME, process.env.CLAUDE_CONFIG_DIR]" : "['/workspace', '/home/node/.hapla', '/home/node/.codex', '/home/node/.claude']"};
    for (const directory of directories) {
      ${existingLayout ? 'fs.mkdirSync(directory, { recursive: true });' : ''}
      const file = directory + '/.hapla-smoke';
      fs.writeFileSync(file, 'private image smoke');
      fs.unlinkSync(file);
    }
    const requireFromCli = require('node:module').createRequire(fs.realpathSync('/usr/local/bin/hapla'));
    const terminal = requireFromCli('node-pty').spawn('/bin/sh', ['-c', 'printf HAPLA_PTY_OK'], { cols: 80, rows: 24, cwd: directories[0] });
    let text = '';
    terminal.onData((chunk) => { text += chunk; });
    terminal.onExit(({ exitCode }) => { assert.equal(exitCode, 0); assert.match(text, /HAPLA_PTY_OK/); console.log('Non-root state paths and native PTY passed.'); });
  `]);
} catch (error) { console.error(error.message); process.exitCode = 1; }

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();
const IS_WATCH = process.argv.includes('--watch');
const DEBOUNCE_MS = 20000; // Wait 20s after last edit so batch edits go in one clean deploy
const WATCH_TARGETS = [
  'src',
  'server',
  'public',
  'api',
  'tests',
  'index.html',
  'package.json',
  'vercel.json',
  'render.yaml',
];

let timer = null;
let syncing = false;
let rerunQueued = false;

function run(cmd) {
  return execSync(cmd, { cwd: ROOT, stdio: 'pipe', encoding: 'utf8' }).trim();
}

function runInherit(cmd) {
  execSync(cmd, { cwd: ROOT, stdio: 'inherit' });
}

function syncToGitHub() {
  if (syncing) {
    rerunQueued = true;
    return;
  }
  syncing = true;

  try {
    const status = run('git status --porcelain');
    if (!status) {
      console.log('[auto-push] Working tree is clean — nothing to push.');
      return;
    }

    const changedFiles = status
      .split(/\r?\n/)
      .map((line) => line.trim().split(/\s+/).pop())
      .filter(Boolean);

    console.log(`\n[auto-push] Detected ${changedFiles.length} changed file(s). Verifying build & tests...`);
    runInherit('npm run build');
    runInherit('npm test');

    const summary =
      changedFiles.length <= 3
        ? changedFiles.map((f) => path.basename(f)).join(', ')
        : `${changedFiles.slice(0, 2).map((f) => path.basename(f)).join(', ')} +${changedFiles.length - 2} more`;

    const commitMsg = `Auto-sync: ${summary}`;
    runInherit('git add -A');
    runInherit(`git commit -m ${JSON.stringify(commitMsg)}`);
    runInherit('git push');
    console.log(`[auto-push] Pushed "${commitMsg}" -> Vercel will deploy shortly.\n`);
  } catch (err) {
    console.error(`[auto-push] Stopped before pushing: ${err.message || err}`);
  } finally {
    syncing = false;
    if (rerunQueued) {
      rerunQueued = false;
      scheduleSync();
    }
  }
}

function scheduleSync() {
  if (timer) clearTimeout(timer);
  console.log(`[auto-push] Change detected — will verify & push in ${DEBOUNCE_MS / 1000}s...`);
  timer = setTimeout(() => {
    timer = null;
    syncToGitHub();
  }, DEBOUNCE_MS);
}

if (!IS_WATCH) {
  syncToGitHub();
} else {
  console.log('[auto-push] Watching project files for changes (20s quiet window before build + push)...');
  console.log('[auto-push] Press Ctrl + C to stop.\n');

  for (const target of WATCH_TARGETS) {
    const fullPath = path.join(ROOT, target);
    if (!fs.existsSync(fullPath)) continue;
    const isDir = fs.statSync(fullPath).isDirectory();
    fs.watch(fullPath, { recursive: isDir }, (_eventType, filename) => {
      if (filename && /(^|[\\/])(\.git|node_modules|dist)([\\/]|$)/.test(filename)) {
        return;
      }
      scheduleSync();
    });
  }

  // Also sync any pending changes right away if present
  if (run('git status --porcelain')) {
    syncToGitHub();
  }
}

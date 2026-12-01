import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktopDir = path.join(rootDir, 'desktop');
const desktopNodeModules = path.join(desktopDir, 'node_modules');
const offlineHtml = path.join(rootDir, 'dist-offline', 'EmberduneChronicles.html');
const exeOutput = path.join(desktopDir, 'release', 'Emberdune Chronicles.exe');

function run(cmd, cwd = rootDir) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit' });
}

if (!fs.existsSync(path.join(rootDir, 'node_modules', 'vite-plugin-singlefile'))) {
  run('npm install');
}

run('npm run build:offline');

if (!fs.existsSync(path.join(desktopNodeModules, 'electron-builder'))) {
  console.log('\nInstalling desktop packager dependencies (one-time setup)...');
  run('npm install', desktopDir);
}

run('npm run dist', desktopDir);

console.log('\n==================================================');
console.log('Emberdune Chronicles offline builds are ready!');
console.log(`- Portable Windows .exe : ${exeOutput}`);
console.log(`- Single-file HTML      : ${offlineHtml}`);
console.log('==================================================\n');

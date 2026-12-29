'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { UserError } = require('./errors');
const { download } = require('./download');
const { extract } = require('./zip');
const { readJson, writeJson } = require('./store');

const NEEDED_FREE = 14 * 1024 ** 3;

function isInstalled(p) {
  return readJson(p.installed, {}).complete === true
    && [p.emulator, p.adb, path.join(p.image, 'system.img')].every((f) => fs.existsSync(f));
}

/** Download and unpack every package. Finished packages are skipped when setup is run again. */
async function runSetup({ paths, catalog, fetch, signal, onProgress = () => {}, freeBytes }) {
  const state = readJson(paths.installed, { packages: {} });
  state.packages ||= {};
  fs.mkdirSync(paths.sdk, { recursive: true });
  const stat = fs.statfsSync(paths.root);
  const free = freeBytes ?? stat.bavail * stat.bsize;
  if (free < NEEDED_FREE && Object.keys(state.packages).length === 0) {
    throw new UserError('DISK', `المساحة المتاحة ${(free / 1024 ** 3).toFixed(1)} جيجابايت، والمطلوب 14 جيجابايت على الأقل.`);
  }
  const total = catalog.packages.reduce((n, pkg) => n + pkg.size, 0);
  let before = 0;
  for (const pkg of catalog.packages) {
    const dest = path.join(paths.sdk, ...pkg.dest);
    if (state.packages[pkg.id] !== pkg.sha1 || !fs.existsSync(dest)) {
      const file = await download(pkg, paths.downloads, {
        fetch,
        signal,
        onProgress: (n) => onProgress({ phase: 'download', label: pkg.label, bytes: before + n, total }),
      });
      onProgress({ phase: 'extract', label: pkg.label, ratio: 0 });
      const staging = path.join(paths.root, 'staging');
      fs.rmSync(staging, { recursive: true, force: true });
      try {
        await extract(file, staging, { strip: pkg.strip, signal, onProgress: (ratio) => onProgress({ phase: 'extract', label: pkg.label, ratio }) });
      } catch (err) {
        if (err.code === 'ENOSPC') throw new UserError('DISK', 'المساحة على القرص لا تكفي لفك الملفات.');
        throw err;
      }
      fs.rmSync(dest, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(staging, dest);
      state.packages[pkg.id] = pkg.sha1;
      writeJson(paths.installed, state);
      fs.rmSync(file, { force: true });
    }
    before += pkg.size;
  }
  // The emulator only accepts an SDK folder that contains "platforms".
  fs.mkdirSync(path.join(paths.sdk, 'platforms'), { recursive: true });
  writeJson(paths.installed, { ...state, complete: true });
}

module.exports = { isInstalled, runSetup };

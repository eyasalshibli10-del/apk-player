'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { UserError } = require('./errors');
const { download } = require('./download');
const { extract } = require('./zip');
const { readJson, writeJson } = require('./store');
const { imageDir } = require('./paths');
const { imageId } = require('./catalog');
const { VERSIONS } = require('./versions');

const GB = 1024 ** 3;
const sizeOf = (file) => { try { return fs.statSync(file).size; } catch { return 0; } };

function isInstalled(p, version) {
  const done = readJson(p.installed, {}).packages || {};
  return ['platform-tools', 'emulator', imageId(version)].every((id) => done[id])
    && [p.emulator, p.adb, path.join(imageDir(p, version), 'system.img')].every((f) => fs.existsSync(f));
}

/**
 * Download and unpack what is missing. A package that is already installed is left
 * alone even if Google has a newer build, since replacing it could break saved devices.
 */
async function runSetup({ paths, version, catalog, fetch, signal, onProgress = () => {}, freeBytes }) {
  const state = readJson(paths.installed, { packages: {} });
  state.packages ||= {};
  // The emulator only accepts an SDK folder that contains "platforms".
  fs.mkdirSync(path.join(paths.sdk, 'platforms'), { recursive: true });
  const stat = fs.statfsSync(paths.root);
  const free = freeBytes ?? stat.bavail * stat.bsize;
  const missing = catalog.packages.filter((pkg) => !state.packages[pkg.id] || !fs.existsSync(path.join(paths.sdk, ...pkg.dest)));
  const partial = missing.reduce((n, pkg) => n + sizeOf(path.join(paths.downloads, `${pkg.sha1}.zip`)), 0);
  const emulatorDone = missing.every((pkg) => pkg.id !== 'emulator') ? GB : 0;
  const needed = VERSIONS[version].freeGb * GB - partial - emulatorDone;
  if (missing.length && free < needed) {
    throw new UserError('DISK', `المساحة المتاحة ${(free / GB).toFixed(1)} جيجابايت، والمطلوب ${Math.ceil(needed / GB)} جيجابايت على الأقل لتجهيز ${VERSIONS[version].title}.`);
  }
  const total = missing.reduce((n, pkg) => n + pkg.size, 0);
  let before = 0;
  for (const pkg of missing) {
    const dest = path.join(paths.sdk, ...pkg.dest);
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
    before += pkg.size;
  }
}

module.exports = { isInstalled, runSetup };

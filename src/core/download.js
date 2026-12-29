'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout: sleep } = require('node:timers/promises');
const { UserError } = require('./errors');

const sizeOf = (file) => { try { return fs.statSync(file).size; } catch { return 0; } };

async function sha1(file, signal) {
  const hash = createHash('sha1');
  await pipeline(fs.createReadStream(file), hash, { signal });
  return hash.digest('hex');
}

async function attempt(pkg, part, { fetch, signal, onProgress }) {
  let have = sizeOf(part);
  if (have > pkg.size) { fs.rmSync(part); have = 0; }
  if (have === pkg.size) return;
  const res = await fetch(pkg.url, { signal, headers: have ? { Range: `bytes=${have}-` } : {} });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  // A server that ignores Range sends the whole file with 200: start over.
  const append = have > 0 && res.status === 206;
  let done = append ? have : 0;
  const counter = new Transform({
    transform(chunk, _enc, cb) { done += chunk.length; onProgress(done); cb(null, chunk); },
  });
  await pipeline(res.body, counter, fs.createWriteStream(part, { flags: append ? 'a' : 'w' }), { signal });
  if (sizeOf(part) !== pkg.size) throw new Error('incomplete');
}

/** Download pkg into dir, resuming a partial file, and return its path once its checksum matches. */
async function download(pkg, dir, { fetch, signal, onProgress = () => {}, retries = 5, retryDelay = 2000 }) {
  fs.mkdirSync(dir, { recursive: true });
  const part = path.join(dir, `${pkg.sha1}.zip`);
  let badChecksums = 0;
  let failures = 0;
  for (;;) {
    signal?.throwIfAborted();
    const before = sizeOf(part);
    try {
      await attempt(pkg, part, { fetch, signal, onProgress });
    } catch (err) {
      if (signal?.aborted) throw err;
      if (err.code === 'ENOSPC') throw new UserError('DISK', 'المساحة على القرص لا تكفي لإكمال التنزيل.');
      failures = sizeOf(part) > before ? 1 : failures + 1; // progress resets the count
      if (failures > retries) throw new UserError('NETWORK', 'انقطع التنزيل. إعادة المحاولة تكمل من حيث توقف.');
      await sleep(retryDelay, undefined, { signal });
      continue;
    }
    if ((await sha1(part, signal)) === pkg.sha1) return part;
    fs.rmSync(part, { force: true });
    if (++badChecksums > 1) throw new UserError('CHECKSUM', `ملف «${pkg.label}» وصل تالفًا. يمكن إعادة المحاولة لاحقًا.`);
  }
}

module.exports = { download };

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { pipeline } = require('node:stream/promises');
const yauzl = require('yauzl');

const open = promisify(yauzl.open);

/** Visit entries one at a time. `visit(entry, openStream)` may return false to stop. */
async function eachEntry(file, visit) {
  const zip = await open(file, { lazyEntries: true, autoClose: false });
  const openStream = promisify(zip.openReadStream.bind(zip));
  try {
    await new Promise((resolve, reject) => {
      zip.on('error', reject);
      zip.on('end', resolve);
      zip.on('entry', (entry) => {
        Promise.resolve(visit(entry, () => openStream(entry)))
          .then((go) => (go === false ? resolve() : zip.readEntry()), reject);
      });
      zip.readEntry();
    });
  } finally {
    zip.close();
  }
}

/** Read the named entries into buffers. Missing names are absent from the result. */
async function readEntries(file, names, maxSize = 64 * 1024 * 1024) {
  const wanted = new Set(names);
  const found = new Map();
  await eachEntry(file, async (entry, stream) => {
    if (wanted.has(entry.fileName) && entry.uncompressedSize <= maxSize) {
      const chunks = [];
      for await (const c of await stream()) chunks.push(c);
      found.set(entry.fileName, Buffer.concat(chunks));
    }
    return found.size < wanted.size;
  });
  return found;
}

/** Extract into dest, dropping the leading `strip` folder and refusing paths outside dest. */
async function extract(file, dest, { strip = '', signal, onProgress = () => {} } = {}) {
  const root = path.resolve(dest);
  const total = fs.statSync(file).size;
  let done = 0;
  await eachEntry(file, async (entry, stream) => {
    signal?.throwIfAborted();
    done += entry.compressedSize;
    const name = entry.fileName.startsWith(strip) ? entry.fileName.slice(strip.length) : entry.fileName;
    if (!name) return;
    const target = path.resolve(root, name);
    if (target !== root && !target.startsWith(root + path.sep)) throw new Error(`unsafe path: ${entry.fileName}`);
    if (name.endsWith('/')) { fs.mkdirSync(target, { recursive: true }); return; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const mode = entry.externalFileAttributes >>> 16;
    if ((mode & 0o170000) === 0o120000) {
      const chunks = [];
      for await (const c of await stream()) chunks.push(c);
      const link = Buffer.concat(chunks).toString();
      if (!path.resolve(path.dirname(target), link).startsWith(root + path.sep)) throw new Error(`unsafe link: ${entry.fileName}`);
      fs.symlinkSync(link, target);
    } else {
      await pipeline(await stream(), fs.createWriteStream(target, { mode: mode & 0o111 ? 0o755 : 0o644 }), { signal });
    }
    onProgress(Math.min(1, done / total));
  });
}

module.exports = { readEntries, extract };

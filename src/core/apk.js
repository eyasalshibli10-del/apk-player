'use strict';
const { UserError } = require('./errors');
const { readEntries } = require('./zip');

const ATTR = { label: 0x01010001, icon: 0x01010002, versionName: 0x0101021c };
const REF = 1;
const STRING = 3;

function stringPool(buf, at) {
  const header = buf.readUInt16LE(at + 2);
  const count = buf.readUInt32LE(at + 8);
  const utf8 = (buf.readUInt32LE(at + 16) & 0x100) !== 0;
  const start = at + buf.readUInt32LE(at + 20);
  return (i) => {
    if (i >= count) return undefined;
    let p = start + buf.readUInt32LE(at + header + i * 4);
    if (utf8) {
      p += buf[p] & 0x80 ? 2 : 1; // length in characters, not needed
      let len = buf[p++];
      if (len & 0x80) len = ((len & 0x7f) << 8) | buf[p++];
      return buf.toString('utf8', p, p + len);
    }
    let len = buf.readUInt16LE(p);
    p += 2;
    if (len & 0x8000) { len = ((len & 0x7fff) << 16) | buf.readUInt16LE(p); p += 2; }
    return buf.toString('utf16le', p, p + len * 2);
  };
}

function* chunks(buf, at, end) {
  while (at + 8 <= end) {
    const size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) return;
    yield { type: buf.readUInt16LE(at), header: buf.readUInt16LE(at + 2), at, end: at + size };
    at += size;
  }
}

/** Read the <manifest> and <application> attributes from a compiled AndroidManifest.xml. */
function parseManifest(buf) {
  let str;
  let ids = [];
  const out = {};
  for (const c of chunks(buf, buf.readUInt16LE(2), buf.length)) {
    if (c.type === 0x0001) str = stringPool(buf, c.at);
    else if (c.type === 0x0180) {
      for (let p = c.at + c.header; p < c.end; p += 4) ids.push(buf.readUInt32LE(p));
    } else if (c.type === 0x0102) {
      const body = c.at + c.header;
      const element = str(buf.readUInt32LE(body + 4));
      if (element !== 'manifest' && element !== 'application') continue;
      const first = body + buf.readUInt16LE(body + 8);
      const step = buf.readUInt16LE(body + 10);
      const attrs = {};
      for (let i = 0; i < buf.readUInt16LE(body + 12); i++) {
        const p = first + i * step;
        const nameIndex = buf.readUInt32LE(p + 4);
        const type = buf[p + 15];
        const data = buf.readUInt32LE(p + 16);
        attrs[ids[nameIndex] || str(nameIndex)] = { type, value: type === STRING ? str(data) : data };
      }
      out[element] ||= attrs;
    }
  }
  return out;
}

/** Return lookup(id) -> [{type, value, locale, density}] over a resources.arsc table. */
function parseResources(buf) {
  let str;
  const types = [];
  for (const c of chunks(buf, buf.readUInt16LE(2), buf.length)) {
    if (c.type === 0x0001) str = stringPool(buf, c.at);
    if (c.type !== 0x0200) continue;
    const pkg = buf.readUInt32LE(c.at + 8);
    for (const t of chunks(buf, c.at + c.header, c.end)) {
      if (t.type === 0x0201) types.push({ ...t, pkg, typeId: buf[t.at + 8] });
    }
  }
  const entryOffset = (t, entry) => {
    const flags = buf[t.at + 9];
    const count = buf.readUInt32LE(t.at + 12);
    const table = t.at + t.header;
    if (flags & 1) { // sparse
      for (let i = 0; i < count; i++) {
        if (buf.readUInt16LE(table + i * 4) === entry) return buf.readUInt16LE(table + i * 4 + 2) * 4;
      }
      return -1;
    }
    if (entry >= count) return -1;
    if (flags & 2) { // 16-bit offsets
      const o = buf.readUInt16LE(table + entry * 2);
      return o === 0xffff ? -1 : o * 4;
    }
    const o = buf.readUInt32LE(table + entry * 4);
    return o === 0xffffffff ? -1 : o;
  };
  return (id) => {
    const found = [];
    for (const t of types) {
      if (t.pkg !== id >>> 24 || t.typeId !== ((id >>> 16) & 0xff)) continue;
      const offset = entryOffset(t, id & 0xffff);
      if (offset < 0) continue;
      const p = t.at + buf.readUInt32LE(t.at + 16) + offset;
      const flags = buf.readUInt16LE(p + 2);
      if (flags & 1) continue; // complex value
      const compact = (flags & 8) !== 0;
      const type = compact ? flags >> 8 : buf[p + buf.readUInt16LE(p) + 3];
      const data = buf.readUInt32LE(compact ? p + 4 : p + buf.readUInt16LE(p) + 4);
      const config = t.at + 20;
      const lang = buf[config + 8];
      found.push({
        type,
        value: type === STRING ? str(data) : data,
        locale: lang ? String.fromCharCode(lang, buf[config + 9]) : '',
        density: buf.readUInt16LE(config + 14),
      });
    }
    return found;
  };
}

function resolve(attr, lookup, depth = 0) {
  if (!attr) return [];
  if (attr.type !== REF) return [attr];
  if (depth > 8) return [];
  return lookup(attr.value).flatMap((v) => (v.type === REF ? resolve(v, lookup, depth + 1) : [v]));
}

function pickLabel(values) {
  const texts = values.filter((v) => typeof v.value === 'string' && v.value.trim());
  const best = texts.find((v) => v.locale === 'ar') || texts.find((v) => !v.locale) || texts.find((v) => v.locale === 'en') || texts[0];
  return best?.value.trim();
}

function pickIcon(values) {
  return values
    .filter((v) => typeof v.value === 'string' && /\.(png|webp)$/i.test(v.value))
    .sort((a, b) => (b.density <= 640 ? b.density : 0) - (a.density <= 640 ? a.density : 0))[0]?.value;
}

const PACKAGE = /^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/;

/** Read what the app list shows. Only the package name is required; label and icon are best effort. */
async function readApk(file) {
  let manifest;
  let pkg;
  let table;
  try {
    const entries = await readEntries(file, ['AndroidManifest.xml', 'resources.arsc'], 256 * 1024 * 1024);
    manifest = parseManifest(entries.get('AndroidManifest.xml'));
    table = entries.get('resources.arsc');
    pkg = manifest.manifest.package.value;
  } catch {
    pkg = undefined;
  }
  if (typeof pkg !== 'string' || !PACKAGE.test(pkg)) throw new UserError('BAD_APK', 'هذا الملف ليس APK صالحًا أو أنه تالف.');

  const info = { pkg, label: pkg, version: '', icon: null };
  try {
    const lookup = table ? parseResources(table) : () => [];
    const app = manifest.application || {};
    info.label = pickLabel(resolve(app[ATTR.label], lookup)) || pkg;
    const version = pickLabel(resolve(manifest.manifest[ATTR.versionName], lookup));
    info.version = version || '';
    const icon = pickIcon(resolve(app[ATTR.icon], lookup));
    const data = icon && (await readEntries(file, [icon], 2 * 1024 * 1024)).get(icon);
    if (data) info.icon = `data:image/${/webp$/i.test(icon) ? 'webp' : 'png'};base64,${data.toString('base64')}`;
  } catch { /* unusual resource table: the package name is enough to install */ }
  return info;
}

module.exports = { readApk, PACKAGE };

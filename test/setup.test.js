'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { tempDir, makeZip } = require('./helpers');
const { download } = require('../src/core/download');
const { extract } = require('../src/core/zip');
const { parseCatalog } = require('../src/core/catalog');
const { isInstalled, runSetup } = require('../src/core/setup');
const { layout } = require('../src/core/paths');

const sha1 = (b) => createHash('sha1').update(b).digest('hex');
async function serve(t, handler) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}/`;
}
const opts = { fetch, retryDelay: 1 };

test('a dropped connection resumes from where it stopped', async (t) => {
  const body = Buffer.alloc(300000, 'x');
  const ranges = [];
  const url = await serve(t, (req, res) => {
    ranges.push(req.headers.range);
    const from = Number((req.headers.range || '').match(/\d+/)?.[0] || 0);
    res.writeHead(from ? 206 : 200, { 'content-length': body.length - from });
    if (from) res.end(body.subarray(from));
    else res.write(body.subarray(0, 100000), () => setTimeout(() => res.destroy(), 30));
  });
  const file = await download({ url, size: body.length, sha1: sha1(body), label: 'x' }, tempDir(), opts);
  assert.deepEqual(fs.readFileSync(file), body);
  assert.equal(ranges.length, 2);
  assert.match(ranges[1], /^bytes=[1-9]\d*-$/);
});

test('a corrupt file is rejected, not installed', async (t) => {
  const url = await serve(t, (_req, res) => res.end('bad!'));
  const dir = tempDir();
  await assert.rejects(download({ url, size: 4, sha1: sha1('good'), label: 'x' }, dir, opts), { code: 'CHECKSUM' });
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a server that stays down gives a network error', async (t) => {
  const url = await serve(t, (_req, res) => { res.statusCode = 503; res.end(); });
  await assert.rejects(download({ url, size: 4, sha1: 'x', label: 'x' }, tempDir(), { ...opts, retries: 2 }), { code: 'NETWORK' });
});

test('extract strips the top folder and refuses to escape the target', async () => {
  const dir = tempDir();
  const good = path.join(dir, 'good.zip');
  fs.writeFileSync(good, makeZip({ 'emulator/bin/a.txt': 'hi' }));
  await extract(good, path.join(dir, 'out'), { strip: 'emulator/' });
  assert.equal(fs.readFileSync(path.join(dir, 'out/bin/a.txt'), 'utf8'), 'hi');
  const evil = path.join(dir, 'evil.zip');
  fs.writeFileSync(evil, makeZip({ '../escaped.txt': 'no' }));
  await assert.rejects(extract(evil, path.join(dir, 'out2')));
  assert.equal(fs.existsSync(path.join(dir, 'escaped.txt')), false);
});

const archive = (os, url) => `<archive><complete><size>5</size><checksum type="sha1">${'a'.repeat(40)}</checksum><url>${url}</url></complete>${os ? `<host-os>${os}</host-os>` : ''}</archive>`;
const pkg = (id, channel, archives) => `<remotePackage path="${id}"><revision><major>3</major><minor>1</minor></revision><uses-license ref="android-sdk-license"/><channelRef ref="${channel}"/><archives>${archives}</archives></remotePackage>`;
const head = '<license id="android-sdk-license" type="text">Terms &amp; Conditions</license><channel id="channel-0">stable</channel><channel id="channel-2">dev</channel>';

test('catalog picks the stable Windows build and shows the licence', () => {
  const both = (n) => archive('linux', `${n}-linux.zip`) + archive('windows', `${n}-win.zip`);
  const repo = head + pkg('emulator', 'channel-2', both('dev')) + pkg('emulator', 'channel-0', both('emu')) + pkg('platform-tools', 'channel-0', both('pt'));
  const image = head + pkg('system-images;android-34;google_apis;x86_64', 'channel-0', archive('', 'img.zip'));
  const c = parseCatalog(repo, image, 'win32', '14');
  assert.equal(c.license, 'Terms & Conditions');
  assert.deepEqual(c.packages.map((p) => p.url), [
    'https://dl.google.com/android/repository/pt-win.zip',
    'https://dl.google.com/android/repository/emu-win.zip',
    'https://dl.google.com/android/repository/sys-img/google_apis/img.zip',
  ]);
});

test('setup installs everything, and a second run downloads nothing', async (t) => {
  const zips = {
    pt: makeZip({ 'platform-tools/adb': 'a' }),
    emu: makeZip({ 'emulator/emulator': 'e' }),
    img: makeZip({ 'x86_64/system.img': 's' }),
  };
  let hits = 0;
  const url = await serve(t, (req, res) => { hits++; res.end(zips[req.url.slice(1)]); });
  const make = (key, dest, strip, id = key) => ({ id, label: key, url: url + key, size: zips[key].length, sha1: sha1(zips[key]), dest, strip });
  const catalog = { packages: [
    make('pt', ['platform-tools'], 'platform-tools/', 'platform-tools'), make('emu', ['emulator'], 'emulator/', 'emulator'),
    make('img', ['system-images', 'android-34', 'google_apis', 'x86_64'], 'x86_64/', 'system-images;android-34;google_apis;x86_64'),
  ] };
  const paths = layout(tempDir(), 'linux');
  assert.equal(isInstalled(paths, '14'), false);
  await runSetup({ paths, version: '14', catalog, fetch, freeBytes: 1e12 });
  assert.equal(isInstalled(paths, '14'), true);
  assert.equal(isInstalled(paths, '17'), false);
  await runSetup({ paths, version: '14', catalog, fetch, freeBytes: 1e12 });
  assert.equal(hits, 3);

  // Adding Android 17 downloads only its image, even when Google has a newer emulator.
  const added = { packages: [
    { ...catalog.packages[0], sha1: 'newer' }, { ...catalog.packages[1], sha1: 'newer' },
    make('img', ['system-images', 'android-37.2', 'google_apis', 'x86_64'], 'x86_64/', 'system-images;android-37.2;google_apis;x86_64'),
  ] };
  await runSetup({ paths, version: '17', catalog: added, fetch, freeBytes: 1e12 });
  assert.equal(hits, 4);
  assert.equal(isInstalled(paths, '17'), true);
  assert.equal(isInstalled(paths, '14'), true);
});

test('setup stops early when the disk is too small', async () => {
  await assert.rejects(runSetup({ paths: layout(tempDir()), version: '17', catalog: { packages: [{ id: 'x', sha1: 'x', size: 1, dest: ['x'] }] }, fetch, freeBytes: 15e9 }), { code: 'DISK' });
});

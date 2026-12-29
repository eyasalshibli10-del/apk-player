'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tempDir, makeZip } = require('./helpers');
const { chooseDataRoot, layout } = require('../src/core/paths');
const { cleanSettings, defaultSettings, writeAvd } = require('../src/core/avd');
const { installError } = require('../src/core/errors');
const { explain } = require('../src/core/accel');
const { readApk } = require('../src/core/apk');
const { Library } = require('../src/core/library');
const { Device } = require('../src/core/device');
const { applyHome, sendWeather, APK, VERSION_CODE } = require('../src/core/home');
const { findCity, fetchWeather } = require('../src/core/weather');

test('an Arabic Windows user name still gets an ASCII data folder', () => {
  const root = chooseDataRoot({ platform: 'win32', home: 'C:\\Users\\محمد', env: { LOCALAPPDATA: 'C:\\Users\\محمد\\AppData\\Local', USERNAME: 'محمد', ProgramData: 'C:\\ProgramData' } });
  assert.match(root, /^C:\\ProgramData\\ApkPlayer\\[0-9a-f]+$/);
  assert.equal(chooseDataRoot({ platform: 'win32', home: 'C:\\Users\\Sam', env: { LOCALAPPDATA: 'C:\\Users\\Sam\\AppData\\Local' } }), 'C:\\Users\\Sam\\AppData\\Local\\ApkPlayer');
});

test('bad settings fall back to safe values', () => {
  const d = defaultSettings({ totalMem: 8 * 1024 ** 3, cpus: 8 });
  assert.deepEqual(d, { memory: 3072, cores: 4, screen: 'phone', version: '14', home: 'ours', city: null });
  assert.deepEqual(cleanSettings({ memory: 1, cores: 99, screen: 'constructor', version: '99', home: 'x', city: 'Riyadh' }, d, 8), { memory: 3072, cores: 8, screen: 'phone', version: '14', home: 'ours', city: null });
  assert.deepEqual(cleanSettings({ memory: '4096', cores: '2', screen: 'tablet', version: '17', home: 'stock' }, d, 8), { memory: 4096, cores: 2, screen: 'tablet', version: '17', home: 'stock', city: null });
});

test('the virtual device file follows the settings', () => {
  const paths = layout(tempDir());
  const wanted = { memory: 4096, cores: 2, screen: 'tablet', version: '14' };
  assert.equal(writeAvd(paths, wanted), false);
  const ini = fs.readFileSync(path.join(paths.avdHome, 'player.avd/config.ini'), 'utf8');
  assert.match(ini, /^hw\.ramSize=4096M$/m);
  assert.match(ini, /^hw\.initialOrientation=landscape$/m);
  assert.equal(writeAvd(paths, wanted), false);
  assert.equal(writeAvd(paths, { ...wanted, screen: 'phone' }), true, 'a changed screen needs a cold boot');
  writeAvd(paths, { ...wanted, version: '17' });
  assert.match(fs.readFileSync(path.join(paths.avdHome, 'player17.avd/config.ini'), 'utf8'), /android-37\.2/);
  assert.match(fs.readFileSync(path.join(paths.avdHome, 'player.avd/config.ini'), 'utf8'), /android-34/);
});

test('install failures are explained', () => {
  assert.equal(installError('Failure [INSTALL_FAILED_NO_MATCHING_ABIS: x]', '14', '14').code, 'INSTALL_FAILED_NO_MATCHING_ABIS');
  assert.match(installError('Failure [INSTALL_FAILED_SOMETHING_NEW]', '14', '14').message, /INSTALL_FAILED_SOMETHING_NEW/);
  assert.match(installError('INSTALL_FAILED_OLDER_SDK', '14', '14').message, /أحدث من 14.*أندرويد 17/);
  assert.match(installError('INSTALL_FAILED_OLDER_SDK', '17', '17').message, /أحدث من 17\.$/);
});

test('Galaxy devices use their own Android, screen and memory limit', () => {
  const paths = layout(tempDir());
  writeAvd(paths, { memory: 4096, cores: 2, screen: 'tablet', version: 's1' });
  const ini = fs.readFileSync(path.join(paths.avdHome, 'galaxy_s1.avd/config.ini'), 'utf8');
  for (const line of ['hw.ramSize=512M', 'hw.lcd.width=480', 'hw.cpu.arch=x86', 'target=android-10']) assert.ok(ini.split('\n').includes(line), line);
  assert.match(installError('INSTALL_FAILED_NO_MATCHING_ABIS', '14', '14').message, /Galaxy S8/);
  assert.match(installError('INSTALL_FAILED_OLDER_SDK', '4.3', 's3').message, /أحدث من 4\.3.*أندرويد 14/);
});

test('BIOS and Windows feature problems are told apart', () => {
  assert.equal(explain('False False').reason, 'bios');
  assert.equal(explain('True False').reason, 'feature');
  assert.equal(explain('False True').reason, 'feature');
});

test('files that are not APKs are refused', async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'a.apk'), 'not a zip');
  fs.writeFileSync(path.join(dir, 'b.apk'), makeZip({ 'readme.txt': 'x' }));
  fs.writeFileSync(path.join(dir, 'c.apk'), makeZip({ 'AndroidManifest.xml': 'garbage' }));
  for (const f of ['a.apk', 'b.apk', 'c.apk']) await assert.rejects(readApk(path.join(dir, f)), { code: 'BAD_APK' });
});

// Set SAMPLE_APK to the ApiDemos APK from github.com/appium/android-apidemos.
test('name, package and icon come from a real APK', { skip: !process.env.SAMPLE_APK }, async () => {
  const info = await readApk(process.env.SAMPLE_APK);
  assert.equal(info.pkg, 'io.appium.android.apis');
  assert.equal(info.label, 'API Demos');
  assert.match(info.icon, /^data:image\/png;base64,iVBOR/);
});

test('the app list follows the device and survives a restart', () => {
  const file = path.join(tempDir(), 'library.json');
  const lib = new Library(file);
  lib.add({ pkg: 'a.b', label: 'أ' });
  lib.add({ pkg: 'c.d', label: 'ج' });
  lib.sync(['a.b', 'e.f', 'com.android.smoketest', 'apkplayer.home', 'com.example.android.apis']);
  assert.deepEqual(new Library(file).apps.map((a) => a.label), ['أ', 'e.f']);
});

/** A device whose adb and emulator are small shell scripts. */
function fakeDevice(emulator, adb) {
  const paths = layout(tempDir(), 'linux');
  for (const [file, body] of [[paths.emulator, emulator], [paths.adb, adb]]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  }
  return new Device(paths, { bootTimeout: 10000 });
}
const settings = { memory: 2048, cores: 1, screen: 'phone', version: '14' };
const posix = { skip: process.platform === 'win32' };
const READY = 'case "$*" in *boot_completed*) echo 1; echo package:/x;;';

test('closing the Android window returns the app to off', posix, async () => {
  const d = fakeDevice('exec sleep 60', `${READY} esac`);
  await d.start(settings);
  assert.equal(d.state, 'on');
  const off = new Promise((r) => d.once('state', r));
  d.child.kill();
  assert.equal(await off, 'off');
  await assert.rejects(d.install('/x.apk'), { code: 'OFF' });
});

test('an emulator that dies at once reports why', posix, async () => {
  const d = fakeDevice('echo "A hardware CPU accelerator is required"; exit 1', 'exit 1');
  await assert.rejects(d.start(settings), { code: 'ACCEL' });
  assert.equal(d.state, 'off');
});

test('stopping during startup is quiet', posix, async () => {
  const d = fakeDevice('exec sleep 60', 'exit 1');
  const start = assert.rejects(d.start(settings), { code: 'CANCELLED', message: '' });
  setTimeout(() => d.stop(), 300);
  await start;
  assert.equal(d.state, 'off');
});

test('an Arabic file name reaches adb as an ASCII path, and the copy is removed', posix, async () => {
  const d = fakeDevice('exec sleep 60', `${READY} *install*) echo "$*" > "$0.args"; echo Success;; esac`);
  await d.start(settings);
  const file = path.join(tempDir(), 'تطبيق جديد.apk');
  fs.writeFileSync(file, 'x');
  await d.install(file);
  const args = fs.readFileSync(`${d.paths.adb}.args`, 'utf8').trim();
  assert.match(args, /^[\x20-\x7e]+\.apk$/);
  assert.equal(fs.existsSync(args.split(' ').pop()), false);
  await d.stop();
});

test('old Android opens apps without "cmd package"', posix, async () => {
  const d = fakeDevice('exec sleep 60', `${READY} *"monkey -p a.b "*) echo "Events injected: 1";; *monkey*) echo "No activities found";; *install*) echo "$*" > "$0.args"; echo Success;; esac`);
  await d.start({ ...settings, version: 's4' });
  await d.launch('a.b');
  await assert.rejects(d.launch('c.d'), { code: 'NO_LAUNCHER' });
  const file = path.join(tempDir(), 'x.apk');
  fs.writeFileSync(file, 'x');
  await d.install(file);
  assert.doesNotMatch(fs.readFileSync(`${d.paths.adb}.args`, 'utf8'), /bypass/);
  d.child.kill();
});

test('Android 2.3 lists installed apps by their path', posix, async () => {
  const d = fakeDevice('exec sleep 60', `${READY} *"packages -3"*) echo "Error: Unknown option: -3";; *"packages -f"*) printf 'package:/system/app/A.apk=com.a.sys\\r\\npackage:/data/app/b-1.apk=com.b.mine\\r\\n';; esac`);
  await d.start({ ...settings, version: 's1' });
  assert.deepEqual(await d.packages(), ['com.b.mine']);
  d.version = 's2';
  await assert.rejects(d.packages(), { code: 'ADB' });
  d.child.kill();
});

test('a locked old Android is unlocked first', posix, async () => {
  const d = fakeDevice('exec sleep 60', `${READY} *"dumpsys window"*) echo 'mCurrentFocus=Window{1 u0 Keyguard}';; *"keyevent 82"*) touch "$0.unlocked";; *monkey*) echo 'Events injected: 1';; esac`);
  await d.start({ ...settings, version: 's3' });
  await d.launch('a.b');
  assert.ok(fs.existsSync(`${d.paths.adb}.unlocked`));
  d.child.kill();
});

test('package names cannot smuggle shell commands', posix, async () => {
  const d = fakeDevice('exec sleep 60', `${READY} esac`);
  await d.start(settings);
  await assert.rejects(d.launch('a.b; reboot'), { code: 'BAD_PACKAGE' });
  d.child.kill();
});

/** Records every adb command, and answers from [pattern, reply] pairs. */
function recorder(sdk, answers) {
  const calls = [];
  const dir = tempDir();
  return { calls, sdk, paths: { tmp: dir }, adb: async (args) => {
    const line = args.join(' ');
    calls.push(line);
    const hit = answers.findIndex(([pattern]) => pattern.test(line));
    return { ok: true, output: hit < 0 ? '' : answers[hit].length > 2 ? answers[hit].splice(1, 1)[0] : answers[hit][1] };
  } };
}

test('the bundled home screen is the version the program expects', async () => {
  const info = await readApk(APK);
  assert.equal(info.pkg, 'apkplayer.home');
  assert.equal(info.version, String(VERSION_CODE));
});

test('old Android switches its own home off, and back on before ours is removed', async () => {
  const list = [/pm list packages/, 'package:com.android.launcher\r\npackage:com.a\r\n'];
  const d = recorder(18, [list, [/install -r/, 'Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE]', 'Success']]);
  assert.equal(await applyHome(d, 'ours'), true);
  assert.ok(d.calls.includes('uninstall apkplayer.home'), 'a copy with another key is replaced');
  assert.ok(d.calls.includes('shell pm disable com.android.launcher'));
  assert.deepEqual(fs.readdirSync(d.paths.tmp), []);

  const back = recorder(18, [list, [/dumpsys package/, `Package [apkplayer.home] (1):\n versionCode=${VERSION_CODE}`]]);
  assert.equal(await applyHome(back, 'stock'), false);
  assert.ok(back.calls.indexOf('shell pm enable com.android.launcher') < back.calls.indexOf('uninstall apkplayer.home'));
});

test('Android has its own home while ours is replaced by a newer one', async () => {
  const d = recorder(10, [[/pm list packages/, 'package:com.android.launcher'], [/dumpsys package/, 'Package [apkplayer.home] (1):\n versionCode=1'], [/install -r/, 'Success']]);
  assert.equal(await applyHome(d, 'ours'), true);
  const at = (text) => d.calls.findIndex((c) => c.includes(text));
  assert.ok(at('pm enable com.android.launcher') < at('install -r') && at('install -r') < at('pm disable com.android.launcher'));
});

test('a home screen that cannot be installed leaves the original in place', async () => {
  const d = recorder(18, [[/install -r/, 'Failure [X]']]);
  assert.equal(await applyHome(d, 'ours'), false);
  assert.ok(!d.calls.some((c) => c.includes('pm disable')));
});

test('Android 7 and later choose the home screen without switching anything off', async () => {
  const d = recorder(28, [[/dumpsys package/, `Package [apkplayer.home] (1):\n versionCode=${VERSION_CODE} minSdk=10`]]);
  assert.equal(await applyHome(d, 'ours'), true);
  assert.ok(d.calls.some((c) => c.includes('set-home-activity apkplayer.home/.HomeActivity')));
  assert.ok(!d.calls.some((c) => /install|pm disable/.test(c)));
});

test('a home screen the person installed can be chosen', async () => {
  const homes = [/query-activities/, '3 activities found:\n  Activity #0:\n    com.stock/.Home\n    apkplayer.home/.HomeActivity\n    com.mine/com.x.Main\n'];
  const d = Object.assign(recorder(28, [homes]), { packages: async () => ['apkplayer.home', 'com.mine'] });
  assert.equal(await applyHome(d, 'own'), false);
  assert.ok(d.calls.includes("shell cmd package set-home-activity 'com.mine/com.x.Main'"));
  assert.ok(!d.calls.some((c) => c.includes('install')));
  const none = Object.assign(recorder(28, [homes, [/install -r/, 'Success']]), { packages: async () => [] });
  assert.equal(await applyHome(none, 'own'), true, 'ours is shown until there is one');
});

test('weather is read, and a city name cannot carry shell commands', async () => {
  const reply = (body) => async () => ({ ok: true, json: async () => body });
  const city = await findCity(reply({ results: [{ id: 7, name: "x'; reboot", latitude: 24.7, longitude: 46.7 }] }), 'x');
  await assert.rejects(findCity(reply({}), 'لا شيء'), { code: 'CITY' });
  await assert.rejects(findCity(async () => { throw new Error('offline'); }, 'x'), { code: 'WEATHER' });
  const weather = await fetchWeather(reply({ current: { temperature_2m: -0.6, weather_code: 3, is_day: 0 }, daily: { temperature_2m_max: [4.4], temperature_2m_min: [-5.2] } }), city);
  assert.deepEqual(weather, { now: -1, high: 4, low: -5, code: 3, day: false });
  const d = recorder(28, []);
  await sendWeather(d, city, weather);
  assert.match(d.calls[0], /--es data [0-9a-f]+$/);
  const old = recorder(10, []);
  await sendWeather(old, { ...city, latin: 'Riyadh' }, weather);
  assert.equal(JSON.parse(Buffer.from(old.calls[0].split(' ').pop(), 'hex')).city, 'Riyadh');
});

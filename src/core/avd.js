'use strict';
const fs = require('node:fs');
const path = require('node:path');

const { VERSIONS, DEFAULT_VERSION } = require('./versions');
const { cleanCity } = require('./weather');

const SCREENS = {
  phone: { width: 1080, height: 2160, density: 420 },
  tablet: { width: 1920, height: 1200, density: 240 },
  small: { width: 720, height: 1280, density: 320 },
};

/** Defaults that leave the computer room to breathe. */
function defaultSettings({ totalMem, cpus }) {
  const gb = totalMem / 1024 ** 3;
  return { memory: gb >= 15 ? 4096 : gb >= 7 ? 3072 : 2048, cores: Math.max(1, Math.min(4, Math.floor(cpus / 2))), screen: 'phone', version: DEFAULT_VERSION, home: 'ours', city: null };
}

function cleanSettings(input, defaults, cpus) {
  const s = { ...defaults, ...input };
  return {
    memory: [2048, 3072, 4096, 6144, 8192].includes(Number(s.memory)) ? Number(s.memory) : defaults.memory,
    cores: Number.isInteger(Number(s.cores)) ? Math.min(Math.max(1, Number(s.cores)), Math.max(1, cpus)) : defaults.cores,
    screen: Object.hasOwn(SCREENS, s.screen) ? s.screen : defaults.screen,
    version: Object.hasOwn(VERSIONS, s.version) ? String(s.version) : defaults.version,
    home: ['ours', 'stock', 'own'].includes(s.home) ? s.home : 'ours', // home screen of the Galaxy-sized devices
    city: cleanCity(s.city),
  };
}

/**
 * Write the virtual device files directly, which saves shipping Java and avdmanager.
 * Returns true when an existing device changed, so its saved state no longer fits.
 */
function writeAvd(paths, settings) {
  const version = VERSIONS[settings.version];
  const { api, arch, avd, sdk } = version;
  const dir = path.join(paths.avdHome, `${avd}.avd`);
  const screen = version.screen || SCREENS[settings.screen];
  const memory = Math.min(settings.memory, version.maxMemory || Infinity);
  fs.mkdirSync(dir, { recursive: true });
  const config = {
    'AvdId': avd,
    'avd.ini.displayname': version.galaxy ? `${version.title} size` : `Android ${version.android}`,
    'avd.ini.encoding': 'UTF-8',
    'PlayStore.enabled': 'no',
    'abi.type': arch,
    'hw.cpu.arch': arch,
    'hw.cpu.ncore': settings.cores,
    'hw.ramSize': `${memory}M`,
    'vm.heapSize': sdk < 21 ? '128M' : '512M',
    'disk.dataPartition.size': sdk < 21 ? '2G' : '8G',
    'hw.lcd.width': screen.width,
    'hw.lcd.height': screen.height,
    'hw.lcd.density': screen.density,
    'hw.initialOrientation': screen.width > screen.height ? 'landscape' : 'portrait',
    'hw.gpu.enabled': 'yes',
    'hw.gpu.mode': 'auto',
    'hw.keyboard': 'yes',
    'hw.mainKeys': 'no',
    'hw.audioInput': 'yes',
    'hw.audioOutput': 'yes',
    'hw.camera.back': 'virtualscene',
    'hw.camera.front': 'emulated',
    'hw.sdCard': 'no',
    'showDeviceFrame': 'no',
    'fastboot.forceColdBoot': 'no',
    'image.sysdir.1': `system-images/${api}/google_apis/${arch}/`,
    'tag.id': 'google_apis',
    'tag.display': 'Google APIs',
    'target': api,
  };
  const file = path.join(dir, 'config.ini');
  const text = Object.entries(config).map(([k, v]) => `${k}=${v}\n`).join('');
  // The emulator adds lines of its own, so compare only the ones written here.
  const before = fs.existsSync(file) ? new Set(fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.replace(/\s*=\s*/, '='))) : null;
  const changed = before !== null && ['hw.cpu.ncore', 'hw.ramSize', 'hw.lcd.width', 'hw.lcd.height'].some((k) => !before.has(`${k}=${config[k]}`));
  fs.writeFileSync(file, text);
  fs.writeFileSync(path.join(paths.avdHome, `${avd}.ini`), `avd.ini.encoding=UTF-8\npath=${dir}\ntarget=${api}\n`);
  return changed;
}

module.exports = { SCREENS, defaultSettings, cleanSettings, writeAvd };

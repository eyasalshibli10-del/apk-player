'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

/** Our own home screen for the Galaxy-sized devices. Its source is in launcher/. */
const PKG = 'apkplayer.home';
const ACTIVITY = `${PKG}/.HomeActivity`;
const VERSION_CODE = 2; // same as in launcher/AndroidManifest.xml
const APK = path.join(__dirname, '..', 'assets', 'home.apk');

// Before Android 7 there is no command to pick a home screen, so the unused one is switched off.
const STOCK = ['com.android.launcher', 'com.android.launcher3', 'com.google.android.launcher'];

const canChoose = (device) => device.sdk >= 24;

async function installedVersion(device) {
  const res = await device.adb(['shell', `dumpsys package ${PKG}`]);
  const found = new RegExp(`Package \\[${PKG}\\][^]*?versionCode=(\\d+)`).exec(res.output);
  return found ? Number(found[1]) : 0;
}

async function install(device) {
  // The packaged app is one archive file, and adb needs a real file on disk.
  const copy = path.join(device.paths.tmp, `${randomUUID()}.apk`);
  try {
    await fs.promises.writeFile(copy, await fs.promises.readFile(APK));
    const attempt = () => device.adb(['install', '-r', copy], { timeout: 5 * 60 * 1000 });
    let res = await attempt();
    if (/UPDATE_INCOMPATIBLE|INCONSISTENT_CERTIFICATES/.test(res.output)) { // built with another key
      await device.adb(['uninstall', PKG]);
      res = await attempt();
    }
    return /^Success/m.test(res.output);
  } finally {
    await fs.promises.rm(copy, { force: true });
  }
}

/** The home screen app the person installed, if any. Android 7 and later only. */
async function ownHome(device) {
  if (!canChoose(device)) return null;
  const mine = await device.packages();
  const res = await device.adb(['shell', 'cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.HOME']);
  return [...res.output.matchAll(/^\s*([\w.]+)(\/[\w.$]+)\s*$/gm)].filter((m) => m[1] !== PKG && mine.includes(m[1])).map((m) => m[1] + m[2])[0] || null;
}

const showHome = (device) => device.adb(['shell', 'am start -a android.intent.action.MAIN -c android.intent.category.HOME'], { timeout: 60000 });

/**
 * Switch the home screen: 'ours', 'stock' (Android's own) or 'own' (one the person installed).
 * Returns whether ours is in use. Without an installed one, 'own' shows ours.
 */
async function applyHome(device, choice) {
  if (choice === 'own') {
    const component = await ownHome(device);
    if (component) {
      await device.adb(['shell', `cmd package set-home-activity '${component}'`]);
      await showHome(device);
      return false;
    }
  }
  const on = choice !== 'stock';
  const current = await installedVersion(device);
  if (!on && !current) return false;
  const stock = canChoose(device) ? [] : await stockHomes(device);
  if (on && current !== VERSION_CODE) {
    // Android 2.3 crashes if it reopens a home screen that is being replaced, so give it another one.
    if (current) for (const pkg of stock) await device.adb(['shell', `pm enable ${pkg}`]);
    if (!await install(device)) return false; // Android's own home stays
  }
  if (on) {
    if (canChoose(device)) await device.adb(['shell', `cmd package set-home-activity ${ACTIVITY}`]);
    for (const pkg of stock) await device.adb(['shell', `pm disable ${pkg}`]);
  } else {
    for (const pkg of stock) await device.adb(['shell', `pm enable ${pkg}`]); // first, so there is always a home
    await device.adb(['uninstall', PKG]);
  }
  // Not the home key: a system message on screen would swallow it.
  await showHome(device);
  return on;
}

async function stockHomes(device) {
  const res = await device.adb(['shell', 'pm list packages']);
  const all = [...res.output.matchAll(/^package:(\S+)/gm)].map((m) => m[1]);
  return STOCK.filter((pkg) => all.includes(pkg));
}

/**
 * Hand the weather to the home screen, or null when no city is chosen.
 * Hex keeps the city name away from the shell. Android 2.3 cannot join Arabic letters.
 */
async function sendWeather(device, city, weather) {
  const name = city ? (device.sdk < 11 && city.latin) || city.name : '';
  const data = Buffer.from(JSON.stringify({ ...weather, city: name })).toString('hex');
  await device.adb(['shell', `am broadcast -n ${PKG}/.WeatherReceiver --es data ${data}`]);
}

module.exports = { applyHome, sendWeather, installedVersion, PKG, VERSION_CODE, APK };

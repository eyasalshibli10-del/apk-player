'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, net, shell } = require('electron');
const { chooseDataRoot, layout, libraryFile } = require('./core/paths');
const { fetchCatalog } = require('./core/catalog');
const { isInstalled, runSetup } = require('./core/setup');
const { readApk } = require('./core/apk');
const { Device, deviceEnv } = require('./core/device');
const { Library } = require('./core/library');
const { checkAccel, enableFeature } = require('./core/accel');
const { defaultSettings, cleanSettings } = require('./core/avd');
const { readJson, writeJson } = require('./core/store');
const { VERSIONS } = require('./core/versions');
const { applyHome, sendWeather } = require('./core/home');
const { findCity, fetchWeather } = require('./core/weather');
const { UserError } = require('./core/errors');

const paths = layout(chooseDataRoot({ platform: process.platform, env: process.env, home: os.homedir() }));
const defaults = defaultSettings({ totalMem: os.totalmem(), cpus: os.cpus().length });
const fetch = (url, opts) => net.fetch(url, opts); // honours the Windows proxy settings

let win = null;
let catalog = null;
let setupAbort = null;
let installed = false;
let quitting = false;
let homeReady = null;
let busy = null; // text shown while an app is being installed, opened or removed
let queue = Promise.resolve();
const pendingFiles = [];

const device = new Device(paths, { extraArgs: (process.env.APK_PLAYER_EMULATOR_ARGS || '').split(' ').filter(Boolean) });
const settings = () => cleanSettings(readJson(paths.settings, {}), defaults, os.cpus().length);
let library = new Library(libraryFile(paths, settings().version));

const send = (channel, value) => { if (win && !win.isDestroyed()) win.webContents.send(channel, value); };
const snapshot = () => ({
  installed, setupRunning: Boolean(setupAbort), device: device.state, busy, apps: library.apps, settings: settings(), cores: os.cpus().length,
  versions: Object.entries(VERSIONS).map(([id, v]) => ({
    id, title: v.title, note: v.note, galaxy: Boolean(v.galaxy), canChooseHome: v.sdk >= 24, downloadGb: v.downloadGb, freeGb: v.freeGb, installed: isInstalled(paths, id),
  })),
});
const pushState = () => send('state', snapshot());

device.on('state', pushState);

/** Put our home screen on the Galaxy-sized devices. Android stays usable if this fails. */
async function updateHome() {
  if (device.state !== 'on' || !VERSIONS[device.version].galaxy) return;
  try {
    if (!await applyHome(device, settings().home)) return;
    await device.unlock();
    updateWeather(); // not awaited: the network may be slow
  } catch (err) {
    console.error(err);
  }
}

async function updateWeather() {
  const { home, city } = settings();
  if (device.state !== 'on' || !VERSIONS[device.version].galaxy || home === 'stock') return;
  try {
    await sendWeather(device, city); // shows the city even while offline
    if (!city) return;
    const weather = await fetchWeather(fetch, city);
    if (device.state === 'on' && settings().city?.name === city.name) await sendWeather(device, city, weather);
  } catch (err) {
    console.error(err);
  }
}
setInterval(updateWeather, 30 * 60 * 1000);

async function startDevice() {
  if (device.state === 'on') return;
  if (!device.starting) {
    const accel = process.env.APK_PLAYER_SKIP_ACCEL ? { ok: true } : await checkAccel({ emulator: paths.emulator, env: deviceEnv(paths), platform: process.platform });
    if (!accel.ok) throw new UserError(`ACCEL_${accel.reason.toUpperCase()}`, accel.message);
  }
  await device.start(settings());
  await (homeReady ||= updateHome().finally(() => { homeReady = null; }));
  library.sync(await device.packages());
  pushState();
}

/** Run app actions one after another, showing `text` meanwhile. */
function enqueue(text, work) {
  const job = queue.then(async () => {
    busy = text;
    pushState();
    try {
      return await work();
    } finally {
      busy = null;
      pushState();
    }
  });
  queue = job.catch(() => {});
  return job;
}

async function openApk(file) {
  if (!installed) throw new UserError('SETUP', 'يلزم إكمال تجهيز الأندرويد أولًا.');
  if (/\.(xapk|apks|apkm)$/i.test(file)) throw new UserError('SPLIT', 'هذا النوع (XAPK / APKS) غير مدعوم حاليًا. يلزم ملف APK كامل.');
  const info = await readApk(file);
  return enqueue(`تجهيز «${info.label}»`, async () => {
    if (device.state !== 'on') await startDevice();
    busy = `تثبيت «${info.label}»`;
    pushState();
    await device.install(file);
    library.add(info);
    busy = `فتح «${info.label}»`;
    pushState();
    await device.launch(info.pkg);
    return info.label;
  });
}

const labelOf = (pkg) => library.apps.find((a) => a.pkg === pkg)?.label || pkg;

const handlers = {
  state: () => snapshot(),
  license: async () => {
    catalog = await fetchCatalog({ fetch, platform: process.platform, version: settings().version });
    return { text: catalog.license };
  },
  // Only reachable from the button under the licence text.
  acceptAndInstall: async () => {
    if (setupAbort) return;
    if (!catalog) throw new UserError('LICENSE', 'يلزم عرض الرخصة والموافقة عليها أولًا.');
    setupAbort = new AbortController();
    pushState();
    let last = 0;
    try {
      await runSetup({
        paths, version: settings().version, catalog, fetch, signal: setupAbort.signal,
        onProgress: (p) => {
          const now = Date.now();
          if (now - last < 150) return;
          last = now;
          send('progress', p);
        },
      });
      installed = true;
    } catch (err) {
      if (setupAbort.signal.aborted) return;
      throw err;
    } finally {
      setupAbort = null;
      pushState();
    }
    drainFiles();
  },
  cancelSetup: () => setupAbort?.abort(),
  start: () => startDevice(),
  stop: () => device.stop(),
  pickApk: async () => {
    const res = await dialog.showOpenDialog(win, { title: 'اختيار ملف APK', properties: ['openFile'], filters: [{ name: 'Android APK', extensions: ['apk'] }] });
    return res.canceled ? null : openApk(res.filePaths[0]);
  },
  openApk: (file) => {
    if (typeof file !== 'string' || !path.isAbsolute(file)) throw new UserError('BAD_APK', 'تعذّرت قراءة الملف.');
    return openApk(file);
  },
  launch: (pkg) => enqueue(`فتح «${labelOf(pkg)}»`, async () => {
    await startDevice();
    await device.launch(pkg);
  }),
  uninstall: async (pkg) => {
    const label = labelOf(pkg);
    const answer = await dialog.showMessageBox(win, {
      type: 'warning', message: `حذف «${label}»؟`, detail: 'سيُحذف التطبيق وكل بياناته.', buttons: ['حذف', 'إلغاء'], defaultId: 1, cancelId: 1, noLink: true,
    });
    if (answer.response !== 0) return false;
    await enqueue(`حذف «${label}»`, async () => {
      await startDevice();
      await device.uninstall(pkg);
      library.remove(pkg);
    });
    return true;
  },
  saveSettings: async ({ city: cityName, ...input }) => {
    const before = settings();
    const next = cleanSettings({ ...before, ...input, city: before.city }, defaults, os.cpus().length);
    if (next.version !== settings().version) {
      if (busy || setupAbort) throw new UserError('BUSY', 'توجد عملية جارية. يمكن تغيير الإصدار بعد انتهائها.');
      await device.stop();
    }
    writeJson(paths.settings, next);
    if (next.version !== device.version || !installed) {
      catalog = null;
      library = new Library(libraryFile(paths, next.version));
      device.version = next.version;
      installed = isInstalled(paths, next.version);
    }
    pushState();
    if (next.home !== before.home) await enqueue('تغيير الشاشة الرئيسية', updateHome);
    const name = typeof cityName === 'string' ? cityName.trim().slice(0, 80) : before.city?.name || '';
    if (name === (before.city?.name || '')) return;
    writeJson(paths.settings, { ...next, city: name ? await findCity(fetch, name) : null });
    pushState();
    updateWeather();
  },
  checkAccel: () => checkAccel({ emulator: paths.emulator, env: deviceEnv(paths), platform: process.platform }),
  enableFeature: () => enableFeature(),
  openLog: async () => {
    if (!fs.existsSync(paths.log)) throw new UserError('NO_LOG', 'لا يوجد سجل بعد. يظهر السجل بعد أول تشغيل.');
    await shell.openPath(paths.log);
  },
};

for (const [name, handler] of Object.entries(handlers)) {
  ipcMain.handle(name, async (event, arg) => {
    if (event.senderFrame !== win?.webContents.mainFrame) return { error: { code: 'DENIED', message: '' } };
    try {
      return { value: await handler(arg) };
    } catch (err) {
      return { error: toError(err) };
    }
  });
}

function toError(err) {
  if (err instanceof UserError) return { code: err.code, message: err.message };
  console.error(err);
  return { code: err.code || 'UNKNOWN', message: `حدث خطأ غير متوقع: ${err.message}` };
}

const apkArgs = (argv) => argv.slice(1).filter((a) => /\.apk$/i.test(a) && path.isAbsolute(a) && fs.existsSync(a));

function drainFiles() {
  if (!installed) return;
  for (const file of pendingFiles.splice(0)) {
    openApk(file).then((label) => send('notice', { message: `تم فتح «${label}»` }), (err) => send('notice', { error: toError(err) }));
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 760, height: 780, minWidth: 520, minHeight: 560, title: 'مشغّل الأندرويد', autoHideMenuBar: true, backgroundColor: '#f4f6f5', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.once('did-finish-load', drainFiles);
  win.once('ready-to-show', () => win.show());
  win.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    shutdown();
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

/** Let Android save its data before the app goes away. */
async function shutdown() {
  if (quitting === null) return;
  quitting = null; // closing: ignore repeated clicks
  setupAbort?.abort();
  send('closing');
  try {
    await device.stop();
    if (installed) await device.killServer();
  } finally {
    quitting = true;
    app.quit();
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  pendingFiles.push(...apkArgs(process.argv));
  app.on('second-instance', (_e, argv) => {
    pendingFiles.push(...apkArgs(argv));
    if (win?.isMinimized()) win.restore();
    win?.focus();
    drainFiles();
  });
  app.whenReady().then(() => {
    device.version = settings().version;
    installed = isInstalled(paths, device.version);
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}

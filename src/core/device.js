'use strict';
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { spawn, execFile } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const { writeAvd } = require('./avd');
const { VERSIONS, DEFAULT_VERSION } = require('./versions');
const { UserError, installError } = require('./errors');
const { PACKAGE } = require('./apk');

const ADB_PORT = '5137'; // not the default 5037, so Android Studio is left alone

function deviceEnv(paths, base = process.env) {
  return {
    ...base,
    ANDROID_HOME: paths.sdk,
    ANDROID_SDK_ROOT: paths.sdk,
    ANDROID_USER_HOME: paths.home,
    ANDROID_EMULATOR_HOME: paths.home,
    ANDROID_AVD_HOME: paths.avdHome,
    ANDROID_ADB_SERVER_PORT: ADB_PORT,
    TEMP: paths.tmp,
    TMP: paths.tmp,
  };
}

/** emulator.exe runs the real engine as a child process, so on Windows end the whole tree. */
function killTree(child) {
  if (!child) return;
  if (process.platform === 'win32' && child.pid) {
    execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  } else {
    child.kill();
  }
}

const portFree = (port) => new Promise((resolve) => {
  const server = net.createServer();
  server.once('error', () => resolve(false));
  server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
});

async function findPort() {
  for (let port = 5584; port >= 5554; port -= 2) {
    if (await portFree(port) && await portFree(port + 1)) return port;
  }
  throw new UserError('PORTS', 'كل منافذ المحاكي مستخدمة. إغلاق المحاكيات الأخرى يحل المشكلة.');
}

/** The one virtual device. Emits 'state' with 'off' | 'starting' | 'on' | 'stopping'. */
class Device extends EventEmitter {
  constructor(paths, { extraArgs = [], bootTimeout = 10 * 60 * 1000 } = {}) {
    super();
    this.paths = paths;
    this.env = deviceEnv(paths);
    this.extraArgs = extraArgs;
    this.bootTimeout = bootTimeout;
    this.version = DEFAULT_VERSION;
    this.state = 'off';
    this.child = null;
    this.starting = null;
  }

  setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.emit('state', state);
  }

  adb(args, { timeout = 30000 } = {}) {
    return new Promise((resolve) => {
      execFile(this.paths.adb, ['-s', this.serial, ...args], { env: this.env, windowsHide: true, timeout, maxBuffer: 8 << 20 }, (err, stdout, stderr) => {
        resolve({ ok: !err, output: `${stdout}${stderr}` });
      });
    });
  }

  /** Start (or join a start in progress) and resolve once Android is ready. */
  start(settings) {
    if (this.state === 'on') return Promise.resolve();
    if (this.state === 'stopping') return Promise.reject(new UserError('BUSY', 'الأندرويد قيد الإيقاف. يمكن المحاولة بعد لحظات.'));
    this.starting ||= this.boot(settings).finally(() => { this.starting = null; });
    return this.starting;
  }

  async boot(settings) {
    this.cancelled = false;
    this.setState('starting');
    try {
      for (const dir of [this.paths.home, this.paths.tmp]) fs.mkdirSync(dir, { recursive: true });
      this.version = settings.version;
      const coldBoot = writeAvd(this.paths, settings);
      const port = await findPort();
      this.serial = `emulator-${port}`;
      // stdio is ignored so the background server never keeps a pipe of ours open.
      await new Promise((resolve) => {
        const server = spawn(this.paths.adb, ['start-server'], { env: this.env, stdio: 'ignore', windowsHide: true });
        server.once('error', resolve);
        server.once('exit', resolve);
      });
      const log = fs.openSync(this.paths.log, 'w');
      const args = ['-avd', VERSIONS[settings.version].avd, '-port', String(port), '-gpu', 'auto', '-no-boot-anim', '-no-metrics',
        ...(coldBoot ? ['-no-snapshot-load'] : []), ...this.extraArgs];
      const child = spawn(this.paths.emulator, args, { env: this.env, cwd: path.dirname(this.paths.emulator), stdio: ['ignore', log, log], windowsHide: true });
      fs.closeSync(log);
      this.child = child;
      const gone = () => {
        if (this.child !== child) return;
        this.child = null;
        this.setState('off');
      };
      child.once('error', gone);
      child.once('exit', gone);
      if (this.cancelled) killTree(child); // stopped before the emulator was launched
      await this.waitForBoot();
      this.setState('on');
    } catch (err) {
      killTree(this.child);
      this.child = null;
      this.setState('off');
      throw err;
    }
  }

  async waitForBoot() {
    const deadline = Date.now() + this.bootTimeout;
    while (Date.now() < deadline) {
      if (!this.child) throw this.crashError();
      const boot = await this.adb(['shell', 'getprop sys.boot_completed; pm path android'], { timeout: 60000 });
      if (/^1\s+package:/.test(boot.output)) return;
      await sleep(1000);
    }
    throw new UserError('BOOT_TIMEOUT', 'الأندرويد تأخر كثيرًا في الإقلاع. تقليل عدد البرامج المفتوحة ثم إعادة المحاولة قد يحل المشكلة.');
  }

  crashError() {
    if (this.cancelled) return new UserError('CANCELLED', '');
    let log = '';
    try { log = fs.readFileSync(this.paths.log, 'utf8'); } catch { /* no log */ }
    if (/not enough (disk )?space/i.test(log)) return new UserError('DISK', 'المساحة على القرص لا تكفي لتشغيل الأندرويد.');
    if (/hardware (CPU )?accelerat\w+ is required|requires hardware acceleration|(WHPX|AEHD|hypervisor)[^\n]*not (installed|usable|found|enabled)/i.test(log)) {
      return new UserError('ACCEL', 'تسريع المحاكاة غير متاح. فحص الجهاز من الإعدادات يوضح الحل.');
    }
    return new UserError('EMULATOR_EXIT', 'توقف الأندرويد قبل اكتمال التشغيل. التفاصيل في سجل المحاكي من الإعدادات.');
  }

  async stop() {
    if (this.starting) {
      this.cancelled = true;
      killTree(this.child);
      await this.starting.catch(() => {});
      return;
    }
    const child = this.child;
    if (!child) return;
    this.setState('stopping');
    const exited = new Promise((resolve) => child.once('exit', resolve));
    await this.adb(['shell', 'sync']);
    await this.adb(['emu', 'kill']); // saves a snapshot, so the next start is quick
    const clean = await Promise.race([exited.then(() => true), sleep(60000, false, { ref: false })]);
    if (!clean) killTree(child);
  }

  killServer() {
    return new Promise((resolve) => {
      execFile(this.paths.adb, ['kill-server'], { env: this.env, windowsHide: true, timeout: 5000 }, () => resolve());
    });
  }

  get sdk() {
    return VERSIONS[this.version].sdk;
  }

  requireOn() {
    if (this.state !== 'on') throw new UserError('OFF', 'الأندرويد متوقف.');
  }

  async install(file) {
    this.requireOn();
    // adb gets a plain ASCII copy: Arabic file names are common and not always handled.
    const copy = path.join(this.paths.tmp, `${randomUUID()}.apk`);
    try {
      await fs.promises.copyFile(file, copy);
      const res = await this.adb(['install', '-r', ...(this.sdk >= 34 ? ['--bypass-low-target-sdk-block'] : []), copy], { timeout: 15 * 60 * 1000 });
      if (!/^Success/m.test(res.output)) throw installError(res.output, VERSIONS[this.version].android, this.version);
    } finally {
      await fs.promises.rm(copy, { force: true });
    }
  }

  /** Old releases start on the lock screen, which would hide the app being opened. */
  async unlock() {
    if (this.sdk >= 23) {
      await this.adb(['shell', 'wm dismiss-keyguard']);
      return;
    }
    const windows = await this.adb(['shell', 'dumpsys window']);
    if (/mCurrentFocus=.*(Keyguard|StatusBar)/.test(windows.output)) await this.adb(['shell', 'input keyevent 82']);
  }

  async launch(pkg) {
    this.requireOn();
    assertPackage(pkg);
    await this.unlock();
    const noScreen = () => new UserError('NO_LAUNCHER', 'هذا التطبيق مثبت، لكن ليس له شاشة تُفتح (قد يكون إضافة أو خدمة).');
    if (this.sdk < 24) { // these releases have no "cmd package"
      const opened = await this.adb(['shell', `monkey -p ${pkg} -c android.intent.category.LAUNCHER 1`], { timeout: 60000 });
      if (!/Events injected: 1/.test(opened.output)) throw noScreen();
      return;
    }
    const found = await this.adb(['shell', `cmd package resolve-activity --brief -c android.intent.category.LAUNCHER ${pkg}`]);
    const component = found.output.trim().split(/\s+/).pop();
    if (!component.startsWith(`${pkg}/`) || !/^[\w.$/]+$/.test(component)) {
      throw noScreen();
    }
    const res = await this.adb(['shell', `am start -n '${component}'`], { timeout: 60000 });
    if (!res.ok || /^Error/m.test(res.output)) throw new UserError('LAUNCH', 'تعذّر فتح التطبيق.');
  }

  async uninstall(pkg) {
    this.requireOn();
    assertPackage(pkg);
    const res = await this.adb(['uninstall', pkg], { timeout: 120000 });
    if (!/Success/.test(res.output) && (await this.packages()).includes(pkg)) throw new UserError('UNINSTALL', 'تعذّر حذف التطبيق.');
  }

  /** Packages the person installed. Throws rather than returning an empty list on failure. */
  async packages() {
    this.requireOn();
    // Android 2.3 has no "-3", so there the install path tells installed apps apart.
    const old = this.sdk < 16;
    const res = await this.adb(['shell', `pm list packages ${old ? '-f' : '-3'}`]);
    // Old releases report success even for a failed command, so check the text too.
    if (!res.ok || /^Error/m.test(res.output)) throw new UserError('ADB', 'انقطع الاتصال بالأندرويد.');
    if (old) return [...res.output.matchAll(/^package:\/data\/[^=\s]+=(\S+)/gm)].map((m) => m[1]);
    return [...res.output.matchAll(/^package:(\S+)/gm)].map((m) => m[1]);
  }
}

function assertPackage(pkg) {
  if (!PACKAGE.test(pkg)) throw new UserError('BAD_PACKAGE', 'اسم الحزمة غير صالح.');
}

module.exports = { Device, deviceEnv };

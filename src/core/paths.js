'use strict';
const path = require('node:path');
const { VERSIONS } = require('./versions');

const isAscii = (s) => /^[\x20-\x7e]*$/.test(s);

/**
 * The emulator mishandles non-ASCII paths, and a Windows user name is often
 * Arabic, so fall back to ProgramData when the profile path is not ASCII.
 */
function chooseDataRoot({ platform, env, home }) {
  if (env.APK_PLAYER_HOME) return env.APK_PLAYER_HOME;
  if (platform !== 'win32') return path.posix.join(home, '.local/share/apk-player');
  const local = env.LOCALAPPDATA || path.win32.join(home, 'AppData', 'Local');
  if (isAscii(local)) return path.win32.join(local, 'ApkPlayer');
  const user = Buffer.from(env.USERNAME || home, 'utf8').toString('hex').slice(0, 24);
  return path.win32.join(env.ProgramData || 'C:\\ProgramData', 'ApkPlayer', user);
}

function layout(root, platform = process.platform) {
  const exe = platform === 'win32' ? '.exe' : '';
  const sdk = path.join(root, 'sdk');
  return {
    root,
    sdk,
    home: path.join(root, 'home'),
    avdHome: path.join(root, 'avd'),
    downloads: path.join(root, 'downloads'),
    tmp: path.join(root, 'tmp'),
    emulator: path.join(sdk, 'emulator', `emulator${exe}`),
    adb: path.join(sdk, 'platform-tools', `adb${exe}`),
    installed: path.join(root, 'installed.json'),
    settings: path.join(root, 'settings.json'),
    log: path.join(root, 'emulator.log'),
  };
}

const imageDir = (paths, version) => path.join(paths.sdk, 'system-images', VERSIONS[version].api, 'google_apis', VERSIONS[version].arch);
const libraryFile = (paths, version) => path.join(paths.root, VERSIONS[version].library);

module.exports = { imageDir, libraryFile, chooseDataRoot, layout, isAscii };

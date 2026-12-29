'use strict';

const DEFAULT_VERSION = '14';

/**
 * The Android versions on offer. Each has its own virtual device and app list.
 * `freeGb` covers the download, the unpacked system and room for apps.
 * Android 14 keeps the file names of release 1.0, so existing data stays in use.
 */
const VERSIONS = {
  14: { api: 'android-34', avd: 'player', library: 'library.json', freeGb: 14, downloadGb: 1.6 },
  17: { api: 'android-37.2', avd: 'player17', library: 'library-17.json', freeGb: 18, downloadGb: 2.5 },
};

module.exports = { VERSIONS, DEFAULT_VERSION };

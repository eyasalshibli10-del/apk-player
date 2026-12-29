'use strict';

const DEFAULT_VERSION = '14';

/**
 * The devices on offer. Each has its own virtual device and app list.
 * `freeGb` covers the download, the unpacked system and room for apps.
 * Android 14 keeps the file names of release 1.0, so existing data stays in use.
 */
const VERSIONS = {
  14: { title: 'أندرويد 14', note: 'أخف', android: '14', sdk: 34, api: 'android-34', arch: 'x86_64', avd: 'player', library: 'library.json', freeGb: 14, downloadGb: 1.6 },
  17: { title: 'أندرويد 17', note: 'أحدث وأثقل', android: '17', sdk: 37, api: 'android-37.2', arch: 'x86_64', avd: 'player17', library: 'library-17.json', freeGb: 18, downloadGb: 2.5 },
};

/**
 * Google's own Android, matched to the last release each Galaxy phone officially got and
 * to its screen shape. This is not Samsung software. S6 and later run at Full HD, not at
 * the panel's full resolution, to stay light. The Android 9 image is the 32-bit one
 * because it can also run apps built only for 32-bit ARM.
 */
const GALAXY = [
  // model, Android, sdk, arch, width, height, density, most memory (MB), download (GB)
  ['s8', '9', 28, 'x86', 1080, 2220, 420, 3072, 1.0],
  ['s7', '8.0', 26, 'x86_64', 1080, 1920, 420, 4096, 1.0],
  ['s6', '7.0', 24, 'x86_64', 1080, 1920, 420, 3072, 1.1],
  ['s5', '6.0', 23, 'x86_64', 1080, 1920, 480, 2048, 0.7],
  ['s4', '5.0', 21, 'x86_64', 1080, 1920, 480, 2048, 0.4],
  ['s3', '4.3', 18, 'x86', 720, 1280, 320, 2048, 0.2],
  ['s2', '4.1', 16, 'x86', 480, 800, 240, 1024, 0.2],
  ['s1', '2.3', 10, 'x86', 480, 800, 240, 512, 0.1],
];
for (const [id, android, sdk, arch, width, height, density, maxMemory, downloadGb] of GALAXY) {
  VERSIONS[id] = {
    title: `Galaxy ${id.toUpperCase()}`, note: `أندرويد ${android}`, galaxy: true, android, sdk, api: `android-${sdk}`, arch,
    avd: `galaxy_${id}`, library: `library-${id}.json`, freeGb: 8, downloadGb, maxMemory, screen: { width, height, density },
  };
}

module.exports = { VERSIONS, DEFAULT_VERSION };

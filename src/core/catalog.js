'use strict';
const { UserError } = require('./errors');
const { VERSIONS } = require('./versions');

const BASE = 'https://dl.google.com/android/repository/';
const REPO_URL = `${BASE}repository2-3.xml`;
const IMAGE_BASE = `${BASE}sys-img/google_apis/`;
const IMAGE_URL = `${IMAGE_BASE}sys-img2-3.xml`;
const imageId = (version) => `system-images;${VERSIONS[version].api};google_apis;${VERSIONS[version].arch}`;
// The second one covers the Android 9 image that can run ARM apps.
const LICENSES = ['android-sdk-license', 'android-sdk-arm-dbt-license'];

const unescapeXml = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (xml, name) => (xml.match(new RegExp(`<${name}>([^<]*)</${name}>`)) || [])[1];

function findPackage(xml, id, hostOs, base) {
  const channels = new Map([...xml.matchAll(/<channel id="([^"]+)">([^<]+)</g)].map((m) => [m[1], m[2]]));
  for (const [, pkgPath, body] of xml.matchAll(/<remotePackage\b[^>]*?\bpath="([^"]+)"[^>]*>([\s\S]*?)<\/remotePackage>/g)) {
    if (pkgPath !== id) continue;
    const channel = (body.match(/<channelRef ref="([^"]+)"/) || [])[1];
    if (channels.get(channel) !== 'stable') continue;
    const license = (body.match(/<uses-license ref="([^"]+)"/) || [])[1];
    if (!LICENSES.includes(license)) continue;
    const revision = [...(body.match(/<revision>([\s\S]*?)<\/revision>/)[1]).matchAll(/>(\d+)</g)].map((m) => m[1]).join('.');
    for (const [, archive] of body.matchAll(/<archive>([\s\S]*?)<\/archive>/g)) {
      const os = tag(archive, 'host-os');
      const arch = tag(archive, 'host-arch');
      if ((os && os !== hostOs) || (arch && arch !== 'x64')) continue;
      const complete = archive.match(/<complete>([\s\S]*?)<\/complete>/)[1];
      const url = new URL(tag(complete, 'url'), base);
      if (url.origin !== new URL(BASE).origin) continue;
      return { id, revision, license, url: url.href, size: Number(tag(complete, 'size')), sha1: (complete.match(/<checksum[^>]*>([0-9a-f]{40})</) || [])[1] };
    }
  }
  throw new UserError('CATALOG', `لم يُعثر على المكوّن ${id} في خوادم Google.`);
}

function parseCatalog(repoXml, imageXml, platform, version) {
  const hostOs = platform === 'win32' ? 'windows' : 'linux';
  const { title, api, arch } = VERSIONS[version];
  const packages = [
    { ...findPackage(repoXml, 'platform-tools', hostOs, BASE), label: 'أدوات الاتصال', dest: ['platform-tools'], strip: 'platform-tools/' },
    { ...findPackage(repoXml, 'emulator', hostOs, BASE), label: 'المحاكي', dest: ['emulator'], strip: 'emulator/' },
    { ...findPackage(imageXml, imageId(version), hostOs, IMAGE_BASE), label: `نظام ${title}`, dest: ['system-images', api, 'google_apis', arch], strip: `${arch}/` },
  ];
  // Show every licence that applies to what will be downloaded.
  const texts = [...new Set(packages.map((pkg) => pkg.license))].map((id) => {
    const found = (repoXml + imageXml).match(new RegExp(`<license id="${id}"[^>]*>([\\s\\S]*?)</license>`));
    if (!found) throw new UserError('CATALOG', 'تعذّرت قراءة رخصة Google.');
    return unescapeXml(found[1]).trim();
  });
  return { license: texts.join('\n\n────────────────────\n\n'), packages };
}

async function fetchCatalog({ fetch, platform, version }) {
  const get = async (url) => {
    let res;
    try {
      res = await fetch(url);
    } catch {
      throw new UserError('NETWORK', 'تعذّر الاتصال بخوادم Google. يلزم التحقق من الإنترنت ثم إعادة المحاولة.');
    }
    if (!res.ok) throw new UserError('NETWORK', `خوادم Google لم تستجب (رمز ${res.status}).`);
    return res.text();
  };
  const [repo, image] = await Promise.all([get(REPO_URL), get(IMAGE_URL)]);
  return parseCatalog(repo, image, platform, version);
}

module.exports = { imageId, fetchCatalog, parseCatalog };

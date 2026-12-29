'use strict';
const { readJson, writeJson } = require('./store');

// Demo apps that ship inside Google's old images, and our own home screen.
const BUNDLED = /^(com\.(android|example\.android)\.|apkplayer\.home$)/;

/** The saved list of installed apps, so it shows even while Android is off. */
class Library {
  constructor(file) {
    this.file = file;
    const saved = readJson(file, []);
    this.apps = Array.isArray(saved) ? saved : [];
  }

  save(apps) {
    this.apps = apps;
    writeJson(this.file, apps);
  }

  add(info) {
    this.save([info, ...this.apps.filter((a) => a.pkg !== info.pkg)]);
  }

  remove(pkg) {
    this.save(this.apps.filter((a) => a.pkg !== pkg));
  }

  /** Match what is really on the device, including apps added or removed inside Android. */
  sync(packages) {
    const known = new Set(this.apps.map((a) => a.pkg));
    const added = packages.filter((p) => !known.has(p) && !BUNDLED.test(p)).map((pkg) => ({ pkg, label: pkg, version: '', icon: null }));
    this.save([...this.apps.filter((a) => packages.includes(a.pkg)), ...added]);
  }
}

module.exports = { Library };

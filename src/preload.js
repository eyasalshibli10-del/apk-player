'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const methods = ['state', 'license', 'acceptAndInstall', 'cancelSetup', 'start', 'stop', 'pickApk', 'launch', 'uninstall', 'saveSettings', 'checkAccel', 'enableFeature', 'openLog'];
const events = ['state', 'progress', 'notice', 'closing'];

const api = Object.fromEntries(methods.map((m) => [m, (arg) => ipcRenderer.invoke(m, arg)]));
api.openFile = (file) => ipcRenderer.invoke('openApk', webUtils.getPathForFile(file));
api.on = (name, fn) => {
  if (events.includes(name)) ipcRenderer.on(name, (_e, value) => fn(value));
};
contextBridge.exposeInMainWorld('player', api);

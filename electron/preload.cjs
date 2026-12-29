// Preload bridge for the CreatorPilot desktop app.
// The renderer stays sandboxed. It can call only the functions listed here.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('creatorpilot', {
  desktop: true,
  platform: process.platform,
  engine: {
    status: () => ipcRenderer.invoke('cp:engine-status'),
    refresh: () => ipcRenderer.invoke('cp:engine-refresh'),
    generate: (job) => ipcRenderer.invoke('cp:generate', job),
    cancel: (jobId) => ipcRenderer.invoke('cp:cancel', jobId),
    onEvent: (callback) => subscribe('cp:engine-event', callback),
    onStatus: (callback) => subscribe('cp:engine-status-event', callback),
  },
  models: {
    catalog: () => ipcRenderer.invoke('cp:models-catalog'),
    download: (modelId) => ipcRenderer.invoke('cp:model-download', modelId),
    cancelDownload: (modelId) => ipcRenderer.invoke('cp:model-download-cancel', modelId),
    remove: (modelId) => ipcRenderer.invoke('cp:model-remove', modelId),
    verify: (modelId) => ipcRenderer.invoke('cp:model-verify', modelId),
    onEvent: (callback) => subscribe('cp:model-event', callback),
  },
});

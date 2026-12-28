import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { ElectronAPI } from '../shared/types.js';

/**
 * The bridge between the page and the main process. The page can't use Node or
 * the database itself: it calls window.electronAPI.<name>(), which sends a
 * message on the matching channel to a handler in main/ipcHandlers.ts.
 */

/** Ask the main process something and wait for its answer. */
const ask = (channel: string) => async (...args: unknown[]) => {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch (err) {
    // Electron puts "Error invoking remote method 'auth:login': Error: " in front of the message.
    throw new Error((err as Error).message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, ''));
  }
};

/** Hear about something the main process announces; returns an unsubscribe function. */
const listen = (channel: string) => (callback: (...args: any[]) => void) => {
  const handler = (_event: Electron.IpcRendererEvent, ...args: unknown[]) => callback(...args);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
};

const electronAPI: ElectronAPI = {
  platform: process.platform,

  entryList: ask('entry:list'),
  entryCreate: ask('entry:create'),
  entryUpdate: ask('entry:update'),
  // sendSync blocks the page until the main process has answered.
  entryCloseSync: (id, closing) => ipcRenderer.sendSync('entry:close-sync', id, closing),
  entryDelete: ask('entry:delete'),
  entryListDeleted: ask('entry:list-deleted'),
  entryRestore: ask('entry:restore'),
  entryPurge: ask('entry:purge'),
  onEntriesChanged: listen('entry:changed'),

  notebookList: ask('notebook:list'),
  notebookCreate: ask('notebook:create'),
  notebookUpdate: ask('notebook:update'),
  notebookDelete: ask('notebook:delete'),

  mediaAdd: ask('media:add'),
  mediaList: ask('media:list'),
  mediaListAll: ask('media:list-all'),
  mediaDelete: ask('media:delete'),
  mediaGeotag: ask('media:geotag'),
  fileGeotag: ask('file:geotag'),
  suggestionsRecentPhotos: ask('suggestions:recent-photos'),
  mediaPathForFile: (file) => webUtils.getPathForFile(file),

  syncTrigger: ask('sync:trigger'),
  syncGetStatus: ask('sync:get-status'),
  onSyncStatusChange: listen('sync:on-status-change'),

  lock: ask('lock:lock'),
  unlock: ask('lock:unlock'),
  setPin: ask('lock:set-pin'),
  hasPin: ask('lock:has-pin'),
  onLockTriggered: listen('lock:lock'),
  lockHoldForDialog: ask('lock:hold-for-dialog'),
  biometricAvailable: ask('biometric:available'),
  biometricVerify: ask('biometric:verify'),

  exportRun: ask('export:run'),
  exportReveal: ask('export:reveal'),

  settingsGet: ask('settings:get'),
  settingsSet: ask('settings:set'),

  authLogin: ask('auth:login'),
  authRegister: ask('auth:register'),
  authIsConfigured: ask('auth:is-configured'),

  windowSetChrome: ask('window:set-chrome'),
  appVersion: ask('app:version'),
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

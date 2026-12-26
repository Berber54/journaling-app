import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { ElectronAPI } from '../shared/types.js';

const electronAPI: ElectronAPI = {
  // ─── Journals ──────────────────────────────────────────────
  journalGetAll: () => ipcRenderer.invoke('journal:get-all'),
  journalGetById: (id: string) => ipcRenderer.invoke('journal:get-by-id', id),
  // Which OS this is, for the few words and shortcuts that differ.
  platform: process.platform,
  journalCreate: (entry) => ipcRenderer.invoke('journal:create', entry),
  journalUpdate: (id, updates) => ipcRenderer.invoke('journal:update', id, updates),
  // sendSync blocks the renderer until the main process has written the row —
  // used only from `beforeunload`, where an async message could be lost.
  journalUpdateSync: (id, updates) => ipcRenderer.sendSync('journal:update-sync', id, updates),
  journalDelete: (id) => ipcRenderer.invoke('journal:delete', id),
  journalGetDeleted: () => ipcRenderer.invoke('journal:get-deleted'),
  journalRestore: (id) => ipcRenderer.invoke('journal:restore', id),
  journalPurge: (id) => ipcRenderer.invoke('journal:purge', id),
  onJournalsChanged: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('journal:changed', handler);
    return () => ipcRenderer.removeListener('journal:changed', handler);
  },

  // ─── Journals (notebooks) ──────────────────────────────────
  notebookList: () => ipcRenderer.invoke('notebook:list'),
  notebookCreate: (input) => ipcRenderer.invoke('notebook:create', input),
  notebookUpdate: (id, input) => ipcRenderer.invoke('notebook:update', id, input),
  notebookDelete: (id) => ipcRenderer.invoke('notebook:delete', id),

  // ─── Media (images + video) ────────────────────────────────
  mediaAdd: (journalId: string, sourcePath: string) =>
    ipcRenderer.invoke('media:add', journalId, sourcePath),
  mediaList: (journalId: string) => ipcRenderer.invoke('media:list', journalId),
  mediaListAll: () => ipcRenderer.invoke('media:list-all'),
  mediaDelete: (id: string) => ipcRenderer.invoke('media:delete', id),
  mediaGeotag: (id: string) => ipcRenderer.invoke('media:geotag', id),
  fileGeotag: (sourcePath: string) => ipcRenderer.invoke('file:geotag', sourcePath),
  suggestionsRecentPhotos: () => ipcRenderer.invoke('suggestions:recent-photos'),
  // The renderer can't read a path off a File any more (Electron removed
  // File.path), and shouldn't: this hands the main process the path so the bytes
  // never travel through IPC.
  mediaPathForFile: (file: File) => webUtils.getPathForFile(file),

  // ─── Sync ──────────────────────────────────────────────────
  syncTrigger: () => ipcRenderer.invoke('sync:trigger'),
  syncGetStatus: () => ipcRenderer.invoke('sync:get-status'),
  onSyncStatusChange: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, status: any) => callback(status);
    ipcRenderer.on('sync:on-status-change', handler);
    return () => ipcRenderer.removeListener('sync:on-status-change', handler);
  },

  // ─── Lock ──────────────────────────────────────────────────
  lock: () => ipcRenderer.invoke('lock:lock'),
  unlock: (pin: string) => ipcRenderer.invoke('lock:unlock', pin),
  setPin: (pin: string) => ipcRenderer.invoke('lock:set-pin', pin),
  hasPin: () => ipcRenderer.invoke('lock:has-pin'),
  isLocked: () => ipcRenderer.invoke('lock:is-locked'),
  onLockTriggered: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('lock:lock', handler);
    return () => ipcRenderer.removeListener('lock:lock', handler);
  },
  lockHoldForDialog: () => ipcRenderer.invoke('lock:hold-for-dialog'),

  // ─── Biometric (Windows Hello) ─────────────────────────────
  biometricAvailable: () => ipcRenderer.invoke('biometric:available'),
  biometricVerify: (reason?: string) => ipcRenderer.invoke('biometric:verify', reason),

  // ─── Export ────────────────────────────────────────────────
  exportRun: (options) => ipcRenderer.invoke('export:run', options),
  exportReveal: (target: string) => ipcRenderer.invoke('export:reveal', target),

  // ─── Settings ──────────────────────────────────────────────
  settingsGet: (key: string) => ipcRenderer.invoke('settings:get', key),
  settingsSet: (key, value) => ipcRenderer.invoke('settings:set', key, value),
  settingsGetAll: () => ipcRenderer.invoke('settings:get-all'),

  // ─── Auth ──────────────────────────────────────────────────
  authLogin: (serverUrl, username, password) =>
    ipcRenderer.invoke('auth:login', serverUrl, username, password),
  authRegister: (serverUrl, username, password) =>
    ipcRenderer.invoke('auth:register', serverUrl, username, password),
  authIsConfigured: () => ipcRenderer.invoke('auth:is-configured'),

  // ─── Window ────────────────────────────────────────────────
  windowSetChrome: (chrome) => ipcRenderer.invoke('window:set-chrome', chrome),
  appVersion: () => ipcRenderer.invoke('app:version'),
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

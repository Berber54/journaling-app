import * as db from './database.js';
import { transferMedia } from './mediaTransfer.js';
import type { AuthResponse, MediaTransferProgress, SyncRequest, SyncResponse, SyncStatus } from '../shared/types.js';

/**
 * Syncing with the server. One sync has two phases:
 *
 *  1. Records: the entries, journals and photo records changed here go up in
 *     one request, and the answer holds everything changed elsewhere since the
 *     last sync.
 *  2. Files: each photo or video on one side but not the other is transferred
 *     a piece at a time, resuming if interrupted (mediaTransfer.ts).
 *
 * Records first: both sides have to agree on which files exist before any move.
 */

let isOnline = false;
let isSyncing = false;
let currentTransfer: MediaTransferProgress | null = null;
let statusListener: ((status: SyncStatus) => void) | null = null;
let changesListener: (() => void) | null = null;

/** The sync protocol the server last answered with: '2' (no journals, bookmarks or places) or '3'. */
const SERVER_PROTOCOL = 'server_protocol';

export function onStatusChange(listener: (status: SyncStatus) => void): void {
  statusListener = listener;
}

/** Called after a sync brings anything in, so the page reloads its lists. */
export function onEntriesChanged(listener: () => void): void {
  changesListener = listener;
}

export function getSyncStatus(): SyncStatus {
  return {
    online: isOnline,
    lastSync: db.getConfig('last_sync_timestamp'),
    pendingCount: db.getPendingEntryCount() + db.getPendingMediaCount(),
    syncing: isSyncing,
    pendingMediaCount: db.getPendingTransferCount(),
    transfer: currentTransfer,
    serverOutdated: db.getConfig(SERVER_PROTOCOL) === '2' && !!db.getConfig('auth_token'),
  };
}

function emitStatus(): void {
  statusListener?.(getSyncStatus());
}

/** Set by the network monitor. Coming back online starts a sync. */
export function setOnlineStatus(online: boolean): void {
  const cameOnline = online && !isOnline;
  isOnline = online;
  emitStatus();
  if (cameOnline) {
    console.log('[sync] Back online — triggering sync');
    sync().catch((err) => console.error('[sync] Auto-sync failed:', err));
  }
}

export async function sync(): Promise<{ success: boolean; message: string }> {
  if (isSyncing) return { success: false, message: 'Sync already in progress' };
  if (!isOnline) return { success: false, message: 'Offline' };
  if (!db.getConfig('server_url') || !db.getConfig('auth_token')) {
    return { success: false, message: 'Not configured — set up server connection in Settings' };
  }

  isSyncing = true;
  emitStatus();
  try {
    const records = await withRetry(exchangeRecords);
    // Not retried as a whole: each file transfer already resumes where it stopped.
    const files = await transferMedia(apiFetch, (progress) => {
      currentTransfer = progress;
      emitStatus();
    });
    currentTransfer = null;
    console.log(
      `[sync] Complete: sent=${records.sent} entries/${records.sentMedia} media, ` +
        `received=${records.received} entries/${records.receivedMedia} media, ` +
        `conflicts=${records.conflicts}, files up=${files.uploaded} down=${files.downloaded}` +
        (files.deferred > 0 ? `, ${files.deferred} deferred` : '') +
        (files.rejected.length > 0 ? `, ${files.rejected.length} rejected` : '')
    );
    isSyncing = false;
    emitStatus();

    // Reload the page's lists if anything arrived — a finished download too, so
    // a video stops being a placeholder.
    if (records.received > 0 || records.receivedMedia > 0 || records.receivedNotebooks > 0 || files.downloaded > 0) {
      changesListener?.();
    }
    // Entries queued again for a just-upgraded server go up straight away.
    if (records.requeued > 0) {
      console.log(`[sync] Server upgraded — re-sending ${records.requeued} entr${records.requeued === 1 ? 'y' : 'ies'} with journals, bookmarks or places`);
      setTimeout(() => sync().catch((err) => console.error('[sync] Follow-up sync failed:', err)), 1000);
    }

    if (files.rejected.length > 0) {
      return {
        success: false,
        message: `Synced ${records.sent} sent, ${records.received} received — ${files.rejected.length} file(s) the server would not accept (over its per-file limit)`,
      };
    }
    const moved = files.uploaded + files.downloaded;
    return {
      success: true,
      message:
        `Synced: ${records.sent} sent, ${records.received} received` +
        (moved > 0 ? `, ${moved} file(s) transferred` : '') +
        (files.deferred > 0 ? `, ${files.deferred} still to transfer` : ''),
    };
  } catch (err: any) {
    console.error('[sync] Failed:', err.message);
    currentTransfer = null;
    isSyncing = false;
    emitStatus();
    return { success: false, message: err.message };
  }
}

/** Phase 1: send the records changed here; store the ones changed elsewhere. */
async function exchangeRecords() {
  const entries = db.getPendingEntries();
  const media = db.getPendingMedia();
  const notebooks = db.getPendingNotebooks();
  // `|| null` matters: the server validates this field as an ISO datetime *or*
  // null, so an empty string left in config would 400 the whole sync rather
  // than falling back to a full pull.
  const lastSyncTimestamp = db.getConfig('last_sync_timestamp') || null;
  // `media` goes even when empty: it tells the server to answer with photo
  // records, not version 1's base64 images.
  const request: SyncRequest = { lastSyncTimestamp, entries, media, notebooks };
  const response = await apiFetch('/sync', { method: 'POST', body: JSON.stringify(request) });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}) as any);
    throw new Error(error.message || `Sync failed with status ${response.status}`);
  }
  const answer: SyncResponse = await response.json();
  // A version 1 server ignores photos altogether: better to say so than to sync without them.
  if (answer.media === undefined) {
    throw new Error('Server is running an older version that cannot sync photos or video — update the server');
  }

  // A v3 server always sends `notebooks`, even empty. Journals are stored
  // first, so an entry never arrives before the journal it's filed in.
  const serverIsV3 = Array.isArray(answer.notebooks);
  if (serverIsV3) for (const nb of answer.notebooks!) db.upsertNotebookFromServer(nb);
  for (const entry of answer.entries) db.upsertEntryFromServer(entry);
  for (const record of answer.media) db.upsertMediaFromServer(record);
  if (entries.length > 0) db.markEntriesSynced(entries);
  if (media.length > 0) db.markMediaSynced(media);

  let requeued = 0;
  if (serverIsV3) {
    if (notebooks.length > 0) db.markNotebooksSynced(notebooks);
    // Upgraded since the last sync: send again everything it dropped.
    if (db.getConfig(SERVER_PROTOCOL) === '2') requeued = db.requeueMetadataForUpgradedServer();
    db.setConfig(SERVER_PROTOCOL, '3');
  } else {
    // An older server drops journals, bookmarks and places. The journals stay
    // queued here; the rest is sent again once the server is updated.
    if (db.getConfig(SERVER_PROTOCOL) !== '2') {
      console.warn('[sync] Server predates protocol v3: journals, bookmarks and places will sync once it is updated');
    }
    db.setConfig(SERVER_PROTOCOL, '2');
  }
  db.setConfig('last_sync_timestamp', answer.serverTimestamp);

  return {
    sent: entries.length,
    sentMedia: media.length,
    received: answer.entries.length,
    receivedMedia: answer.media.length,
    receivedNotebooks: answer.notebooks?.length ?? 0,
    conflicts: answer.conflicts.length,
    requeued,
  };
}

/** Try up to 3 times, waiting 1 s, then 2 s, between attempts. */
async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= attempts) throw err;
      const delay = 2 ** (attempt - 1) * 1000;
      console.log(`[sync] Retry ${attempt}/${attempts} in ${delay}ms...`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

// ─── Talking to the server ───────────────────────────────────

const serverBase = (url: string) => url.replace(/\/$/, '');

/** A request to the server's API as the signed-in user. An expired sign-in is renewed once. */
export async function apiFetch(endpoint: string, options: RequestInit = {}): Promise<Response> {
  const serverUrl = db.getConfig('server_url');
  if (!serverUrl) throw new Error('Server URL not configured');
  const url = `${serverBase(serverUrl)}/api${endpoint}`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...((options.headers as Record<string, string>) || {}) };
  const token = db.getConfig('auth_token');
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const response = await fetch(url, { ...options, headers });
  if (response.status !== 401) return response;
  if (!(await refreshAuthToken())) throw new Error('Authentication expired. Please login again in Settings.');
  headers['Authorization'] = `Bearer ${db.getConfig('auth_token')}`;
  return fetch(url, { ...options, headers });
}

async function refreshAuthToken(): Promise<boolean> {
  try {
    const serverUrl = db.getConfig('server_url');
    const token = db.getConfig('auth_token');
    if (!serverUrl || !token) return false;
    const response = await fetch(`${serverBase(serverUrl)}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return false;
    const data: AuthResponse = await response.json();
    db.setConfig('auth_token', data.token);
    return true;
  } catch {
    return false;
  }
}

export function login(serverUrl: string, username: string, password: string): Promise<AuthResponse> {
  return signIn('login', serverUrl, username, password);
}

export function register(serverUrl: string, username: string, password: string): Promise<AuthResponse> {
  return signIn('register', serverUrl, username, password);
}

/** Log in or create an account, remember it, and sync straight away. */
async function signIn(action: 'login' | 'register', serverUrl: string, username: string, password: string): Promise<AuthResponse> {
  const response = await fetch(`${serverBase(serverUrl)}/api/auth/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.message || (action === 'login' ? 'Login failed' : 'Registration failed'));
  }
  const data: AuthResponse = await response.json();
  db.setConfig('server_url', serverUrl);
  db.setConfig('auth_token', data.token);
  db.setConfig('auth_user_id', data.userId);
  db.setConfig('username', username);

  // Drop the incremental cursor so the sync below is a *full* pull.
  //
  // The cursor is a server timestamp, but the server answers "everything
  // changed since then" scoped to the authenticated account. Carrying one
  // across a login hides every entry that account already had: signing in on a
  // new device — or switching accounts — leaves a recent cursor in place and
  // the journals already on the server are silently never sent down. A new
  // account has nothing to pull, but a cursor left over from a previous login
  // would anchor its first sync to another account's timeline.
  db.deleteConfig('last_sync_timestamp');

  // The server just answered, so it's reachable: sync now (sending anything
  // written before the account existed) instead of waiting for the network check.
  if (!isOnline) setOnlineStatus(true); // coming online starts a sync
  else setTimeout(() => sync().catch(console.error), 500);
  return data;
}

import * as db from './database.js';
import { transferMedia, type TransferResult } from './mediaTransfer.js';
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

export interface SyncResult {
  success: boolean;
  message: string;
}

let isOnline = false;
/** The sync under way, if any. */
let running: Promise<SyncResult> | null = null;
/** A sync was asked for while one was under way: something has changed since it began. */
let askedAgain = false;
let lastError: string | null = null;
let currentTransfer: MediaTransferProgress | null = null;
let statusListener: (() => void) | null = null;
let changesListener: (() => void) | null = null;

/**
 * Counts the sign-ins since the app started. An answer that was asked for before
 * the latest one may belong to another account, and mustn't be stored.
 */
let signIns = 0;

/** The sync protocol the server last answered with: '2' (no journals, bookmarks or places) or '3'. */
const SERVER_PROTOCOL = 'server_protocol';

/** Called whenever getSyncStatus() has something new to say. */
export function onStatusChange(listener: () => void): void {
  statusListener = listener;
}

/** Called whenever a sync brings something in, so the page reloads its lists. */
export function onEntriesChanged(listener: () => void): void {
  changesListener = listener;
}

export function getSyncStatus(): SyncStatus {
  return {
    online: isOnline,
    lastSync: db.getConfig('last_sync_timestamp'),
    pendingCount: db.getPendingCount(),
    syncing: running !== null,
    error: lastError,
    pendingMediaCount: db.getPendingTransferCount(),
    transfer: currentTransfer,
    serverOutdated: db.getConfig(SERVER_PROTOCOL) === '2' && !!db.getConfig('auth_token'),
  };
}

/** Set by the network monitor. Coming back online starts a sync. */
export function setOnlineStatus(online: boolean): void {
  const cameOnline = online && !isOnline;
  isOnline = online;
  statusListener?.();
  if (cameOnline) {
    console.log('[sync] Back online — syncing');
    void sync();
  }
}

/** Sync now. If a sync is already under way, whatever has changed since it began goes with it. */
export async function sync(): Promise<SyncResult> {
  if (running) {
    askedAgain = true;
    return running;
  }
  if (!isOnline) return { success: false, message: 'Offline' };
  if (!db.getConfig('server_url') || !db.getConfig('auth_token')) {
    return { success: false, message: 'Not configured — set up server connection in Settings' };
  }

  askedAgain = false;
  running = syncOnce().finally(() => {
    running = null;
    statusListener?.();
    if (askedAgain) void sync();
  });
  statusListener?.();
  return running;
}

/** Both phases. A failure is reported, not thrown. */
async function syncOnce(): Promise<SyncResult> {
  try {
    const { sent, received } = await exchangeRecords();
    const files = await transferMedia({
      // Sending a long video doesn't hold up the words written meanwhile: they go before its next piece.
      request: async (endpoint, options) => {
        if (askedAgain) {
          askedAgain = false;
          await exchangeRecords();
        }
        return apiFetch(endpoint, options);
      },
      onProgress: (progress) => {
        currentTransfer = progress;
        statusListener?.();
      },
      onDownloaded: () => changesListener?.(),
    });
    lastError = problemWith(files);

    const moved = files.uploaded + files.downloaded;
    const message =
      `Synced: ${sent} sent, ${received} received` +
      (moved > 0 ? `, ${moved} file(s) transferred` : '') +
      (files.waiting > 0 ? `, ${files.waiting} still to transfer` : '') +
      (lastError ? ` — ${lastError}` : '');
    console.log(`[sync] ${message}`);
    return { success: lastError === null, message };
  } catch (err) {
    lastError = (err as Error).message;
    console.error('[sync] Failed:', lastError);
    return { success: false, message: lastError };
  } finally {
    currentTransfer = null;
  }
}

/** Why some of the files didn't move, in words for Settings; null if nothing's wrong. */
function problemWith({ serverFull, diskFull, tooLarge }: TransferResult): string | null {
  if (serverFull > 0) return 'The server’s disk is almost full, so photos and videos wait until there’s room';
  if (diskFull > 0) return 'The disk here is almost full, so photos and videos wait until there’s room';
  if (tooLarge > 0) return `${tooLarge} photo${tooLarge === 1 ? ' or video is' : 's or videos are'} larger than the server accepts`;
  return null;
}

/** Phase 1, tried up to 3 times, waiting 1 s, then 2 s, in between. */
async function exchangeRecords(): Promise<{ sent: number; received: number }> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await exchangeRecordsOnce();
    } catch (err) {
      if (attempt === 3) throw err;
      console.log(`[sync] Attempt ${attempt} failed (${(err as Error).message}); trying again`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
}

/** Send the records changed here, and store the ones changed elsewhere. */
async function exchangeRecordsOnce(): Promise<{ sent: number; received: number }> {
  const signIn = signIns;
  const entries = db.getPendingEntries();
  const media = db.getPendingMedia();
  const notebooks = db.getPendingNotebooks();
  // Null, never '' (which the server would refuse), to be sent everything.
  const lastSyncTimestamp = db.getConfig('last_sync_timestamp') || null;
  // `media` goes even when empty: it tells the server to answer with photo
  // records, not version 1's base64 images.
  const request: SyncRequest = { lastSyncTimestamp, entries, media, notebooks };
  const response = await apiFetch('/sync', { method: 'POST', body: JSON.stringify(request) });
  const answer = await readAnswer<SyncResponse>(response);
  if (!response.ok) throw new Error(answer?.message || `Sync failed with status ${response.status}`);
  if (!answer?.entries) throw new Error('The server’s answer wasn’t from a journal server');
  // A version 1 server ignores photos altogether: better to say so than to sync without them.
  if (answer.media === undefined) {
    throw new Error('Server is running an older version that cannot sync photos or video — update the server');
  }
  if (signIn !== signIns) throw new Error('Signed in again during the sync');

  // A v3 server always sends `notebooks`, even empty. An older one drops journals,
  // bookmarks and places: they wait here until it's updated, then are sent again.
  const serverIsV3 = answer.notebooks !== undefined;
  const serverJustUpgraded = serverIsV3 && db.getConfig(SERVER_PROTOCOL) === '2';
  const received = [...(answer.notebooks ?? []), ...answer.entries, ...answer.media].length;
  let queued = 0;

  db.inTransaction(() => {
    // Journals first, so an entry never arrives before the journal it's filed in.
    for (const notebook of answer.notebooks ?? []) db.upsertNotebookFromServer(notebook);
    for (const entry of answer.entries) db.upsertEntryFromServer(entry, serverJustUpgraded);
    for (const record of answer.media) db.upsertMediaFromServer(record);
    db.markEntriesSynced(entries);
    db.markMediaSynced(media);
    if (serverIsV3) db.markNotebooksSynced(notebooks);

    if (serverJustUpgraded) queued += db.requeueMetadataForUpgradedServer();
    db.setConfig(SERVER_PROTOCOL, serverIsV3 ? '3' : '2');
    if (lastSyncTimestamp === null || answer.complete) {
      queued += db.requeueMissingFromServer({
        journals: [...entries, ...answer.entries],
        notebooks: [...notebooks, ...(answer.notebooks ?? [])],
        journal_media: [...media, ...answer.media],
      });
    }
    db.setConfig('last_sync_timestamp', answer.serverTimestamp);
  });

  if (received > 0) changesListener?.();
  if (queued > 0) {
    console.log(`[sync] ${queued} more to send that this server doesn't have`);
    askedAgain = true;
  }
  return { sent: entries.length, received: answer.entries.length };
}

// ─── Talking to the server ───────────────────────────────────

/** An address as typed or stored → "http://host:port", ready for a path. */
export function serverAddress(typed: string): string {
  const address = typed.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(address) ? address : `http://${address}`;
}

/** fetch(), with an error worth showing when nothing answers. */
async function request(url: string, options: RequestInit): Promise<Response> {
  try {
    return await fetch(url, options);
  } catch {
    throw new Error('The server couldn’t be reached');
  }
}

/** The JSON of an answer, or null if it isn't any (a router's login page, say). */
async function readAnswer<T>(response: Response): Promise<(T & { message?: string }) | null> {
  return response.json().catch(() => null);
}

/** A request to the server's API as the signed-in user. An expired sign-in is renewed once. */
async function apiFetch(endpoint: string, options: RequestInit = {}): Promise<Response> {
  const url = `${serverAddress(db.getConfig('server_url') ?? '')}/api${endpoint}`;
  const send = () =>
    request(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers, Authorization: `Bearer ${db.getConfig('auth_token')}` },
    });
  const response = await send();
  if (response.status !== 401) return response;
  if (!(await renewSignIn())) throw new Error('Your sign-in has expired — log in again');
  return send();
}

/** Swap an expired token for a new one. False if the server won't. */
async function renewSignIn(): Promise<boolean> {
  const signIn = signIns;
  const response = await request(`${serverAddress(db.getConfig('server_url') ?? '')}/api/auth/refresh`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${db.getConfig('auth_token')}` },
  });
  const answer = await readAnswer<AuthResponse>(response);
  if (!answer?.token) return false;
  if (signIn === signIns) db.setConfig('auth_token', answer.token);
  return true;
}

export function login(server: string, username: string, password: string): Promise<AuthResponse> {
  return signInTo('login', server, username, password);
}

export function register(server: string, username: string, password: string): Promise<AuthResponse> {
  return signInTo('register', server, username, password);
}

/** Log in or create an account, remember it, and sync straight away. */
async function signInTo(action: 'login' | 'register', server: string, username: string, password: string): Promise<AuthResponse> {
  const serverUrl = serverAddress(server);
  const response = await request(`${serverUrl}/api/auth/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const answer = await readAnswer<AuthResponse>(response);
  if (!answer?.token) throw new Error(answer?.message || 'There’s no journal server at that address');

  signIns++;
  db.setConfig('server_url', serverUrl);
  db.setConfig('auth_token', answer.token);
  db.setConfig('auth_user_id', answer.userId);
  db.setConfig('username', username);
  // Start over with this account: with no time of a last sync, the server sends
  // everything it has, and whatever it lacks is sent up. A time kept from another
  // account or server would hide everything older than it.
  db.deleteConfig('last_sync_timestamp');

  // The server just answered, so it's reachable: no need to wait for the network check.
  if (!isOnline) setOnlineStatus(true); // which starts a sync
  else void sync();
  return answer;
}

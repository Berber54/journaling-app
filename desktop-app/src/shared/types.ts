/**
 * The data shapes shared by the main process (database, sync) and the page.
 *
 * A note on names, because they're confusing: an *entry* is a `JournalEntry`,
 * stored in the `journals` table (photos point at it with `journal_id`) — the
 * app was first built around entries alone. The journals in the sidebar
 * ("Journal", "Travel") came later and are `Notebook`s, in the `notebooks` table.
 */

// ─── Entries ─────────────────────────────────────────────────
export interface JournalEntry {
  id: string;
  title: string;
  /** The entry's text, as HTML from the editor. */
  content: string;
  /** The day the entry is about (the user can change it). ISO. */
  journal_date: string;
  created_at: string;
  updated_at: string;
  /** True while in Recently Deleted (and, with no text, once deleted for good). */
  deleted: boolean;
  // These three are optional only when they arrive from a server older than
  // sync protocol v3, which doesn't know them; the entry then keeps what it
  // had. Entries read from the local database always have all three.
  /** The journal it's filed in; `null` means the default one. */
  notebook_id?: string | null;
  bookmarked?: boolean;
  location?: EntryLocation | null;
}

/** What a new entry can start with. */
export interface NewEntryInput {
  title: string;
  content: string;
  journal_date: string;
  notebook_id?: string | null;
  location?: EntryLocation | null;
}

/** What's left to do for the open entry when the window closes. */
export interface EntryClosing {
  /** Edits not saved yet. */
  unsaved: Partial<JournalEntry> | null;
  /** Photos and videos that were taken out of it. */
  removedMedia: string[];
  /** It's a new entry that was left blank: throw it away. */
  discard: boolean;
}

/** Where an entry was written — what puts it on the Places map. */
export interface EntryLocation {
  /** A town, or whatever the user called the spot. */
  name: string;
  /** Region and country, e.g. "California, United States". May be empty. */
  detail: string;
  lat: number;
  lon: number;
}

// ─── Journals (notebooks) ────────────────────────────────────
/** The journal every entry is in unless moved. The same id on every device. */
export const DEFAULT_NOTEBOOK_ID = '00000000-0000-4000-8000-000000000001';

export interface Notebook {
  id: string;
  name: string;
  /** A key into NOTEBOOK_COLORS (renderer/lib/notebooks.ts). */
  color: string;
  /** A key into the journal icon set (same file). */
  icon: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted: boolean;
}

/** What the page may set on a journal. */
export interface NotebookInput {
  name: string;
  color: string;
  icon: string;
}

// ─── Photos and videos ───────────────────────────────────────
// They sync in two parts: this small record rides along with the entries, and
// the file itself moves separately (resumably) over the /api/media endpoints.

export type MediaKind = 'image' | 'video';

/** The record that syncs. */
export interface MediaRecord {
  id: string;
  journal_id: string;
  kind: MediaKind;
  mime: string;
  /** Size of the whole file; a transfer is complete at this many bytes. */
  bytes: number;
  /** Hex SHA-256 of the whole file, checked after a transfer. */
  sha256: string;
  created_at: string;
  updated_at: string;
  deleted: boolean;
}

/** How much of a file the server has — where an interrupted transfer resumes. */
export interface MediaStatus {
  id: string;
  bytes: number;
  uploaded: number;
  complete: boolean;
}

/** One attachment as the page sees it. */
export interface JournalMedia {
  id: string;
  journal_id: string;
  kind: MediaKind;
  mime: string;
  bytes: number;
  /** `journal-media://<id>`, usable directly as an <img> or <video> src. */
  url: string;
  /** False while the file is still downloading from the server. */
  available: boolean;
  created_at: string;
}

/** Photos from one day in the Pictures folder, offered as a suggestion. */
export interface PhotoMoment {
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  photos: SuggestedPhoto[];
}

export interface SuggestedPhoto {
  path: string;
  /** When it was taken (from the photo), or else the file's modified time. ISO. */
  takenAt: string;
  /** A small JPEG data URL for the suggestion card. */
  thumb: string;
  /** Where it was taken. Null if it doesn't say, or it's only online (OneDrive) and hasn't been read. */
  lat: number | null;
  lon: number | null;
}

// ─── Export ──────────────────────────────────────────────────
export type ExportFormat = 'markdown' | 'text' | 'json';

/** One file holding every entry, or one file per entry. */
export type ExportLayout = 'single' | 'per-entry';

export interface ExportOptions {
  /** Which entries, or `null` for all of them. */
  ids: string[] | null;
  format: ExportFormat;
  layout: ExportLayout;
  /** Copy the photos and videos alongside the text. */
  includeMedia: boolean;
}

export interface ExportResult {
  /** The user closed the save dialog — not an error. */
  canceled: boolean;
  /** The file or folder that was written. */
  path: string;
  entryCount: number;
  fileCount: number;
  /** Attachments left out because they haven't downloaded to this device yet. */
  missingMediaCount: number;
}

// ─── Sync ────────────────────────────────────────────────────
/** What the app sends to the server's /api/sync. */
export interface SyncRequest {
  /** The server's clock at the last sync; null to be sent everything. */
  lastSyncTimestamp: string | null;
  entries: JournalEntry[];
  media?: MediaRecord[];
  notebooks?: Notebook[];
}

/** What comes back: everything changed on other devices since then. */
export interface SyncResponse {
  entries: JournalEntry[];
  media: MediaRecord[];
  /** Missing from a server older than protocol v3 — that's how one is spotted. */
  notebooks?: Notebook[];
  serverTimestamp: string;
  /** True if this is everything the server has, not just what changed. (From server 1.2.) */
  complete?: boolean;
  /** Entries edited on two devices at once; the later edit won. */
  conflicts: unknown[];
}

export interface AuthResponse {
  token: string;
  userId: string;
  expiresAt: string;
}

export interface SyncStatus {
  online: boolean;
  lastSync: string | null;
  /** Changes not yet sent to the server. */
  pendingCount: number;
  syncing: boolean;
  /** Why the last sync failed, or null if it didn't. */
  error: string | null;
  /** Files still to upload or download. */
  pendingMediaCount: number;
  /** The file moving right now, for the progress display. */
  transfer: MediaTransferProgress | null;
  /** The server predates protocol v3: journals, bookmarks and places wait here until it's updated. */
  serverOutdated: boolean;
}

export interface MediaTransferProgress {
  id: string;
  kind: MediaKind;
  direction: 'upload' | 'download';
  done: number;
  total: number;
}

// ─── The window ──────────────────────────────────────────────
/** The colours of what's on screen, so the window's own parts can match. */
export interface WindowChrome {
  /** The surface behind the caption buttons. */
  color: string;
  /** The caption buttons' glyphs. */
  symbolColor: string;
}

// ─── window.electronAPI ──────────────────────────────────────
/**
 * Everything the page can ask of the main process (see preload/index.cts and
 * main/ipcHandlers.ts). The page has no Node or database access of its own.
 */
export interface ElectronAPI {
  /** 'win32', 'darwin' (macOS) or 'linux'. */
  platform: string;

  // Entries
  entryList: () => Promise<JournalEntry[]>;
  entryCreate: (entry: NewEntryInput) => Promise<JournalEntry>;
  entryUpdate: (id: string, updates: Partial<JournalEntry>) => Promise<JournalEntry>;
  /**
   * Finish with the open entry because the window is closing. This one blocks
   * until it's done: an ordinary (async) call might never arrive.
   */
  entryCloseSync: (id: string, closing: EntryClosing) => { ok: boolean; error?: string };
  /** Move to Recently Deleted, where it keeps its words for 30 days. */
  entryDelete: (id: string) => Promise<void>;
  /** Entries in Recently Deleted, most recently deleted first. */
  entryListDeleted: () => Promise<JournalEntry[]>;
  entryRestore: (id: string) => Promise<JournalEntry | null>;
  /** Delete for good: words, place and photos are erased on every device. */
  entryPurge: (id: string) => Promise<void>;
  /** Called after a sync brings in changes, so the list reloads. Returns an unsubscribe function. */
  onEntriesChanged: (callback: () => void) => () => void;

  // Journals
  notebookList: () => Promise<Notebook[]>;
  notebookCreate: (input: NotebookInput) => Promise<Notebook>;
  notebookUpdate: (id: string, input: NotebookInput) => Promise<Notebook>;
  /** Its entries go to Recently Deleted. */
  notebookDelete: (id: string) => Promise<void>;

  // Photos and videos. `sourcePath` is a file on disk: the main process copies
  // it in, so a large video never has to pass through the page.
  mediaAdd: (journalId: string, sourcePath: string) => Promise<JournalMedia>;
  mediaList: (journalId: string) => Promise<JournalMedia[]>;
  /** Every attachment of every entry, for the photo collages on entry cards. */
  mediaListAll: () => Promise<JournalMedia[]>;
  mediaDelete: (id: string) => Promise<void>;
  /** Where a photo was taken, read from the file. */
  mediaGeotag: (id: string) => Promise<{ lat: number; lon: number } | null>;
  /** The same, for a photo not yet added. */
  fileGeotag: (sourcePath: string) => Promise<{ lat: number; lon: number } | null>;
  /** Recent days in the Pictures folder. Only once the user has switched it on. */
  suggestionsRecentPhotos: () => Promise<PhotoMoment[]>;
  /** The path on disk behind a File from a file picker or a drop. */
  mediaPathForFile: (file: File) => string;

  // Sync
  syncTrigger: () => Promise<{ success: boolean; message: string }>;
  syncGetStatus: () => Promise<SyncStatus>;
  onSyncStatusChange: (callback: (status: SyncStatus) => void) => () => void;

  // Lock. (The "pin" is a password: the name is older than that.)
  lock: () => Promise<void>;
  unlock: (password: string) => Promise<{ success: boolean }>;
  setPin: (password: string) => Promise<void>;
  hasPin: () => Promise<boolean>;
  onLockTriggered: (callback: () => void) => () => void;
  /**
   * About to open a dialog (file picker, save dialog). It takes focus from the
   * window, which would otherwise look like the user leaving and lock the
   * journal. The hold ends when the window gets focus back.
   */
  lockHoldForDialog: () => Promise<void>;
  /** Windows Hello or Touch ID. */
  biometricAvailable: () => Promise<boolean>;
  biometricVerify: (reason?: string) => Promise<boolean>;

  // Export
  exportRun: (options: ExportOptions) => Promise<ExportResult>;
  /** Show the finished export in Explorer / Finder / the file manager. */
  exportReveal: (target: string) => Promise<void>;

  // Settings (stored in the local database)
  settingsGet: (key: string) => Promise<string | null>;
  settingsSet: (key: string, value: string) => Promise<void>;

  // Account
  authLogin: (serverUrl: string, username: string, password: string) => Promise<AuthResponse>;
  authRegister: (serverUrl: string, username: string, password: string) => Promise<AuthResponse>;
  authIsConfigured: () => Promise<boolean>;

  // The window
  windowSetChrome: (chrome: WindowChrome) => Promise<void>;
  appVersion: () => Promise<string>;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}

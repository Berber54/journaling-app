// ─── Journal Entry ───────────────────────────────────────────
export interface JournalEntry {
  id: string;
  title: string;
  content: string;
  journal_date: string;
  created_at: string;
  updated_at: string;
  deleted: boolean;
  // ── Protocol v3 metadata ──
  // Optional on the wire: a server older than v3 neither stores nor returns
  // them, and an entry that arrives without one keeps the value already here
  // (see upsertFromServer). Entries read from the local database always have
  // all three.
  /** The journal (notebook) the entry is filed in. `null` = the default Journal. */
  notebook_id?: string | null;
  bookmarked?: boolean;
  /** Where it was written, or `null`. */
  location?: EntryLocation | null;
}

// ─── Places ──────────────────────────────────────────────────
/** A place attached to an entry — what puts it on the Places map. */
export interface EntryLocation {
  /** What the entry shows: a town, or whatever the user called the spot. */
  name: string;
  /** Region and country, e.g. "California, United States". May be empty. */
  detail: string;
  lat: number;
  lon: number;
}

// ─── Journals (notebooks) ────────────────────────────────────
// Apple's Journal files entries into several journals ("Travel", "Family").
// In this codebase an *entry* has always been called a "journal" (the table is
// `journals`, media rows point at it with `journal_id`), so the collection an
// entry is filed in is called a notebook here. The interface says "Journal".

/** The journal every entry belongs to unless it's moved. Same id on every device. */
export const DEFAULT_NOTEBOOK_ID = '00000000-0000-4000-8000-000000000001';

export interface Notebook {
  id: string;
  name: string;
  /** A key into NOTEBOOK_COLORS (renderer). */
  color: string;
  /** A key into the journal icon set (renderer). */
  icon: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted: boolean;
}

/** What the renderer may set on a journal. */
export interface NotebookInput {
  name: string;
  color: string;
  icon: string;
}

/** Photos taken on one day, offered as a starting point for an entry. */
export interface PhotoMoment {
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  photos: SuggestedPhoto[];
}

export interface SuggestedPhoto {
  path: string;
  /** When it was taken (EXIF), or the file's modified time. ISO. */
  takenAt: string;
  /** A small JPEG data URL for the suggestion card. */
  thumb: string;
  lat: number | null;
  lon: number | null;
}

// ─── Journal Image ───────────────────────────────────────────
export interface JournalImage {
  id: string;
  journal_id: string;
  data: string; // data: URL (base64-encoded image)
  created_at: string;
}

// An image as it travels over the sync protocol. `data` is empty for a
// tombstone (deleted = true). See ARCHITECTURE §8.
export interface SyncImage {
  id: string;
  journal_id: string;
  data: string;
  created_at: string;
  updated_at: string;
  deleted: boolean;
}

// ─── Media (protocol v2) ─────────────────────────────────────
// Photos and videos are two separate things on the wire: a small metadata
// record that rides along in the sync payload, and the bytes themselves, which
// move over the resumable /api/media endpoints and are stored as files on disk.
// v1 base64'd images into the sync JSON, which could never carry video.

export type MediaKind = 'image' | 'video';

/** The metadata record that syncs. Bytes are transferred separately. */
export interface MediaRecord {
  id: string;
  journal_id: string;
  kind: MediaKind;
  mime: string;
  /** Full size of the finished file; a transfer is complete at this many bytes. */
  bytes: number;
  /** Hex sha256 of the finished file — the integrity check after a transfer. */
  sha256: string;
  created_at: string;
  updated_at: string;
  deleted: boolean;
}

/** How much of a file the far end holds — the resume cursor. */
export interface MediaStatus {
  id: string;
  bytes: number;
  uploaded: number;
  complete: boolean;
}

/** One attachment as the renderer sees it. */
export interface JournalMedia {
  id: string;
  journal_id: string;
  kind: MediaKind;
  mime: string;
  bytes: number;
  /** `journal-media://<id>` — usable straight as an <img>/<video> src. */
  url: string;
  /** False while the bytes are still downloading from the server. */
  available: boolean;
  created_at: string;
}

// ─── Export ──────────────────────────────────────────────────
// Entries leave the app as plain files so they can be handed to anything that
// reads text — an external LLM, another journal, a backup folder. Nothing about
// this touches the server: the local database already holds every entry.

export type ExportFormat = 'markdown' | 'text' | 'json';

/** One file holding every entry, or one file per entry. */
export type ExportLayout = 'single' | 'per-entry';

export interface ExportOptions {
  /** Entry ids to export, or `null` for every (non-deleted) entry. */
  ids: string[] | null;
  format: ExportFormat;
  layout: ExportLayout;
  /** Copy the referenced photos and videos alongside the text. */
  includeMedia: boolean;
}

export interface ExportResult {
  /** True when the user dismissed the save/folder dialog — not an error. */
  canceled: boolean;
  /** The file (single, no media) or the folder that was written. */
  path: string;
  entryCount: number;
  fileCount: number;
  /** Attachments left out because their bytes haven't synced to this device. */
  missingMediaCount: number;
}

// ─── Sync Payloads ───────────────────────────────────────────
export interface SyncRequest {
  lastSyncTimestamp: string | null;
  entries: JournalEntry[];
  /** v1 inlined image bytes here. Sent only by old clients. */
  images?: SyncImage[];
  media?: MediaRecord[];
  /** v3: journals created, renamed or deleted on this device. */
  notebooks?: Notebook[];
}

export interface SyncResponse {
  entries: JournalEntry[];
  /** Always empty from a v2 server — bytes come from /api/media instead. */
  images: SyncImage[];
  media: MediaRecord[];
  /** Present only from a v3 server — its absence is how an old server is spotted. */
  notebooks?: Notebook[];
  serverTimestamp: string;
  conflicts: ConflictRecord[];
}

export interface ConflictRecord {
  entryId: string;
  clientUpdatedAt: string;
  serverUpdatedAt: string;
  resolution: 'server_wins' | 'client_wins';
}

// ─── Auth ────────────────────────────────────────────────────
export interface AuthRequest {
  username: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  userId: string;
  expiresAt: string;
}

// ─── API Error ───────────────────────────────────────────────
export interface ApiError {
  error: string;
  message: string;
  statusCode: number;
}

// ─── Sync Status ─────────────────────────────────────────────
export interface SyncStatus {
  online: boolean;
  lastSync: string | null;
  pendingCount: number;
  syncing: boolean;
  /** Files whose bytes still have to move, in either direction. */
  pendingMediaCount: number;
  /** The transfer currently in flight, for progress display. */
  transfer: MediaTransferProgress | null;
  /**
   * The server answered but predates protocol v3: entries and photos sync,
   * journals, bookmarks and places wait here until it's updated.
   */
  serverOutdated: boolean;
}

export interface MediaTransferProgress {
  id: string;
  kind: MediaKind;
  direction: 'upload' | 'download';
  /** Bytes moved so far, out of `total`. */
  done: number;
  total: number;
}

// ─── Window chrome ───────────────────────────────────────────
/** What the renderer tells the main process about the window's own colours. */
export interface WindowChrome {
  /** Background behind the caption buttons — the surface currently on screen. */
  color: string;
  /** Glyph colour of the caption buttons. */
  symbolColor: string;
}

/** What a new entry can start with. */
export interface NewEntryInput {
  title: string;
  content: string;
  journal_date: string;
  notebook_id?: string | null;
  location?: EntryLocation | null;
}

// ─── IPC Channel Types ──────────────────────────────────────
export interface ElectronAPI {
  /** process.platform: 'win32', 'darwin' or 'linux'. */
  platform: string;
  // Journals
  journalGetAll: () => Promise<JournalEntry[]>;
  journalGetById: (id: string) => Promise<JournalEntry | null>;
  journalCreate: (entry: NewEntryInput) => Promise<JournalEntry>;
  journalUpdate: (id: string, updates: Partial<JournalEntry>) => Promise<JournalEntry>;
  /**
   * Blocking write, for the one moment an async one can't be trusted: the
   * window unloading. It returns only after the row is on disk, so the words
   * typed just before closing the window are never dropped.
   */
  journalUpdateSync: (id: string, updates: Partial<JournalEntry>) => { ok: boolean; error?: string };
  /** Move to Recently Deleted (a tombstone that keeps its words for 30 days). */
  journalDelete: (id: string) => Promise<void>;
  /** Entries in Recently Deleted, newest deletion first. */
  journalGetDeleted: () => Promise<JournalEntry[]>;
  /** Bring an entry back from Recently Deleted. */
  journalRestore: (id: string) => Promise<JournalEntry | null>;
  /** Delete for good: words, place and photos are wiped, on every device. */
  journalPurge: (id: string) => Promise<void>;
  // Fired (main→renderer) after a sync pulls entries down, so the list reloads.
  onJournalsChanged: (callback: () => void) => () => void;

  // Journals (notebooks)
  notebookList: () => Promise<Notebook[]>;
  notebookCreate: (input: NotebookInput) => Promise<Notebook>;
  notebookUpdate: (id: string, input: NotebookInput) => Promise<Notebook>;
  /** Delete a journal; its entries go to Recently Deleted. */
  notebookDelete: (id: string) => Promise<void>;

  // Media (images + video). `sourcePath` is a real path on disk, so a 2 GB
  // video never has to cross the IPC bridge or become a base64 string.
  mediaAdd: (journalId: string, sourcePath: string) => Promise<JournalMedia>;
  mediaList: (journalId: string) => Promise<JournalMedia[]>;
  /** Every live attachment across all entries — feeds the entry cards' photo collages. */
  mediaListAll: () => Promise<JournalMedia[]>;
  mediaDelete: (id: string) => Promise<void>;
  /** GPS position stored in a photo (EXIF), or null. Read from the file, never synced. */
  mediaGeotag: (id: string) => Promise<{ lat: number; lon: number } | null>;
  /** GPS position stored in a photo on disk that isn't in the journal yet. */
  fileGeotag: (sourcePath: string) => Promise<{ lat: number; lon: number } | null>;

  // Suggestions — photos from the Pictures folder, grouped by day. Only called
  // after the user has turned the suggestion on; nothing is read before that.
  suggestionsRecentPhotos: () => Promise<PhotoMoment[]>;
  /** Filesystem path behind a File from an <input type="file">. */
  mediaPathForFile: (file: File) => string;

  // Sync
  syncTrigger: () => Promise<{ success: boolean; message: string }>;
  syncGetStatus: () => Promise<SyncStatus>;
  onSyncStatusChange: (callback: (status: SyncStatus) => void) => () => void;

  // Lock (the secret is now an arbitrary passphrase, not just digits)
  lock: () => Promise<void>;
  unlock: (password: string) => Promise<{ success: boolean }>;
  setPin: (password: string) => Promise<void>;
  hasPin: () => Promise<boolean>;
  isLocked: () => Promise<boolean>;
  onLockTriggered: (callback: () => void) => () => void;
  /**
   * About to open one of the app's own dialogs (file picker, colour picker,
   * save dialog). Those take focus from the window, which would otherwise read
   * as "the user left" and lock the journal mid-task. The hold ends the next
   * time the window regains focus.
   */
  lockHoldForDialog: () => Promise<void>;

  // Biometric unlock (Windows Hello — fingerprint / face / device PIN)
  biometricAvailable: () => Promise<boolean>;
  biometricVerify: (reason?: string) => Promise<boolean>;

  // Export — write entries out as files (Markdown / plain text / JSON)
  exportRun: (options: ExportOptions) => Promise<ExportResult>;
  /** Open the OS file manager on a finished export. */
  exportReveal: (target: string) => Promise<void>;

  // Settings
  settingsGet: (key: string) => Promise<string | null>;
  settingsSet: (key: string, value: string) => Promise<void>;
  settingsGetAll: () => Promise<Record<string, string>>;

  // Auth
  authLogin: (serverUrl: string, username: string, password: string) => Promise<AuthResponse>;
  authRegister: (serverUrl: string, username: string, password: string) => Promise<AuthResponse>;
  authIsConfigured: () => Promise<boolean>;

  // Window
  /** Recolour the caption buttons and native theme to match what's on screen. */
  windowSetChrome: (chrome: WindowChrome) => Promise<void>;
  appVersion: () => Promise<string>;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}

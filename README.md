# 📔 Custom Journal

A private, offline-first journaling app that syncs across all your devices via a self-hosted server.

> **Your thoughts stay yours.** No cloud services. No third-party servers. Just your devices and your Raspberry Pi.

---

## ✨ Features

- **Apple Journal Design** *(Windows)* — The Windows app is modelled on Apple's Journal for macOS and iPadOS 26: entry cards with photo collages, an Insights page with streaks, stats and a calendar, bookmarks, search, and Light / Dark / Automatic appearance. See [The Windows app](#-the-windows-app-apple-journal-design)
- **Never Loses the Last Words** — Every way of leaving an entry writes it to disk first: switching windows, locking, minimising, closing the window, or pressing Done. A failed write is retried automatically, and the editor says so until it succeeds
- **Cross-Platform** — Native apps for Windows and macOS (Linux and iPhone planned)
- **Offline-First** — Write anytime, anywhere. Entries sync when you're back online
- **Self-Hosted Sync** — Your Raspberry Pi is the server. Your data never leaves your network
- **Instant Lock** — Hotkey lock (Alt+L / Cmd+L), auto-lock on focus loss and minimize — immediately, or on Windows after a delay you choose (1 minute to 1 hour)
- **Passphrase Protection** — Any-character passphrase (min 6 chars), bcrypt-hashed. No content visible when locked
- **Windows Hello** — Optional fingerprint / face / device-PIN unlock (Windows)
- **Rich-Text Editor** — Bold, italic, underline, and text colors (the Windows app adds strikethrough and bulleted / numbered lists)
- **Placed Photos & Video** — Insert from the toolbar, then drag the file where you want it and pick how the text behaves around it: in line, wrapped, break text, behind or in front — just like Google Docs. Video plays in place
- **Media Sync That Handles Real Files** — Photos and videos sync to every device over resumable transfers. A 900 MB clip that loses wifi at 95% picks up where it stopped instead of starting over
- **Export to Files** — Write out all your entries or just the ones you pick, as Markdown, plain text or JSON. Hand the files to an AI tool of your choosing, move them into another app, or keep a readable backup. Runs entirely on your device
- **Editable Timestamps** — Backdate entries when importing from other journals
- **Auto-Sync** — Syncs on save, on reconnect, and every 5 minutes in the background
- **Collapsible Entry List** *(macOS, Linux)* — Fold the left sidebar down to a slim icon rail (or back) with the toggle or **Ctrl/Cmd + \\**, for a full-width writing surface. New entry, export, settings and sync stay one click away, and the app reopens the way you left it
- **Private Entry List** *(macOS, Linux)* — The sidebar shows title and date only. No snippet of what you wrote is ever displayed next to it. The Windows app shows Journal-style previews instead; switch off **Settings → Entries → Show Previews** there for titles and dates only
- **Colour Themes** *(macOS, Linux)* — Six dark palettes, switchable in Settings → Appearance: Midnight, **Pure Black** (true `#000`, for OLED), Graphite, Evergreen, Plum and Ember. Applies instantly, stays on that device

---

## 🏗️ Architecture

```
┌──────────────┐   ┌──────────────┐   ┌──────────────┐
│  Windows App │   │   Mac App    │   │ Linux (plan) │
│  (Electron)  │   │  (Electron)  │   │  (Electron)  │
└──────┬───────┘   └──────┬───────┘   └──────┬───────┘
       │                  │                  │
       │         REST API (Port 3377)        │
       └──────────────────┼──────────────────┘
                          │
                 ┌────────▼────────┐
                 │   RPi 5 Server  │
                 │  (Node.js API)  │
                 │  SQLite DB      │
                 └─────────────────┘
```

| Layer | Technology |
|-------|-----------|
| Server | Node.js 20 LTS, Express, SQLite (better-sqlite3) |
| Desktop Apps | Electron 33, React 19, TypeScript 5 |
| Auth | JWT (HS256, 24h expiry, refreshable) + bcrypt |
| Sync | Offline-first, last-write-wins conflict resolution |
| Export | Markdown / plain text / JSON, written locally — no server, no network |
| Theming | CSS variables per theme, selected by `data-theme` on `<html>`; the window's own background colour follows |
| Bundler | Vite 6 |
| Packaging | electron-builder (NSIS / DMG / AppImage+deb) |

---

## 📁 Project Structure

```
custom_journal/
├── ARCHITECTURE.md          ← Master reference (schema, API, sync protocol)
├── README.md                ← You are here
├── server/                  ← Raspberry Pi 5 server
│   ├── src/
│   │   ├── index.ts         # Express entry point
│   │   ├── database.ts      # SQLite setup + schema
│   │   ├── routes/          # Auth, journals, sync, health endpoints
│   │   ├── services/        # Business logic (auth, CRUD, sync)
│   │   └── middleware/      # JWT auth, error handling, logging
│   └── scripts/
│       ├── install.sh       # RPi installation script
│       └── journal_server.service  # systemd service
├── windows-app/             ← Windows Electron app
│   ├── src/main/            # Main process (Alt+L, blur-lock, IPC, export)
│   ├── src/renderer/        # React UI (components, hooks, styles)
│   ├── src/preload/         # Secure IPC bridge
│   ├── src/shared/themes.ts # Appearance modes + window colours (used by main *and* renderer)
│   └── AGENT-IMAGE-PLACEMENT-UPDATE.md  # Image placement: what changed + Windows test checklist
├── mac-app/                 ← macOS Electron app
│   ├── src/main/            # Main process (Cmd+L, dock, hiddenInset)
│   ├── src/renderer/        # React UI (+ titlebar drag regions)
│   └── entitlements.*.plist # macOS code signing
├── linux-app/               ← Linux Electron app (built and packaged on Arch)
│   ├── src/main/            # Main process (Alt+L, system tray, single-instance lock)
│   ├── src/renderer/        # React UI (identical to the Windows renderer)
│   ├── src/preload/         # Secure IPC bridge
│   ├── build/icons/         # PNG icon set — the tray reads these at runtime
│   ├── electron-builder.yml # pacman / AppImage / deb config
│   └── journal.desktop      # Freedesktop entry (manual / run-from-source installs)
└── iphone-app/              ← Planned (React Native / Swift)
    └── README.md
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js 20+** and **npm** installed on your development machine
- **Raspberry Pi 5** running Raspberry Pi OS Lite (64-bit) for the server
- The server and client devices must be on the same network (or port-forwarded)

### 1. Set Up the Server (Raspberry Pi)

```bash
# On your Raspberry Pi:
cd /opt
sudo mkdir journal_server && sudo chown $USER:$USER journal_server
cd journal_server

# Copy the server/ folder contents here, then:
npm install
npm run build

# Configure environment
cp .env.example .env
nano .env  # Set JWT_SECRET, PORT (default 3377), etc.
           # MEDIA_PATH is where photo/video bytes go (default ./data/media) —
           # point it at an external SSD if your SD card is small.
           # MAX_MEDIA_BYTES caps a single file (default 2 GB).

# Install as a systemd service
sudo cp scripts/journal_server.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable journal_server
sudo systemctl start journal_server

# .env is read once, at startup, and only the copy in this directory counts —
# so after any later edit to it:
sudo systemctl restart journal_server

# Verify
curl http://localhost:3377/api/health
# → {"status":"ok","version":"1.0.0","uptime":...}
```

> **Backups:** back up both the database (`DB_PATH`) *and* the media directory (`MEDIA_PATH`). Metadata without blobs leaves every device showing placeholders that never resolve; blobs without metadata are unaddressable files named by UUID.

### 2. Build a Desktop App

Each platform app follows the same pattern:

```bash
cd windows-app   # or mac-app, or linux-app

npm install
npx @electron/rebuild   # Rebuild native modules for Electron

# Development
npm run dev              # Starts Vite + Electron in dev mode

# Production build
npm run package          # Creates installer in dist-electron/
```

#### Arch Linux

The Linux app is built and tested on Arch. Install the toolchain first:

```bash
# Build toolchain — base-devel and python compile better-sqlite3 against Electron's headers
sudo pacman -S --needed nodejs npm base-devel python git

# fpm (which electron-builder uses for the .pacman and .deb targets) ships a
# bundled Ruby 2.3 linked against libcrypt.so.1, which Arch replaced with
# libcrypt.so.2. Without this the build dies with:
#   ruby: error while loading shared libraries: libcrypt.so.1
sudo pacman -S --needed libxcrypt-compat

# Only needed to *run* the AppImage artifact
sudo pacman -S --needed fuse2
```

> You do **not** need `dpkg` — electron-builder builds the `.deb` through its own
> bundled fpm. `imagemagick` is only needed if you want to regenerate
> `build/icons/` from `build/icon.png`; the icon set is already committed.

Then build:

```bash
cd linux-app
npm install
npx @electron/rebuild   # REQUIRED — see the note below
npm run package
```

`npx @electron/rebuild` is a genuine prerequisite here, not a formality.
`better-sqlite3` is a native (non-N-API) addon, so it must be compiled against
Electron 33's ABI. Packaging will **not** do it for you — `electron-builder.yml`
sets `npmRebuild: false`, because electron-builder's own bundled rebuild step
hangs forever at `preparing moduleName=bcrypt` on Node 26. Verify it worked:

```bash
nm -D node_modules/better-sqlite3/build/Release/better_sqlite3.node \
  | grep -o 'node_register_module_v[0-9]*'
# → node_register_module_v130
```

`130` is Electron 33's ABI. Any other value means the module was built against
your system Node instead, and the app will die with a `NODE_MODULE_VERSION`
error on the first database call.

`bcrypt` is an N-API addon (`napi_register_module_v1`) and is ABI-independent, so
it never needs rebuilding.

> **On Node 26 the `npx @electron/rebuild` CLI itself crashes** before it does any
> work, with `ReferenceError: require is not defined in ES module scope` from
> `node_modules/yargs/yargs`. The library is fine — only its CLI wrapper is
> broken. Drive it through its API instead:
>
> ```bash
> cat > rebuild.cjs <<'EOF'
> const { rebuild } = require('@electron/rebuild');
> rebuild({
>   buildPath: __dirname,
>   electronVersion: require('electron/package.json').version,
>   force: true,
> }).then(() => console.log('rebuild ok'))
>   .catch((e) => { console.error(e); process.exit(1); });
> EOF
> node rebuild.cjs && rm rebuild.cjs
> ```
>
> Expect it to sit on `better-sqlite3` for several minutes — it compiles the full
> SQLite amalgamation. Confirm with the `nm -D` check above.

`npm run package` writes three artifacts to `dist-electron/`:

| Artifact | Install |
|---|---|
| `Journal-1.0.0-linux-x64.pacman` | `sudo pacman -U dist-electron/Journal-1.0.0-linux-x64.pacman` |
| `Journal-1.0.0-linux-x86_64.AppImage` | `chmod +x` and run — no install, needs `fuse2` |
| `Journal-1.0.0-linux-amd64.deb` | `sudo dpkg -i …` on a Debian/Ubuntu box |

The pacman package is named `journal` (not `custom-journal-linux`), so
`pacman -Ql journal` and `sudo pacman -R journal` both work. It installs into
`/opt/Journal`; the post-install script symlinks `/usr/bin/journal` → `/opt/Journal/journal`
to put it on `$PATH`, and the post-remove script deletes that symlink again.
Uninstalling leaves `~/.config/Journal/` alone — your entries and media survive.

> **x64 only.** `better-sqlite3` and `bcrypt` are native modules and
> electron-builder cannot cross-compile them; an arm64 artifact has to be built
> *on* an arm64 machine, not by adding `arm64` to the target list.

**Desktop environment notes**

- **Tray icon on GNOME** — GNOME Shell has no built-in StatusNotifierItem host, so
  the tray icon will not appear until you install
  `gnome-shell-extension-appindicator` and enable *AppIndicator and
  KStatusNotifierItem Support* in Extensions. KDE Plasma, XFCE and Cinnamon work
  out of the box.
- **Alt+L on Wayland** — compositors do not hand out global key grabs directly, so
  Electron routes the shortcut through the XDG global-shortcuts portal. If it is
  unavailable the console logs `Alt+L not registered` and the app falls back to
  locking on blur, on minimize, and from the tray menu. Force an X11 comparison
  run with `ELECTRON_OZONE_PLATFORM_HINT=x11 npm run dev`.
- **Export dialogs** — under Wayland these go through the XDG desktop portal.
  Install `xdg-desktop-portal` plus a backend (`xdg-desktop-portal-gtk` or
  `-kde`), or you get a bare GTK fallback dialog. The export panel's *Reveal*
  action additionally needs a file manager registered for `inode/directory`;
  without one it is a silent no-op, though the export itself still succeeded.

### 3. First Launch

1. Launch the app → you'll be prompted to **create a password** (at least 6 characters — letters, numbers and symbols all work)
2. Open **Settings** → enter your server URL (e.g., `http://192.168.1.50:3377`)
3. **Register** a new account or **Login** with existing credentials
4. While you're in Settings, pick a **theme** under Appearance (Midnight, Pure Black, … on macOS and Linux; Automatic, Light or Dark on Windows)
5. Start journaling! Entries auto-sync in the background

---

## 🔒 Security

| Feature | Implementation |
|---------|---------------|
| Local passphrase | Any-character passphrase (min 6), bcrypt-hashed (12 rounds), stored in local SQLite |
| Biometric unlock | Windows Hello via WinRT `UserConsentVerifier` (opt-in; passphrase always remains a fallback) |
| Lock triggers | Alt+L / Cmd+L hotkey, window blur, window minimize (Windows: immediately by default, or after the delay set in Settings → Lock → Require Password) |
| Lock screen | Full-window overlay — no content leaks. macOS/Linux blur the page behind it (`backdrop-filter: blur(20px)`); Windows covers it with an opaque screen and hides the page underneath outright (`visibility: hidden` + `inert`) |
| Server auth | JWT (HS256) with 24h expiry, auto-refresh on 401 (a recently-expired token can be exchanged for a new one) |
| Password storage | bcrypt (12 rounds) on server |
| Context isolation | Electron contextIsolation on + nodeIntegration off; renderer talks to the OS only through a locked-down preload bridge |
| Data at rest | Local SQLite in Electron's userData directory |
| Exported files | Ordinary files outside the app's protection — not covered by the passphrase lock. Nothing is ever written without a save dialog you drove |

---

## 🔄 Sync Protocol

- **Strategy**: Offline-first with last-write-wins conflict resolution
- **Comparison key**: `updated_at` timestamp (ISO 8601 UTC)
- **Sync triggers**:
  1. After each create / edit / delete (debounced 3 seconds)
  2. On network reconnect (and once at startup as soon as the server is reachable)
  3. Every 5 minutes (background)
  4. Manual "Sync Now" button
  5. Right after login or account registration

When offline, all changes are saved locally with `synced=0`. When the network returns they are pushed automatically. If a conflict exists (same entry edited on two devices), the version with the later `updated_at` wins.

**Photos and video sync in two phases** (protocol v2):

1. **Metadata** — entries and a short description of each file (id, kind, size, checksum) go up and down in one small `POST /api/sync`. This payload never contains file bytes, so it stays around a kilobyte no matter how much media you have.
2. **Bytes** — each file transfers over `/api/media` in 8 MB chunks, streamed straight to disk on both ends and **resumable**: every transfer asks where it got to and continues from there. Nothing is ever held whole in memory, which is what makes video possible on a Raspberry Pi.

A file arrives on another device as a correctly-sized "Downloading…" placeholder in exactly the right spot, and fills in — playable, if it's a video — the moment its bytes land. No reopening the entry.

> **Upgrading from an earlier build?** Your existing photos are migrated automatically on both the server and each device, keeping their ids so entries keep pointing at them. Update the server first: a new app talking to an old server refuses to sync rather than quietly leaving your media behind.

---

## 📤 Exporting Your Journal

Your entries can leave the app as ordinary files — to feed to an AI tool of your choosing, to move into another app, or just to keep somewhere readable.

**Where to start it**

| From | What gets ticked |
|---|---|
| Sidebar → **Export journals** | every entry |
| An open entry → **Export this entry** | just that one |
| Settings → Export → **Export journals…** | every entry |

The panel then lets you tick and untick individual entries, grouped by month.

**Options**

| Choice | Options |
|---|---|
| Format | **Markdown** (`.md`) — headings, dates, bold/italic preserved · **Plain text** (`.txt`) — just the words · **JSON** (`.json`) — every field, including the original HTML, for scripts |
| Layout | **One file with every entry** (oldest first, separated by rules) or **one file per entry** (`2025-07-14-rain-on-the-roof.md`) |
| Photos and videos | Off by default. On, they're copied into a `media/` folder beside the text and linked from it |

One file with no attachments gives you a save dialog and a single file exactly where you point it. Anything else asks for a folder and creates a dated `journal-export-…/` inside it.

**Worth knowing**

- **Nothing is uploaded.** The export is written from this device's own database — no server, no network. It works offline.
- **Entries come out oldest first**, whatever order you ticked them in, so a model reading them sees your journal in the order you lived it.
- **An attachment that hasn't synced to this device yet can't be exported.** It's flagged in the panel and marked in the text rather than written as a link to a file that isn't there.
- **Exported files are outside the app's lock.** Deleting an entry later doesn't touch a copy you already exported.

---

## 🪟 The Windows App: Apple Journal Design

From version 1.1, the Windows app is modelled on Apple's **Journal** for macOS and iPadOS 26. The macOS and Linux apps keep the design described under [Appearance](#-appearance) for now. All three read and write exactly the same entries, so they sync with each other as before.

**Appearance.** *Automatic* follows Windows' light or dark mode, and switches when Windows does. *Light* or *Dark* fixes it. Set it in **Settings → Appearance**; it's stored on this PC only.

**Sidebar.** It holds:
- an **Insights** card: your current streak, entries this year and days journaled;
- a **Photos** card: your most recent photo, which lists every entry with photos or videos when clicked;
- **All Entries** and **Bookmarked**.

The sidebar hides completely with its toolbar button or **Ctrl + \\**, and the app remembers whether it was open.

**Entries.** Each entry is a card: its title, the first few lines, and a collage of up to four photos (a single photo sits beside the words). Cards are newest first and grouped by month. Right-click a card, or use its **…** button, to edit, bookmark, export or delete it. To show titles and dates only, so nothing you wrote is on screen if someone glances over, switch off **Settings → Entries → Show Previews**.

**Bookmarks** live in each entry's **…** menu. They're kept on this PC and don't sync.

**Insights** shows:
- your current streak;
- your longest and most recent daily streaks, and your longest and previous weekly streaks;
- an entries chart for all time or any single year;
- when in the day you tend to write;
- the total words you've written and days you've journaled;
- a calendar of your entries.

All of it is computed on your PC from the entries already there.

**Editor.**
- The toolbar holds **Undo** and **Redo**, **Photo**, **Video** and **Date**, then **Aa** for formatting (bold, italic, underline, strikethrough, lists and colours), **…** (bookmark, change date, export, delete) and **✓ Done**.
- A brand-new entry left empty is discarded when you leave it, so blank entries never pile up.

**Lock.** **Settings → Lock → Require Password** decides how soon leaving the window locks the journal: *Immediately* (the default), or after 1, 5 or 15 minutes, or an hour. Coming back before then cancels the lock. **Alt + L** always locks at once. Locking never closes an open entry: after you unlock, it's exactly where you left it, caret and undo history included.

**Saving.** Entries save as you type, after a short pause. Every way of leaving also writes immediately: switching windows, locking, minimising, closing the window, Done, opening another entry, or **Ctrl + S**. Closing the window uses a blocking write, so the app doesn't finish closing until your last words are on disk. If a write ever fails, the editor shows *Not saved yet — retrying*, tries again every few seconds, and keeps your edits until it succeeds.

| Shortcut | Action |
|---|---|
| **Ctrl + N** | New entry |
| **Ctrl + F** | Search entries |
| **Ctrl + S** | Save now |
| **Ctrl + B / I / U** | Bold / italic / underline |
| **Ctrl + Z / Ctrl + Y** | Undo / redo |
| **Ctrl + \\** | Show or hide the sidebar |
| **Ctrl + ,** | Settings |
| **Alt + L** | Lock the journal |

---

## 🎨 Appearance

**The entry list folds away.** The « button in the sidebar header — or **Ctrl + \\** (**Cmd + \\** on macOS) — collapses it to a 56px rail, giving the editor the full window. The rail keeps the buttons that matter: new entry, export, settings, and the sync dot. Press it again (or click ») to bring the list back. The app remembers the state per device, so it opens the way you left it.

The list itself shows **title and date only**. It deliberately shows no preview of an entry's text — an open journal shouldn't put yesterday's words on screen beside today's.

**Six themes**, in **Settings → Appearance**:

| Theme | Background | Notes |
|---|---|---|
| **Midnight** *(default)* | `#060a15` | Deep navy with a blue accent — the original look |
| **Pure Black** | `#000000` | True black, no tint. Sidebar and page are the same black, split by a single hairline; the lock screen's coloured glow is switched off so nothing breaks it. The one to pick for an OLED panel |
| **Graphite** | `#101011` | Neutral charcoal with teal |
| **Evergreen** | `#060f0b` | Forest green, low glare |
| **Plum** | `#0b0714` | Dark violet |
| **Ember** | `#100a06` | Warm sepia and burnt orange |

Picking one repaints every surface immediately — no restart. The choice is **local to that device** (it lives beside your other settings, not in your journal), so a laptop can be pure black while the desktop stays navy. The window itself opens in the theme's colour, so there's no flash of the wrong background at launch.

---

## 🖥️ Platform Specifics

### Windows
- No separate title strip: each pane's toolbar is the title bar, and Windows draws the minimise / maximise / close buttons over its top-right corner, recoloured to match whatever is under them (`titleBarStyle: 'hidden'` + `titleBarOverlay`)
- Alt+L lock hotkey, Ctrl+\\ sidebar toggle, plus the shortcuts listed under [The Windows app](#-the-windows-app-apple-journal-design)
- NSIS installer (`.exe`) — pinnable to taskbar, shows in Start Menu/Search
- App quits on window close
- `JOURNAL_USER_DATA=<folder>` starts the app on a separate data folder — database, media, settings and all — so changes can be tried without going near your real journal

### macOS
- Hidden titlebar with inset traffic lights (`titleBarStyle: 'hiddenInset'`) — the collapsed rail takes over as the drag region and clears the traffic lights
- Cmd+L lock hotkey, Cmd+\\ sidebar toggle
- DMG packaging — drag to Applications
- Stays in dock when window closed (standard macOS behavior)
- Dock badge shows unsynced entry count

### Linux
- Standard window frame, Alt+L lock hotkey, Ctrl+\\ sidebar toggle
- System tray icon with Show/Hide, Sync Now, Quit menu — *Sync Now* calls the sync
  engine directly in the main process, so it works while the window is hidden
- Close minimizes to tray (app keeps running); the tray's *Quit* is what actually exits
- Second launch focuses the running window instead of opening a duplicate
  (`requestSingleInstanceLock`) — important because the app lives in the tray
- `--hidden` flag for autostart support (see below)
- `.pacman` (Arch), AppImage (portable) and `.deb` packages
- `.desktop` file for application launcher integration; WM_CLASS is `journal`,
  set by the executable name rather than `app.setName()`
- **No biometric unlock** — Linux has no standard, universally available biometric
  API, so it is stubbed to report unavailable and the password is always used.
  The fingerprint button and the Settings *Security* section hide themselves.
- User data lives in `~/.config/Journal/` (database *and* media store)

To start hidden in the tray on login, drop this in `~/.config/autostart/journal.desktop`:

```ini
[Desktop Entry]
Name=Journal
Comment=Private journaling app (autostart)
Exec=journal --hidden
Icon=journal
Type=Application
Categories=Office;Utility;
StartupWMClass=journal
X-GNOME-Autostart-enabled=true
Terminal=false
Hidden=false
```

---

## 📡 API Reference

**Base URL**: `http://<server-ip>:3377/api`

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/health` | No | Server health check |
| POST | `/auth/register` | No | Create account |
| POST | `/auth/login` | No | Login |
| POST | `/auth/refresh` | Yes | Refresh JWT token |
| GET | `/journals` | Yes | List entries (`?since=<iso>` for delta) |
| GET | `/journals/:id` | Yes | Get single entry |
| POST | `/journals` | Yes | Create entry (client-generated UUID) |
| PUT | `/journals/:id` | Yes | Update entry |
| DELETE | `/journals/:id` | Yes | Soft-delete entry |
| POST | `/sync` | Yes | Bidirectional sync — entries + media **metadata** (no bytes) |
| GET | `/media/:id/status` | Yes | How much of a file the server holds (the resume cursor) |
| PUT | `/media/:id?offset=N` | Yes | Upload raw bytes from byte N — resumable, streamed to disk |
| GET | `/media/:id` | Yes | Download a file, whole or by `Range` (what video seeking uses) |

See [ARCHITECTURE.md](ARCHITECTURE.md) §7 for full request/response schemas, and §8 for the sync protocol.

> Export is not in this table on purpose — it never touches the server. Entries are written to files straight from the device's own database, so it works offline. See [ARCHITECTURE.md](ARCHITECTURE.md) §11.

---

## 🛣️ Roadmap

- [x] Architecture & design system
- [x] Server implementation (API, auth, sync engine)
- [x] Windows desktop app
- [x] macOS desktop app
- [x] Linux desktop app (Arch — pacman, AppImage and deb artifacts)
- [x] Rich-text editor with formatting toolbar (bold/italic/underline/color)
- [x] Image attachments — synced to the server and mirrored to every device
- [x] Google-Docs-style image placement — drag to position, corner-resize, five text-wrapping modes
- [x] Video attachments — placed and played inline, synced like photos
- [x] Resumable media transfers — interrupted uploads and downloads continue instead of restarting
- [x] Export entries to Markdown / plain text / JSON files, all or a selected few
- [x] Windows Hello biometric unlock
- [x] Collapsible entry list (icon rail + Ctrl/Cmd + \\)
- [x] Colour themes, including a pure-black OLED theme
- [x] Apple Journal–style Windows app — entry cards, Insights, bookmarks, search, light & dark (v1.1)
- [ ] iPhone app (React Native or native Swift)
- [ ] Journal search (full-text search via SQLite FTS5)
- [ ] Journal tags / categories
- [ ] Export to PDF
- [ ] End-to-end encryption (AES-256-GCM)
- [ ] Voice memo attachments

---

## 🤝 Contributing

This is a personal project. The codebase is organized so that each platform can be developed independently. Some platform folders still carry `agent-*.md` files with detailed build instructions; the Linux ones have been removed now that the app is built, so the Arch instructions above are the reference for `linux-app/`.

---

## 📄 License

Private — for personal use.

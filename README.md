# 📔 Custom Journal

A private, offline-first journaling app that syncs across all your devices via a self-hosted server.

> **Your thoughts stay yours.** No cloud services. No third-party servers. Just your devices and your Raspberry Pi.

---

## ✨ Features

- **Apple Journal Design** — The Windows, macOS and Linux apps all follow Apple's Journal for macOS and iPadOS 26: entry cards with photo collages, an Insights page with streaks, stats and a calendar, search, and Light / Dark / Automatic appearance. See [The Apple Journal design](#-the-apple-journal-design)
- **Journals** — Keep separate journals (Travel, Work, Dreams…), each with its own colour and icon, and move entries between them. Journals sync to every device
- **Places** — Add where an entry happened, or let a photo's location fill it in, then see every place on a world map. The map and its list of towns ship with the app, so it works offline and no location is ever sent to a map service
- **Journaling Suggestions** — Writing prompts and, if you switch it on, days from your Pictures folder worth writing about, with the photos and the place already added. Chosen on your device; nothing you write is read to make them
- **Recently Deleted** — A deleted entry waits 30 days, on every device, before it's gone for good, so a slip can be undone
- **Bookmarks** — Bookmark the entries you come back to. Bookmarks sync
- **Never Loses the Last Words** — Every way of leaving an entry writes it to disk first: switching windows, locking, minimising, closing the window, or pressing Done. A failed write is retried automatically, and the editor says so until it succeeds
- **Cross-Platform** — Native apps for Windows, macOS and Linux (iPhone planned)
- **Offline-First** — Write anytime, anywhere. Entries sync when you're back online
- **Self-Hosted Sync** — Your Raspberry Pi is the server. Your data never leaves your network
- **Instant Lock** — Hotkey lock (Alt+L on Windows and Linux, Cmd+L on a Mac), auto-lock on focus loss and minimize — immediately, or after a delay you choose (1 minute to 1 hour) — and whenever the computer goes to sleep
- **Passphrase Protection** — Any-character passphrase (min 6 chars), bcrypt-hashed. No content visible when locked
- **Windows Hello / Touch ID** — Optional fingerprint, face or device-PIN unlock on Windows, and Touch ID on a Mac
- **Rich-Text Editor** — Bold, italic, underline, strikethrough, bulleted and numbered lists, and text colours
- **Placed Photos & Video** — Insert from the toolbar, then drag the file where you want it and pick how the text behaves around it: in line, wrapped, break text, behind or in front — just like Google Docs. Video plays in place
- **Media Sync That Handles Real Files** — Photos and videos sync to every device over resumable transfers. A 900 MB clip that loses wifi at 95% picks up where it stopped instead of starting over
- **Export to Files** — Write out all your entries or just the ones you pick, as Markdown, plain text or JSON, with each entry's journal, place and bookmark. Hand the files to an AI tool of your choosing, move them into another app, or keep a readable backup. Runs entirely on your device
- **Editable Timestamps** — Backdate entries when importing from other journals
- **Auto-Sync** — Syncs on save, on reconnect, on coming back to the window, and every 5 minutes in the background

---

## 🏗️ Architecture

```
┌──────────────┐   ┌──────────────┐   ┌──────────────┐
│  Windows App │   │   Mac App    │   │  Linux App   │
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
| Theming | Light and dark palettes as CSS variables, selected by `data-theme` on `<html>`; the window's own background colour follows |
| Maps | Offline: Natural Earth outlines and GeoNames towns bundled with the app, drawn on a canvas — no map server, no network |
| Bundler | Vite 6 |
| Packaging | electron-builder (NSIS / DMG / AppImage+deb) |

---

## 📁 Project Structure

```
custom_journal/
├── README.md                ← You are here
├── server/                  ← Raspberry Pi 5 server
│   ├── src/
│   │   ├── index.ts         # Express entry point
│   │   ├── database.ts      # SQLite setup + schema
│   │   ├── routes/          # Auth, journals, sync, health endpoints
│   │   ├── services/        # Business logic (auth, CRUD, sync, media files)
│   │   └── middleware/      # JWT auth, error handling, logging
│   └── scripts/
│       ├── install.sh       # RPi installation script
│       └── journal_server.service  # systemd service
├── desktop-app/             ← The desktop app: one codebase for Windows, macOS and Linux
│   ├── src/main/            # Main process: window, database, sync, lock, export, IPC
│   │   ├── index.ts         # The window and the app's lifecycle (the per-platform differences live here)
│   │   ├── biometric.ts     # Windows Hello, Touch ID, or none on Linux
│   │   └── tray.ts          # Linux system tray
│   ├── src/renderer/        # React UI (components, hooks, styles)
│   │   ├── assets/geo/      # Offline map: Natural Earth outlines + GeoNames towns
│   │   └── lib/platform.ts  # The few words and shortcuts that differ per OS ("this PC", Ctrl vs Cmd)
│   ├── src/preload/         # Secure IPC bridge
│   ├── src/shared/          # Types and window colours used by both the main process and the UI
│   ├── build/               # Icons (Windows .ico, Mac .icns, Linux PNGs), Mac entitlements, DMG background,
│   │                        #   journal.desktop (Freedesktop entry for run-from-source installs)
│   └── electron-builder.yml # Installer settings for all three platforms
└── iphone-app/              ← Planned (React Native / Swift)
    └── README.md
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js 20+** and **npm** installed on your development machine
- **Raspberry Pi 5** running Raspberry Pi OS Lite (64-bit) for the server
- The server and your devices on the same network. To sync from anywhere else, join them with a private network such as [Tailscale](https://tailscale.com/). Don't open the server's port to the internet: the connection isn't encrypted

### 1. Set Up the Server (Raspberry Pi)

Copy the `server/` folder to the Raspberry Pi — anywhere, such as your home folder — and run the installer in it:

```bash
cd server
./scripts/install.sh
```

It builds the server, installs it to `/opt/journal_server`, writes the settings file `.env` with a random `JWT_SECRET`, and starts it as a systemd service that comes back after a reboot. At the end it prints the server URL to put in the apps' Settings. To check on it later:

```bash
curl http://localhost:3377/api/health
# → {"status":"ok","version":"1.2.0","uptime":...}
```

The settings are explained in `/opt/journal_server/.env`: the port, where photos and videos go (`MEDIA_PATH` — point it at an external SSD if your SD card is small), the largest file accepted, and how much of the disk photos always leave free (`KEEP_FREE_BYTES`, so that words can still be saved). They're read once, at startup, so after changing one run `sudo systemctl restart journal_server`.

#### Updating the server

Copy the new `server/` folder over and run `./scripts/install.sh` again. It replaces the program and leaves your `.env` and `data/` alone. (If you set the server up some other way, copy the new files over the old ones, then run `npm install`, `npm run build` and restart it.)

On its first start, before it changes anything, server **1.2** copies its database to `backups/journals-before-v1.2-<time>.db` in the same folder as the database. If it can't write that copy, it refuses to start rather than touch the original.

Update the server before or along with the apps. An older server still syncs, with two limits: an entry written offline may never reach your other devices if they synced in the meantime (fixed in 1.2, which also sends the ones that were missed), and before 1.1 journals, bookmarks and places stay on the device where you made them.

> **Backups:** back up both the database (`DB_PATH`) *and* the media directory (`MEDIA_PATH`). Metadata without blobs leaves every device showing placeholders that never resolve; blobs without metadata are unaddressable files named by UUID.
>
> **Restoring a backup:** put both back and start the server. At its next sync, each device notices that the server has forgotten something, compares everything with it, and sends whatever is missing. (An app older than 1.2.2 has to log in again for that.)
>
> **Moving to another server:** log in to it on each device, in **Settings → Sync**. The device then sends it whatever it doesn't have.

### 2. Build a Desktop App

One app builds for all three platforms. Build each installer on its own platform:

```bash
cd desktop-app

npm install
npx @electron/rebuild   # Rebuild native modules for Electron

# Development
npm run dev              # Starts Vite + Electron in dev mode

# Installers (written to dist-electron/)
npm run package:win      # Windows: Journal-Setup-<version>.exe
npm run package:mac      # macOS:   a DMG, named "Custom Journal"
npm run package:linux    # Linux:   .pacman, AppImage and .deb
```

On a Mac the app is called **Custom Journal**, and its data stays in `~/Library/Application Support/custom-journal-mac/`, where earlier Mac versions kept it.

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
cd desktop-app
npm install
npx @electron/rebuild   # REQUIRED — see the note below
npm run package:linux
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

`npm run package:linux` writes three artifacts to `dist-electron/`:

| Artifact | Install |
|---|---|
| `Journal-1.2.2-linux-x64.pacman` | `sudo pacman -U dist-electron/Journal-1.2.2-linux-x64.pacman` |
| `Journal-1.2.2-linux-x86_64.AppImage` | `chmod +x` and run — no install, needs `fuse2` |
| `Journal-1.2.2-linux-amd64.deb` | `sudo dpkg -i …` on a Debian/Ubuntu box |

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
4. While you're in Settings, pick **Automatic**, **Light** or **Dark** under Appearance
5. Start journaling! Entries auto-sync in the background

---

## 🔒 Security

| Feature | Implementation |
|---------|---------------|
| Local passphrase | Any-character passphrase (min 6), bcrypt-hashed (12 rounds), stored in local SQLite |
| Biometric unlock | Windows Hello via WinRT `UserConsentVerifier`, or Touch ID on a Mac (opt-in; the passphrase always remains a fallback). Linux has no standard biometric API, so it uses the passphrase only |
| Lock triggers | Alt+L (Windows, Linux) / Cmd+L (macOS) hotkey, window blur, window minimize — immediately by default, or after the delay set in Settings → Lock → Require Password — and the computer going to sleep |
| Lock screen | Full-window overlay: an opaque screen, with the page underneath hidden outright (`visibility: hidden` + `inert`) — no content leaks |
| Server auth | JWT (HS256) with 24h expiry, auto-refresh on 401 (a recently-expired token can be exchanged for a new one) |
| Password storage | bcrypt (12 rounds) on server |
| Connection | Plain HTTP, meant for your home network: someone listening in there could read what's synced. An `https://` address works too, if you put the server behind an HTTPS proxy. On any other network the app sends nothing, unless the journal server itself answers there |
| Developer tools | Off in the installed app, since they would show what's behind the lock screen. `npm run dev` and `npm start` have them |
| Context isolation | Electron contextIsolation on + nodeIntegration off; renderer talks to the OS only through a locked-down preload bridge |
| Content policy | The page can load only its own files and your photos and videos. Nothing comes from the internet, and a script hidden in an entry can't run |
| Data at rest | Local SQLite in Electron's userData directory. It isn't encrypted: the passphrase keeps people out of the app, not out of its files |
| Exported files | Ordinary files outside the app's protection — not covered by the passphrase lock. Nothing is ever written without a save dialog you drove |

---

## 🔄 Sync Protocol

- **Strategy**: Offline-first with last-write-wins conflict resolution
- **Comparison key**: `updated_at` timestamp (ISO 8601 UTC)
- **Sync triggers**:
  1. After each create / edit / delete (debounced 3 seconds)
  2. On network reconnect (and once at startup as soon as the server is reachable)
  3. On coming back to the window, so an entry left open shows what was added to it elsewhere
  4. Every 5 minutes (background)
  5. Manual "Sync Now" button
  6. Right after login or account registration

When offline, all changes are saved locally with `synced=0`. When the network returns they are pushed automatically. If a conflict exists (same entry edited on two devices), the version with the later `updated_at` wins.

Every record has two times. `updated_at` is when it was edited, by the clock of the device it was edited on; it decides which version wins. `changed_at` is when it last changed on the server, by the server's own clock; it decides what a device is sent, which is everything that changed since that device last synced. They have to be separate: an entry written offline on Monday that reaches the server on Friday has an old `updated_at`, but it's still news to your other devices.

A device remembers when it last synced, by the server's clock, and the server remembers which times it has given out. If a device names one the server doesn't know, one of them has been restored or replaced. So the server sends everything it has, and the device sends back whatever isn't there.

**Photos and video sync in two phases** (protocol v2):

1. **Metadata** — entries and a short description of each file (id, kind, size, checksum) go up and down in one small `POST /api/sync`. This payload never contains file bytes, so it stays around a kilobyte no matter how much media you have.
2. **Bytes** — each file transfers over `/api/media` in 8 MB chunks, streamed straight to disk on both ends and **resumable**: every transfer asks where it got to and continues from there. Nothing is ever held whole in memory, which is what makes video possible on a Raspberry Pi.

A file arrives on another device as a correctly-sized "Downloading…" placeholder in exactly the right spot, and fills in — playable, if it's a video — the moment its bytes land. No reopening the entry.

> **Upgrading from an earlier build?** Your existing photos are migrated automatically on both the server and each device, keeping their ids so entries keep pointing at them. Update the server first: a new app talking to an old server refuses to sync rather than quietly leaving your media behind.

**Journals, bookmarks and places** (protocol v3) travel in the same `POST /api/sync`. Each entry says which journal it's in, whether it's bookmarked and where it happened, and the request carries the journals themselves (name, colour, icon). Every one of these fields is optional, both ways: whichever side doesn't know them leaves them out, and the other keeps what it has. So neither an older app nor a server that has only just been updated can wipe them.

**Deleting** is synced too. A deleted entry keeps its words for 30 days in **Recently Deleted**, on every device, and **Recover** brings it back everywhere. After 30 days, or on **Delete Now**, its text, place and attachments are erased on every device and on the server; only an empty marker remains, so devices that were offline still learn it was deleted. Deleting a journal moves its entries to Recently Deleted.

> **Before upgrading, each device backs itself up.** The first time version 1.2 opens your journal, it copies the database to `backups/local_journals-before-journals-and-places-<time>.db` inside the app's data folder before changing anything, and won't open the journal if it can't. The data folder is `%APPDATA%\Journal` on Windows, `~/.config/Journal/` on Linux, and `~/Library/Application Support/custom-journal-mac/` on a Mac.

---

## 📤 Exporting Your Journal

Your entries can leave the app as ordinary files — to feed to an AI tool of your choosing, to move into another app, or just to keep somewhere readable.

**Where to start it**

| From | What gets ticked |
|---|---|
| The sidebar's **…** menu → **Export Entries…** | every entry |
| The list's **…** menu → **Export … Entries…** | the entries it shows, such as one journal or a search |
| An entry's **…** menu → **Export Entry…** | just that one |
| Settings → Export → **Export Entries…** | every entry |

The panel then lets you tick and untick individual entries, grouped by month.

**Options**

| Choice | Options |
|---|---|
| Format | **Markdown** (`.md`) — headings, dates, bold, italics and lists preserved · **Plain text** (`.txt`) — just the words · **JSON** (`.json`) — every field, including the original HTML, for scripts |
| Files | **One file with every entry** (oldest first, separated by rules) or **one file per entry** (`2025-07-14-rain-on-the-roof.md`) |
| Photos and videos | Off by default. On, they're copied into a `media/` folder beside the text and linked from it |

One file with no attachments gives you a save dialog and a single file exactly where you point it. Anything else asks for a folder and creates a dated `journal-export-…/` inside it.

**Worth knowing**

- **Nothing is uploaded.** The export is written from this device's own database — no server, no network. It works offline.
- **Entries come out oldest first**, whatever order you ticked them in, so a model reading them sees your journal in the order you lived it.
- **An attachment that hasn't synced to this device yet can't be exported.** It's flagged in the panel and marked in the text rather than written as a link to a file that isn't there.
- **Exported files are outside the app's lock.** Deleting an entry later doesn't touch a copy you already exported.
- **Each entry's journal, place and bookmark come with it**, under the date in Markdown and plain text (the journal only when you have more than one) and as fields in JSON.

---

## 🦋 The Apple Journal Design

From version 1.2, the Windows, macOS and Linux apps are all modelled on Apple's **Journal** for macOS and iPadOS 26, and share the same screens. They read and write exactly the same entries, so they sync with each other, and with older versions, as before.

**Appearance.** *Automatic* follows the system's light or dark mode, and switches when it does. *Light* or *Dark* fixes it. Set it in **Settings → Appearance**; it's stored on that device only.

**Sidebar.** It holds:
- an **Insights** card: your current streak, entries this year and days journaled;
- a **Places** card: a small map of where you've written lately, which opens the full map;
- **Journals**: **All Entries**, each of your journals with its entry count, and **Recently Deleted**. The **+** beside the heading makes a new journal.

The sidebar hides completely with its toolbar button or **Ctrl + \\** (**Cmd + \\** on a Mac), and the app remembers whether it was open.

**Entries.** Each entry is a card: its title, the first few lines, a collage of up to four photos (a single photo sits beside the words), and a map tile if it has a place. Cards are newest first and grouped by month. Right-click a card, or use its **…** button, to edit, bookmark, move to another journal, export or delete it. The **…** button in the toolbar narrows the list to **Bookmarked**, **Photos & Videos** or **Places** entries. To show titles and dates only, so nothing you wrote is on screen if someone glances over, switch off **Settings → Entries → Show Previews**.

**Journals.** Make one with the **+** beside *Journals*, or **New Journal…** in the sidebar's **…** menu. Give it a name, a colour and an icon. A new entry goes into the journal you're looking at, and an entry's **…** menu moves it to another. Right-click a journal to edit or delete it. Deleting a journal moves its entries to Recently Deleted, so nothing is lost by accident. Journals sync, and so does which journal each entry is in.

**Places.** In the editor, the location button (or **…** → **Add Location…**) searches about 34,000 towns and cities. Add a photo that was taken with location turned on, and an entry that has no place yet gets the place the photo was taken. The **Places** card opens a world map of every entry with a place. Entries close together share one pin; click it to see them beside the map. The map is drawn from data inside the app, and nothing is looked up online.

**Suggestions.** The ✨ button in the toolbar opens **Journaling Suggestions**:
- **Prompts**: questions to get you started. Pick one and a new entry opens with it at the top. In the editor, the prompts button offers more.
- **From your photos**: off until you switch it on, there or in **Settings → Suggestions**. Journal then looks at the photos in your Pictures folder from the last three weeks and suggests days worth writing about. Choose one and a new entry opens on that date, with those photos and the place they were taken already added. Photos are read on your device only, screenshots are skipped, and nothing is copied until you choose a day. Photos that OneDrive keeps online only aren't downloaded before then either.

**Recently Deleted.** A deleted entry waits here for 30 days, and each card says how long it has left. **Recover** puts it back in its journal, or in the default journal if that one has gone. **Delete Now** erases it straight away. Both sync: delete on one device and the entry moves to Recently Deleted on all of them.

**Insights** shows:
- your current streak;
- your longest and most recent daily streaks, and your longest and previous weekly streaks;
- an entries chart for all time or any single year;
- when in the day you tend to write;
- the total words you've written and days you've journaled;
- a calendar of your entries.

All of it is computed on your device from the entries already there.

**Editor.**
- Photos can be JPEG, PNG, GIF, WebP, AVIF, BMP or SVG. The HEIC photos an iPhone takes can't be shown, so save a copy as JPEG first.
- Click a photo or video to select it. It then has handles to resize it and a small toolbar: how the text goes around it, where it stands, and a bin to remove it. **Delete** removes it, too. With the caret right beside a photo, the first **Backspace** or **Delete** only selects it, so a photo never disappears by accident.
- The toolbar holds **Undo** and **Redo**; **Photo**, **Video**, **Location** and **Date**; **Aa** for formatting (bold, italic, underline, strikethrough, lists and colours); the prompts button; **…** (bookmark, journal, location, change date, export, delete); and **✓ Done**.
- A brand-new entry left empty is discarded when you leave it, so blank entries never pile up.

**Lock.** **Settings → Lock → Require Password** decides how soon leaving the window locks the journal: *Immediately* (the default), or after 1, 5 or 15 minutes, or an hour. Coming back before then cancels the lock. **Alt + L** (**Cmd + L** on a Mac) always locks at once, and so does putting the computer to sleep. Locking never closes an open entry: after you unlock, it's exactly where you left it, caret and undo history included.

**Forgot the password?** Nothing is lost: it only guards the app. Close Journal and open its database with [DB Browser for SQLite](https://sqlitebrowser.org/): `%APPDATA%\Journal\local_journals.db` on Windows, `~/.config/Journal/local_journals.db` on Linux, `~/Library/Application Support/custom-journal-mac/local_journals.db` on a Mac. In the table `app_config`, delete the row `pin_hash` and save. When Journal opens again, it lets you choose a new password.

**Saving.** Entries save as you type, after a short pause. Every way of leaving also writes immediately: switching windows, locking, minimising, closing the window, Done, opening another entry, or **Ctrl + S** (**Cmd + S**). Closing the window uses a blocking write, so the app doesn't finish closing until your last words are on disk. If a write ever fails (the disk is full, say), the entry says so, tries again every few seconds, and stays open until your words are saved; closing the window then asks first.

| Windows and Linux | Mac | Action |
|---|---|---|
| **Ctrl + N** | **⌘N** | New entry |
| **Ctrl + F** | **⌘F** | Search entries |
| **Ctrl + S** | **⌘S** | Save now |
| **Ctrl + B / I / U** | **⌘B / ⌘I / ⌘U** | Bold / italic / underline |
| **Tab** | **⇥** | Indent. From the title, go to the text (**Shift + Tab** goes back) |
| **Ctrl + Z / Ctrl + Y** | **⌘Z / ⇧⌘Z** | Undo / redo |
| **Ctrl + \\** | **⌘\\** | Show or hide the sidebar |
| **Ctrl + + / − / 0** | **⌘+ / ⌘− / ⌘0** | Zoom in / out / back to normal (+ with Shift, if that's how you type it) |
| **Ctrl + ,** | **⌘,** | Settings |
| **Alt + L** | **⌘L** | Lock the journal |

> **Coming from version 1.0 on a Mac or Linux?** The six dark colour themes and the slim icon rail are gone. Appearance is now Automatic, Light or Dark, and the sidebar hides completely instead of folding to a rail. Switching off **Show Previews** in Settings → Entries brings back the old titles-and-dates-only list.

---

## 🖥️ Platform Specifics

### All three
- Opening the app again shows the window that's already open. Two copies writing to one journal could damage it
- `JOURNAL_USER_DATA=<folder>` starts the app on a separate data folder — database, media, settings and all — so changes can be tried without going near your real journal, even while it's open. With it set, `JOURNAL_PICTURES=<folder>` also points photo suggestions at a test folder instead of your Pictures

### Windows
- No separate title strip: each pane's toolbar is the title bar, and Windows draws the minimise / maximise / close buttons over its top-right corner, recoloured to match whatever is under them (`titleBarStyle: 'hidden'` + `titleBarOverlay`)
- Alt+L lock hotkey, Ctrl+\\ sidebar toggle, plus the shortcuts listed under [The Apple Journal design](#-the-apple-journal-design)
- NSIS installer (`.exe`) — pinnable to taskbar, shows in Start Menu/Search
- App quits on window close

### macOS
- Hidden title bar with the traffic lights inset at the top left of the sidebar (`titleBarStyle: 'hiddenInset'`). With the sidebar hidden, each toolbar's buttons start after them
- Cmd+L lock hotkey, Cmd+\\ sidebar toggle, and Cmd for every other shortcut
- Touch ID unlock (opt-in, in Settings → Lock)
- DMG packaging — drag to Applications
- Stays in dock when window closed (standard macOS behavior)
- Dock badge shows unsynced entry count

### Linux
- Standard window frame, Alt+L lock hotkey, Ctrl+\\ sidebar toggle
- System tray icon with Show/Hide, Sync Now, Quit menu — *Sync Now* calls the sync
  engine directly in the main process, so it works while the window is hidden
- Close minimizes to tray (app keeps running); the tray's *Quit* is what actually exits
- `--hidden` flag for autostart support (see below)
- `.pacman` (Arch), AppImage (portable) and `.deb` packages
- `.desktop` file for application launcher integration; WM_CLASS is `journal`,
  set by the executable name rather than `app.setName()`
- **No biometric unlock** — Linux has no standard, universally available biometric
  API, so it is stubbed to report unavailable and the password is always used.
  The biometric unlock button and its Settings switch don't appear.
- User data lives in `~/.config/Journal/` (database *and* media store)
- **Spelling** — Electron brings no spelling dictionary on Linux: it downloads one from Google the first time you write. Only the dictionary comes in; nothing you write goes out. Windows and macOS use their own spell checker, so there nothing is downloaded.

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
| POST | `/sync` | Yes | Bidirectional sync — entries (with their journal, bookmark and place), journals, and media **metadata** (no bytes) |
| GET | `/media/:id/status` | Yes | How much of a file the server holds (the resume cursor), or that it won't take the rest: 413 too large, 507 disk full |
| PUT | `/media/:id?offset=N` | Yes | Upload raw bytes from byte N — resumable, streamed to disk |
| GET | `/media/:id` | Yes | Download a file, whole or by `Range` (what video seeking uses) |

What each request and answer holds is spelled out in [`server/src/types.ts`](server/src/types.ts), and how syncing uses them in [Sync Protocol](#-sync-protocol).

> Export is not in this table on purpose — it never touches the server. Entries are written to files straight from the device's own database, so it works offline.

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
- [x] Collapsible sidebar (Ctrl/Cmd + \\)
- [x] Colour themes, then light, dark and automatic appearance
- [x] Apple Journal–style Windows app — entry cards, Insights, bookmarks, search, light & dark (v1.1)
- [x] The same design on macOS and Linux (v1.2)
- [x] Multiple journals, synced
- [x] Places — an offline world map, with locations from photos
- [x] Journaling suggestions — prompts, and days from your photos
- [x] Recently Deleted, and bookmarks that sync
- [ ] iPhone app (React Native or native Swift)
- [ ] Journal search (full-text search via SQLite FTS5)
- [ ] Journal tags / categories
- [ ] Export to PDF
- [ ] End-to-end encryption (AES-256-GCM)
- [ ] Voice memo attachments

---

## 🤝 Contributing

This is a personal project. Windows, macOS and Linux share one desktop app in `desktop-app/`: the differences between them live in `src/main/index.ts` (the window, tray and shortcuts), `src/main/biometric.ts` (Windows Hello, Touch ID, or none on Linux) and `src/renderer/lib/platform.ts` (wording and key names), so a change anywhere else reaches all three. The `server/` folder still carries `agent-server-*.md` files with the detailed instructions it was first built from.

---

## 🙏 Credits

- Map outlines: [Natural Earth](https://www.naturalearthdata.com/) (public domain), from the [world-atlas](https://github.com/topojson/world-atlas) files.
- Towns and cities: [GeoNames](https://www.geonames.org/) `cities15000`, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

---

## 📄 License

Private — for personal use.

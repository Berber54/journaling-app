# iPhone App — Custom Journal

> **Status**: Deferred — will be developed after the server and desktop apps are complete.

## Planned Tech Stack
- **Language**: Swift 6
- **UI Framework**: SwiftUI
- **Local Storage**: SwiftData / Core Data with SQLite
- **Networking**: URLSession
- **Auth**: Keychain for token storage
- **Sync**: Same REST API + sync protocol as desktop apps (see *Sync Protocol* in the main README, and `server/src/types.ts` for the exact shapes)

## Requirements (Same as Desktop)
- PIN / Face ID / Touch ID lock
- Lock on app background
- Offline-first with background sync
- Manual date override for journal entries
- Journal export — write out all entries or a chosen few as Markdown / plain text / JSON files, so they can be handed to an external AI tool or any other app (see below)
- Rich text with **placed images** — see below
- **Entry previews that can be switched off**, and **light and dark appearance** — see below
- Push notification support for sync conflicts (stretch goal)

## Entry List and Appearance

**The entry list can hide what's written.** The desktop apps show each entry's first lines and photos,
and **Settings → Entries → Show Previews** turns that off, leaving titles and dates only. The phone
needs the same switch, and with it off no words from an entry may show anywhere — not in the list, a
widget or a notification.

**The writing surface can be the whole screen.** On the desktop the sidebar hides completely. On an
iPad, where a split view shows both, do the same.

**Appearance** is Automatic (follows the system), Light or Dark. The colours are the CSS variables at
the top of `desktop-app/src/renderer/styles/global.css`; define them once in an asset catalogue and
never write a colour in a view. The choice is stored on the device (the desktop keeps it in
`app_config` under `appearance`) and isn't synced.

## Placed Images

The desktop apps treat an image as an object placed *in* the document, the way Google Docs does —
not as a gallery pinned under the text. The iPhone app has to honour the same document model,
because placement travels in the entry HTML and therefore syncs between devices.

An image is stored in the entry as a placeholder that records where it sits and how text behaves
around it. The file itself is stored separately, and syncs over `/api/media`:

```html
<figure class="doc-image" data-image-id="…" data-kind="image" data-layout="break"
        data-align="center" data-width="55" contenteditable="false"><img alt=""></figure>
```

| `data-layout` | Text behaviour |
|---|---|
| `inline` | Image sits in the text like one very large character |
| `wrap` | Floats to `data-align` (left/right), text flows around it |
| `break` | Own line, text above and below; `data-align` = left/centre/right |
| `behind` | Free-positioned at `data-x` (% of column width) / `data-y` (px), text drawn on top |
| `front` | Same free positioning, drawn on top of the text |

`data-width` is a percentage of the writing column, so a layout laid out on a 1200pt desktop window
still renders sensibly on a phone.

Requirements for the iPhone client:
- **Render** all five layouts faithfully — an entry written on the desktop must not reflow into
  nonsense on the phone.
- **Insert** from an image icon in the formatting toolbar, placed at the caret, defaulting to
  `break` + `center` (same default as desktop).
- **Edit placement** with touch: tap to select (selection ring + corner handles + a layout bubble),
  drag to move, pinch or drag a corner to resize. Long-press-to-drag is the natural touch analogue
  of the desktop's 4px drag threshold.
- **Missing files are normal.** An entry arrives before its photos and videos do. Render a placeholder
  of the right size in the right spot until the file is here — never drop the figure from the HTML, or
  the placement is destroyed for every other device.
- **Never strip unknown markup** when saving an entry. Round-trip the HTML you were given.

`desktop-app/src/renderer/lib/docImages.ts` describes the full model and is the reference for it.

## Journal Export

The desktop apps can write entries out as files. The iPhone app should offer the same thing through the standard share sheet — the phone equivalent of the desktop's save
dialog — so an export can go to Files, iCloud Drive, Mail, or straight into another app.

Requirements:
- **Select** all entries or a subset, from the entry list (multi-select) and from an open entry.
- **Formats**: Markdown, plain text, JSON. Match the desktop output byte-for-byte where possible —
  the same headings, the same date formatting, the same attachment placeholders — so a journal
  exported from a phone and one exported from a laptop read identically.
- **Render entry HTML to text on device.** `desktop-app/src/main/entryText.ts` is the reference
  implementation and is deliberately dependency-free; port its rules rather than inventing new ones.
- **Attachments are optional.** With them on, the export is a folder (or a zip for the share sheet)
  containing `media/`; with them off, each one becomes a short placeholder. A file whose bytes have
  not synced to the phone yet is reported, never silently linked.
- **Ordering**: oldest first, whatever order the user selected them in.
- Entirely local — the export must work with no server reachable.

## Notes
- Will reuse the same server API and sync protocol
- No development work should begin until server API is stable and tested

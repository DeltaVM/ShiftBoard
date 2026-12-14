# ShiftBoard – free shift calendar (PWA)

ShiftBoard is a free, open-source shift planner that runs in the browser and can be added to the iPhone home screen like an app.
It is a static web app (HTML/CSS/vanilla JS, no build step, no external CDNs) and works offline.
Data stays on your device; there is no account and no tracking.

> Independent project. Not affiliated with Supershift GmbH or any other commercial shift app. No third-party assets are used; the icons are generated for this project.

## Features

- **Shift types**: name, short label, start/end time (overnight shifts such as 22:00–06:00 work), break minutes, color, emoji icon, optional hourly rate. All-day types for days off, vacation and sick days. You can reorder, edit and delete them.
- **Month view** with colored shift chips, and a **week view** with times, notes and hours. Use the ‹ › buttons or swipe left/right to change the period, and the Today button to jump back.
- **Quick fill ("paint") mode**: pick a shift type, then tap days to add it or remove it again. The eraser clears days.
- **Day sheet**: tap a day to see all its shifts (several per day are allowed), add shifts and write a day note.
- **Shift editor**: change the type, times, break and note per shift. Change the date to move a shift, or copy it to another date. You can also delete it. On desktop you can drag a chip to another day.
- **Rotations**: build a repeating pattern (e.g. 2 early, 2 late, 3 off), save it and apply it to a date range of up to 3 years.
- **Stats**: count, hours and pay per shift type for a month, a year or a custom range. Set monthly target hours to see overtime or missing hours.
- **Export**: `.ics` for Apple/Google/Outlook calendars (RFC 5545, Europe/Vienna time zone with VTIMEZONE, or floating local time). Also CSV and a print/PDF month view. You can export the shown month, everything from today on, or all shifts.
- **Import**: `.ics` files and CSV files with `date,type,start,end,break_min,note` columns. German headers (`Datum;Schicht;Beginn;Ende;Pause;Notiz`), `;` separators and `DD.MM.YYYY` dates also work. Unknown shift names become new types and duplicates are skipped.
- **Backup**: full JSON backup (types, shifts, notes, rotations, settings) and restore. A gentle reminder appears if you haven't backed up for a while.
- **Undo** for deletes, erasing, rotations and imports.
- **Light/dark mode** (follows the system, or choose it manually), **English/German** UI, and the week can start on Monday or Sunday.
- **PWA**: installable, works offline (service worker), standalone mode on iOS.

## Run locally

```bash
cd supershift-web
python3 -m http.server 8000
# open http://localhost:8000
```

(Opening `index.html` directly via file:// won't work because ES modules and the service worker need http.)

## Deploy for free on GitHub Pages

1. Create a GitHub account if you don't have one, then click **New repository**. Name it e.g. `supershift-web` and make it **Public** (Pages is free for public repos).
2. Upload the files. Use **Add file → Upload files**, drag in *the contents* of this folder (`index.html`, `manifest.webmanifest`, `sw.js`, `.nojekyll`, `css/`, `js/`, `icons/`, `README.md`, `LICENSE`) and commit.
   Or use git:
   ```bash
   cd supershift-web
   git init && git add . && git commit -m "ShiftBoard"
   git branch -M main
   git remote add origin https://github.com/<your-user>/supershift-web.git
   git push -u origin main
   ```
3. In the repo go to **Settings → Pages**, set **Source: Deploy from a branch**, **Branch: main**, folder **/ (root)**, and click **Save**.
4. After a minute the app is live at `https://<your-user>.github.io/supershift-web/`. All paths are relative, so it works in that subfolder.

## Add to the iPhone home screen

1. Open the GitHub Pages URL in **Safari**.
2. Tap **Share** (square with arrow) → **Add to Home Screen** → **Add**.
3. Start ShiftBoard from the home screen icon. It opens full-screen like an app and works offline.

## Backups (important)

Your data lives only in the browser storage on that device, not on GitHub.
- Use **More → Export backup (.json)** regularly and save it to iCloud Drive or Files.
- Deleting Safari website data, or deleting the home screen app, also deletes the data.
- Data in Safari and in the home screen app are **separate** on iOS. Use the home screen app consistently, or move data with backup/restore.

## Calendar export on iPhone

**More → Export → Calendar (.ics)** opens the share sheet. Save the file to Files and open it, or send it to yourself, then choose **Add All** in Calendar.
Each export is a one-time import, not a live sync. Export only new periods, because importing the same shifts twice can create duplicates.

## Updating the app

After you change files, bump `CACHE` in `sw.js` (e.g. `shiftboard-v2`) so installed copies pick up the new version.

## Files

```
index.html             app shell + iOS/PWA meta tags
manifest.webmanifest   PWA manifest (standalone)
sw.js                  service worker (offline cache)
css/style.css          styles (light/dark, print)
js/app.js              UI and logic
js/store.js            localStorage data model, backup
js/ics.js              iCalendar export/import
js/csv.js              CSV export/import
js/i18n.js             German translations
js/util.js             date/time helpers
icons/                 original generated icons (180/192/512, maskable, favicon)
```

## License

MIT – see LICENSE.

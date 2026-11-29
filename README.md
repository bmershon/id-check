# ID Check

**[Open the app →](https://bmershon.github.io/id-check/)**

Check passengers' IDs at the airstair against the trip sheet, the way an airline gate does, without sending anything anywhere.

<p>
  <img src="docs/screenshots/phone-top.png" width="250" alt="Trip sheet read (all 6 found), scan buttons, and the dispatch report">
  <img src="docs/screenshots/phone-lists.png" width="250" alt="Check these, Expected, Add to trip, and Boarded lists">
  <img src="docs/screenshots/phone-check-id.png" width="250" alt="Check ID by hand, prefilled from the trip sheet">
  <img src="docs/screenshots/phone-details.png" width="250" alt="Tap a checked passenger: everything read from their ID">
</p>

<details>
<summary>Tablet / laptop and dark mode</summary>
<p>
  <img src="docs/screenshots/tablet.png" width="640" alt="Two-column layout on a tablet or laptop">
  <img src="docs/screenshots/phone-dark.png" width="250" alt="Dark mode on a phone">
</p>
</details>

<sub>Screenshots use fictional passengers and are regenerated from the real app with <code>npm run screenshots</code>.</sub>

1. **Trip sheet: who's expected.** Take a photo of the trip sheet.
   - On-device OCR finds every `Name (Female - 3/7/81)` line. It ignores checkboxes and lists people repeated across legs only once.
   - If the sheet shows a count like **Pax (24)**, the app checks it found that many and warns if not.
   - **Paste list** also works, e.g. names from an email. Plain names (`Jane Doe`, `DOE, JANE`) match on name alone.
   - Tap any name to fix a misread.
   - **Add passenger** is for someone joining who isn't on the manifest. They're tagged *joining* and don't count against the Pax number.
2. **Check IDs: who's here.** Nobody counts as boarded until an ID is checked:
   - **Start scanner** (or **Photo of ID**) reads:
     - a US/Canadian driver's license or state ID: the PDF417 barcode on the back (name, DOB, sex, expiry, REAL ID flag);
     - a passport or passport card: the `<<<` lines, with DOB and expiry verified by their check digits.
   - **Check ID** next to an expected passenger, or **Type in ID**, for an ID the scanner can't read. The form is prefilled from the trip sheet: compare it with the ID, fix anything that differs, and save.
   - Tap a checked passenger to see everything read from their ID (document number, issuer, expiry, REAL ID, address, check digits, which trip-sheet line it matched). Correct a misread at the bottom of the same popup. Tap their "Trip sheet:" line to correct the sheet instead.

   Lists are alphabetical by last name, shown last name first. Everyone lands in one of four lists:
   - **Boarded**: the ID matches the trip sheet.
   - **Check these**: the name matches but DOB or sex differs, the ID is expired, or the license isn't REAL ID. Choose *Same person*, *Different person — add*, or *Not flying*.
   - **Expected — not checked in**: on the sheet, no ID checked yet.
   - **Add to trip**: someone flying who isn't on the manifest, including joining passengers. Scan an ID that isn't on the manifest and the result shows **+ Add to trip** to confirm in one tap. Until you confirm, they wait under **Check these** with **+ Yes, joining — add to trip** / **Not flying**.
3. **Send to dispatch.** **Copy** gives a ready-to-paste block for the secure email:

   ```
   DID NOT SHOW (1)
   Ben Franklin (Male - 1/17/1956)

   ADD TO TRIP (1)
   John Smith (Male - 1/1/1990)
   ```

   A joining passenger who never shows up is left out: they were never on the manifest.

Intentionally loosely coupled: it reads what any trip sheet prints and writes plain text people can read; no integration with JetInsight or anything else.

## Add it to your home screen

It then opens full-screen from an icon, like an app.

**iPhone / iPad (Safari):**
1. Open https://bmershon.github.io/id-check/ in **Safari**.
2. Tap the **Share** button (square with an up arrow). On newer iOS you may need to tap **•••** first, then **Share**.
3. Scroll down and tap **Add to Home Screen**.
4. Tap **Add**.

**Android (Chrome):**
1. Open https://bmershon.github.io/id-check/ in **Chrome**.
2. Tap the **⋮** menu (top right).
3. Tap **Add to Home screen** (it may say **Install app**).
4. Tap **Add** (or **Install**).

## Works offline

After you open it once with a connection, the phone keeps a copy, so it opens with no signal. The bottom of the page shows **✓ Works offline · version …** once the copy is saved.

- **With a connection**, you get the latest version and the saved copy is refreshed. On a connection too slow to answer within about 4 seconds, it opens the saved copy instead.
- **With no signal**, it opens the last saved copy and says so at the top.
- Only the app itself is saved. Scans and trip sheets never go into that copy or over the network, and closing the tab still erases them.

The phone may ask for camera access again the first time you open it from the home-screen icon.

## Privacy

- Everything runs in the browser, in memory. Nothing is stored (no cookies, localStorage, or files), and closing the tab erases it.
- `index.html` is fully self-contained (~9 MB: app, OCR engine, English model, barcode reader). Its Content-Security-Policy forbids all network connections (`connect-src 'none'`, `default-src 'none'`) and `eval`, so even a bug can't send data out.
- Scanning does not replace comparing the photo on the ID to the person.

## Requirements

Safari on iPhone/iPad (iOS 16.4+), Chrome on Android, or a laptop browser. The live camera needs HTTPS (GitHub Pages). Laptop webcams often can't focus on license barcodes; use a phone/iPad or **Photo of ID**.

## Development

```sh
npm install
npm test            # unit tests (synthetic data)
npm run build       # writes index.html from src/ (downloads the OCR model once into build/)
npm run e2e         # headless Chrome; `npm run e2e -- webkit` for Safari's engine
npm run eval-real   # scores real samples in training-data/ (prints only pass/fail + counts)
npm run offline     # loads over localhost, cuts the network, checks the saved copy opens and reads a sheet
npm run screenshots # regenerates docs/screenshots/ from index.html (fictional data); run after UI changes
```

- `src/parse.js`: trip-sheet, AAMVA barcode, and MRZ parsing, plus matching. Pure functions.
- `src/engines.js`, `src/ocr-worker.js`: zxing (barcodes) and tesseract (OCR, in a Web Worker).
- `src/app.js`, `src/shell.html`: UI.
- `src/sw.js`: service worker that keeps a copy of the page for offline use (network first, saved copy as fallback).
- `build.mjs`: bundles everything into `index.html`, and patches tesseract's Emscripten glue so it doesn't need `eval`.

`training-data/` holds real ID and trip-sheet photos for local testing. It is gitignored and must never be committed or uploaded. To add a trip-sheet test case, put the photo there with a `.txt` file of the same name listing the expected passengers, one `Name (Sex - m/d/yy)` per line. `npm run eval-real` scores it.

Trip-sheet OCR reads the whole page plus overlapping strips, straightening each strip first. All the passes then vote per person (see `readSheetImage` in `src/app.js` and `voteSheetReads` in `src/parse.js`).

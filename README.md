# ID Check

**[Open the app →](https://bmershon.github.io/id-check/)**

Check passengers' IDs at the airstair against the trip sheet, the way an airline gate does, without sending anything anywhere.

1. **Trip sheet.** Take a photo of the trip sheet. On-device OCR pulls out every `Name (Female - 3/7/81)` line; multi-leg sheets are de-duplicated into one list. Proof-read or type/paste into the box; plain names (`Jane Doe`, `DOE, JANE`) work too and match on name alone.
2. **Scan IDs.** Start the scanner and hold each ID in the box:
   - US/Canadian driver's license or state ID: the PDF417 barcode on the back (name, DOB, sex, expiry, REAL ID flag).
   - Passport or passport card: the `<<<` machine-readable lines. DOB and expiry are validated by their check digits.
   
   Or use **Photo of ID**. Each scan lands in one of four lists:
   - **Boarded**
   - **Check these**: name matches but DOB/sex differs, ID expired, or license not REAL ID. Choose *Same person*, *Different person — add*, or *Not flying*.
   - **Not here yet**: tap *Boarded* if you checked an ID by hand.
   - **Add to trip**: a scanned ID that isn't on the sheet.
3. **Send to dispatch.** **Copy** gives a ready-to-paste block for the secure email:

   ```
   DID NOT SHOW (1)
   Ben Franklin (Male - 1/17/1956)

   ADD TO TRIP (1)
   John Smith (Male - 1/1/1990)
   ```

Intentionally loosely coupled: it reads what any trip sheet prints and writes plain text people can read; no integration with JetInsight or anything else.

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
```

- `src/parse.js`: trip-sheet, AAMVA barcode, and MRZ parsing, plus matching. Pure functions.
- `src/engines.js`, `src/ocr-worker.js`: zxing (barcodes) and tesseract (OCR, in a Web Worker).
- `src/app.js`, `src/shell.html`: UI.
- `build.mjs`: bundles everything into `index.html`, and patches tesseract's Emscripten glue so it doesn't need `eval`.

`training-data/` holds real ID and trip-sheet photos for local testing. It is gitignored and must never be committed or uploaded.

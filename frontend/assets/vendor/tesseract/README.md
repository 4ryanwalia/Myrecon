# Tesseract.js (self-hosted for the Spotify Audio Twin finder)

Loaded on demand by `assets/js/audio-twin.js` only when a visitor picks a
screenshot. Everything runs in the browser; images are never uploaded.

| File | Source | Version | License |
|---|---|---|---|
| tesseract.min.js, worker.min.js | npm `tesseract.js` dist/ | 6.0.1 | Apache-2.0 |
| core/tesseract-core-*lstm.wasm.js | npm `tesseract.js-core` | 6.1.2 | Apache-2.0 |
| lang/eng.traineddata.gz | npm `@tesseract.js-data/eng` 4.0.0_best_int | 1.0.0 | Apache-2.0 (tesseract-ocr/tessdata) |

Only the two LSTM core builds are kept: the worker runs with OEM 1 (LSTM
only) and picks the SIMD build when the browser supports it.

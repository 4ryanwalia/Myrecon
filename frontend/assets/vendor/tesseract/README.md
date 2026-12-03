# Tesseract.js (self-hosted for the Spotify Audio Twin finder)

Loaded on demand by `assets/js/audio-twin.js` only when a visitor picks a
screenshot. Everything runs in the browser; images are never uploaded.

| File | Source | Version | License |
|---|---|---|---|
| tesseract.min.js, worker.min.js | npm `tesseract.js` dist/ | 6.0.1 | Apache-2.0 |
| tesseract-core-{simd-,}lstm.js + .wasm | npm `tesseract.js-core` | 6.1.2 | Apache-2.0 |
| lang/eng.traineddata.gz | npm `@tesseract.js-data/eng` 4.0.0_best_int | 1.0.0 | Apache-2.0 (tesseract-ocr/tessdata) |

Only the two LSTM core builds are kept (OEM 1). audio-twin.js picks the SIMD
build itself and passes it as corePath. They are the separate .js + .wasm
builds, NOT the .wasm.js ones: those embed the wasm as a data: URL that the
site CSP (connect-src) blocks, which logs an error and falls back to a slower
compile. The .wasm files must sit next to worker.min.js, because the core
finds its .wasm relative to the worker's URL (so workerBlobURL is false).

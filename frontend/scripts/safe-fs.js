/* Shared Windows/OneDrive-safe filesystem write helper.
 * Skips redundant writes when file contents are unchanged and retries
 * transient OneDrive/Windows file-lock errors (UNKNOWN, EBUSY, EPERM).
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const TRANSIENT_CODES = new Set(['UNKNOWN', 'EBUSY', 'EPERM', 'EACCES']);
const SLEEP_BUFFER = new Int32Array(new SharedArrayBuffer(4));

function isTransientFsError(err) {
  return Boolean(err && (TRANSIENT_CODES.has(err.code) || err.errno === -4094));
}

function sleepSync(ms) {
  Atomics.wait(SLEEP_BUFFER, 0, 0, ms);
}

function writeIfChangedSafe(filePath, content, encoding = 'utf8') {
  const maxAttempts = 6;
  const isBuffer = Buffer.isBuffer(content);

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      if (fs.existsSync(filePath)) {
        const existing = isBuffer
          ? fs.readFileSync(filePath)
          : fs.readFileSync(filePath, encoding);
        const unchanged = isBuffer
          ? Buffer.compare(existing, content) === 0
          : existing === content;
        if (unchanged) return false;
      }
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      if (isBuffer) fs.writeFileSync(filePath, content);
      else fs.writeFileSync(filePath, content, encoding);
      return true;
    } catch (err) {
      if (!isTransientFsError(err) || attempt === maxAttempts - 1) throw err;
      sleepSync(75 * (attempt + 1));
    }
  }
  return false;
}

module.exports = { writeIfChangedSafe, isTransientFsError };

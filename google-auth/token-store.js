// Persists the Google session (refresh token + profile) encrypted with Electron's
// safeStorage (DPAPI on Windows, Keychain on macOS, libsecret on Linux).
// If OS encryption is unavailable the session is kept in memory only.
const fs = require('fs');
const path = require('path');

class TokenStore {
  constructor({ filePath, safeStorage }) {
    this.filePath = filePath;
    this.safeStorage = safeStorage;
  }

  canPersist() {
    return !!(this.safeStorage && this.safeStorage.isEncryptionAvailable());
  }

  load() {
    if (!this.canPersist() || !fs.existsSync(this.filePath)) return null;
    try {
      const session = JSON.parse(this.safeStorage.decryptString(fs.readFileSync(this.filePath)));
      if (!session || typeof session.refreshToken !== 'string' || !session.refreshToken) return null;
      return session;
    } catch (err) {
      // Unreadable (corrupt, or encrypted by another OS user): treat as signed out.
      console.warn('[google-auth] Discarding unreadable session file: ' + err.message);
      this.clear();
      return null;
    }
  }

  save(session) {
    if (!this.canPersist()) return false;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmpPath = this.filePath + '.tmp-' + process.pid;
    fs.writeFileSync(tmpPath, this.safeStorage.encryptString(JSON.stringify(session)), { mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
    return true;
  }

  clear() {
    fs.rmSync(this.filePath, { force: true });
  }
}

module.exports = { TokenStore };

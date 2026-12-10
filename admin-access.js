const fs = require('fs');
const path = require('path');
const { randomBytes, scryptSync, timingSafeEqual } = require('crypto');

function createAdminAccess(filePath) {
  let credential = null;
  const sessions = new Set();
  try {
    credential = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!credential || credential.version !== 1 ||
        !/^[a-f0-9]{32}$/.test(credential.salt) || !/^[a-f0-9]{128}$/.test(credential.hash)) {
      throw new Error('Invalid admin security settings');
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  function matches(password) {
    if (typeof password !== 'string' || password.length > 128) return false;
    return timingSafeEqual(scryptSync(password, credential.salt, 64), Buffer.from(credential.hash, 'hex'));
  }

  return {
    status(id) {
      return { enabled: !!credential, unlocked: !credential || sessions.has(id) };
    },
    requireAdmin(id) {
      if (credential && !sessions.has(id)) throw new Error('Admin access required');
    },
    unlock(id, password) {
      if (credential && !matches(password)) return false;
      sessions.add(id);
      return true;
    },
    lock(id) {
      sessions.delete(id);
    },
    setPassword(id, currentPassword, newPassword) {
      if (credential && !matches(currentPassword)) return false;
      if (typeof newPassword !== 'string' || (newPassword !== '' &&
          (newPassword.trim().length < 4 || newPassword.length > 128))) {
        throw new Error('Password must contain 4 to 128 characters');
      }
      if (newPassword === '') {
        if (credential) fs.unlinkSync(filePath);
        credential = null;
      } else {
        const salt = randomBytes(16).toString('hex');
        const next = { version: 1, salt, hash: scryptSync(newPassword, salt, 64).toString('hex') };
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath + '.tmp', JSON.stringify(next), { mode: 0o600 });
        fs.renameSync(filePath + '.tmp', filePath);
        credential = next;
      }
      sessions.clear();
      sessions.add(id);
      return true;
    }
  };
}

module.exports = { createAdminAccess };

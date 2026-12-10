const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAdminAccess } = require('../admin-access');

let dir;
let file;
let access;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pape-admin-'));
  file = path.join(dir, 'admin-access.json');
  access = createAdminAccess(file);
});
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

test('access is optional and does not create settings by default', () => {
  expect(access.status(1)).toEqual({ enabled: false, unlocked: true });
  expect(() => access.requireAdmin(1)).not.toThrow();
  expect(fs.existsSync(file)).toBe(false);
});

test('password persists as a salted hash and a fresh instance starts locked', () => {
  access.setPassword(1, '', 'secret123');
  expect(fs.readFileSync(file, 'utf8')).not.toContain('secret123');
  expect(JSON.parse(fs.readFileSync(file)).hash).toHaveLength(128);
  access = createAdminAccess(file);
  expect(access.status(1)).toEqual({ enabled: true, unlocked: false });
  expect(() => access.requireAdmin(1)).toThrow('Admin access required');
});

test('only the correct password unlocks the requesting window', () => {
  access.setPassword(1, '', 'secret123');
  access.lock(1);
  expect(access.unlock(1, 'wrong')).toBe(false);
  expect(access.unlock(1, null)).toBe(false);
  expect(access.unlock(1, 'secret123')).toBe(true);
  expect(access.status(1).unlocked).toBe(true);
  expect(access.status(2).unlocked).toBe(false);
  access.lock(1);
  expect(access.status(1).unlocked).toBe(false);
});

test('changing and removing require the current password even when unlocked', () => {
  access.setPassword(1, '', 'secret123');
  expect(access.setPassword(1, 'wrong', 'changed123')).toBe(false);
  expect(access.setPassword(1, 'wrong', '')).toBe(false);
  expect(access.setPassword(1, 'secret123', 'changed123')).toBe(true);
  access.lock(1);
  expect(access.unlock(1, 'secret123')).toBe(false);
  expect(access.unlock(1, 'changed123')).toBe(true);
  expect(access.setPassword(1, 'changed123', '')).toBe(true);
  expect(createAdminAccess(file).status(2)).toEqual({ enabled: false, unlocked: true });
  expect(fs.existsSync(file)).toBe(false);
});

test.each(['a', '    ', 'x'.repeat(129), null])('rejects an invalid new password: %p', password => {
  expect(() => access.setPassword(1, '', password)).toThrow();
  expect(fs.existsSync(file)).toBe(false);
});

test('corrupt settings fail closed rather than silently disabling protection', () => {
  fs.writeFileSync(file, '{}');
  expect(() => createAdminAccess(file)).toThrow('Invalid admin security settings');
});

test('changing password revokes other window sessions', () => {
  access.setPassword(1, '', 'secret123');
  access.unlock(2, 'secret123');
  access.setPassword(1, 'secret123', 'changed123');
  expect(access.status(2).unlocked).toBe(false);
});

/**
 * Google sign-in skeleton tests (no network: Google endpoints are faked).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const {
  GoogleAuthError, SCOPES, DRIVE_FILE_SCOPE, AUTH_ENDPOINT, TOKEN_ENDPOINT, REVOKE_ENDPOINT,
  createPkcePair, buildAuthUrl, startLoopbackServer, decodeIdToken, hasScope
} = require('../google-auth/oauth');
const { parseClientConfig, loadGoogleConfig } = require('../google-auth/config');
const { TokenStore } = require('../google-auth/token-store');
const { GoogleAuthService, createGoogleAuthService } = require('../google-auth');

let tmpDir;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pape-google-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

// Reversible fake of Electron's safeStorage.
function fakeSafeStorage(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (s) => Buffer.from('enc:' + Buffer.from(s, 'utf8').toString('base64')),
    decryptString: (b) => {
      const s = b.toString('utf8');
      if (!s.startsWith('enc:')) throw new Error('Error while decrypting');
      return Buffer.from(s.slice(4), 'base64').toString('utf8');
    }
  };
}

function idToken(claims) {
  return ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');
}

function jsonResponse(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}

const CONFIG = { clientId: 'client-123.apps.googleusercontent.com', clientSecret: 'secret' };

// Simulates Google: when the app opens the auth URL, "the user" approves and the
// browser hits the loopback redirect. The token endpoint returns `tokenBody`.
function fakeGoogle({ tokenBody, approve = true, refreshBody } = {}) {
  const calls = { opened: [], token: [], revoke: [] };
  const fetchImpl = jest.fn(async (url, init) => {
    if (url === REVOKE_ENDPOINT) { calls.revoke.push(new URLSearchParams(init.body)); return jsonResponse(200, {}); }
    if (url === TOKEN_ENDPOINT) {
      const params = new URLSearchParams(init.body);
      calls.token.push(params);
      if (params.get('grant_type') === 'refresh_token') return jsonResponse(refreshBody.status || 200, refreshBody);
      return jsonResponse(200, tokenBody);
    }
    // Loopback redirect performed by "the browser" (real HTTP to 127.0.0.1).
    return globalThis.fetch(url, init);
  });
  const openExternal = jest.fn(async (url) => {
    calls.opened.push(url);
    const auth = new URL(url);
    const redirect = new URL(auth.searchParams.get('redirect_uri'));
    redirect.searchParams.set('state', auth.searchParams.get('state'));
    if (approve) redirect.searchParams.set('code', 'auth-code-xyz');
    else redirect.searchParams.set('error', 'access_denied');
    setImmediate(() => { globalThis.fetch(redirect.toString()).catch(() => {}); });
  });
  return { calls, fetchImpl, openExternal };
}

function newService(overrides = {}) {
  return new GoogleAuthService(Object.assign({
    config: CONFIG,
    tokenStore: new TokenStore({ filePath: path.join(tmpDir, 'session.bin'), safeStorage: fakeSafeStorage() })
  }, overrides));
}

const GOOD_TOKENS = {
  access_token: 'access-1',
  refresh_token: 'refresh-1',
  expires_in: 3599,
  scope: SCOPES.join(' '),
  id_token: idToken({ email: 'tienda@example.com', name: 'Tienda' })
};

// ============================================================
// OAuth primitives
// ============================================================
describe('OAuth primitives', () => {
  test('PKCE challenge is the S256 hash of the verifier', () => {
    const { verifier, challenge } = createPkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(crypto.createHash('sha256').update(verifier).digest('base64url'));
  });

  test('auth URL requests offline access with PKCE and drive.file only', () => {
    const url = new URL(buildAuthUrl({
      clientId: 'cid', redirectUri: 'http://127.0.0.1:5000/oauth2callback', state: 'st', codeChallenge: 'ch'
    }));
    expect(url.origin + url.pathname).toBe(AUTH_ENDPOINT);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'cid', response_type: 'code', state: 'st',
      code_challenge: 'ch', code_challenge_method: 'S256', access_type: 'offline'
    });
    const scopes = url.searchParams.get('scope').split(' ');
    expect(scopes).toContain(DRIVE_FILE_SCOPE);
    expect(scopes.some((s) => /\/auth\/(drive|spreadsheets)$/.test(s))).toBe(false);
  });

  test('decodes ID token claims and tolerates garbage', () => {
    expect(decodeIdToken(idToken({ email: 'a@b.c', name: 'A' }))).toEqual({ email: 'a@b.c', name: 'A' });
    expect(decodeIdToken('nope')).toEqual({ email: '', name: '' });
  });

  test('checks granted scopes', () => {
    expect(hasScope('openid ' + DRIVE_FILE_SCOPE, DRIVE_FILE_SCOPE)).toBe(true);
    expect(hasScope('openid email', DRIVE_FILE_SCOPE)).toBe(false);
  });
});

describe('loopback server', () => {
  test('ignores requests with a wrong state and resolves with the right one', async () => {
    const server = await startLoopbackServer({ state: 'good', timeoutMs: 5000 });
    expect(server.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/oauth2callback$/);

    const forged = await fetch(server.redirectUri + '?state=evil&code=x');
    expect(forged.status).toBe(400);

    const ok = await fetch(server.redirectUri + '?state=good&code=real');
    expect(ok.status).toBe(200);
    await expect(server.code).resolves.toBe('real');
  });

  test('rejects when the user denies access', async () => {
    const server = await startLoopbackServer({ state: 's', timeoutMs: 5000 });
    await fetch(server.redirectUri + '?state=s&error=access_denied');
    await expect(server.code).rejects.toMatchObject({ code: 'access_denied' });
  });

  test('times out and can be canceled', async () => {
    const slow = await startLoopbackServer({ state: 's', timeoutMs: 30 });
    await expect(slow.code).rejects.toMatchObject({ code: 'timeout' });

    const canceled = await startLoopbackServer({ state: 's', timeoutMs: 5000 });
    canceled.close();
    await expect(canceled.code).rejects.toMatchObject({ code: 'canceled' });
  });
});

// ============================================================
// Config and token store
// ============================================================
describe('config', () => {
  test('parses a Desktop app client JSON from Google Cloud', () => {
    expect(parseClientConfig({ installed: { client_id: ' id ', client_secret: 's' } }))
      .toEqual({ clientId: 'id', clientSecret: 's' });
  });

  test('rejects Web application clients and missing IDs', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseClientConfig({ web: { client_id: 'id' } })).toBeNull();
    expect(parseClientConfig({ installed: {} })).toBeNull();
    warn.mockRestore();
  });

  test('env vars win over files; missing config returns null', () => {
    const file = path.join(tmpDir, 'google-oauth.json');
    fs.writeFileSync(file, JSON.stringify({ installed: { client_id: 'from-file' } }));
    expect(loadGoogleConfig({ env: {}, searchPaths: [file] }).clientId).toBe('from-file');
    expect(loadGoogleConfig({ env: { PAPE_GOOGLE_CLIENT_ID: 'from-env' }, searchPaths: [file] }).clientId).toBe('from-env');
    expect(loadGoogleConfig({ env: {}, searchPaths: [path.join(tmpDir, 'missing.json')] })).toBeNull();
  });
});

describe('TokenStore', () => {
  test('round-trips an encrypted session', () => {
    const store = new TokenStore({ filePath: path.join(tmpDir, 's.bin'), safeStorage: fakeSafeStorage() });
    store.save({ refreshToken: 'r', email: 'e' });
    expect(fs.readFileSync(path.join(tmpDir, 's.bin'), 'utf8')).not.toContain('"r"');
    expect(store.load()).toEqual({ refreshToken: 'r', email: 'e' });
    store.clear();
    expect(store.load()).toBeNull();
  });

  test('does not persist when OS encryption is unavailable', () => {
    const store = new TokenStore({ filePath: path.join(tmpDir, 's.bin'), safeStorage: fakeSafeStorage(false) });
    expect(store.save({ refreshToken: 'r' })).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, 's.bin'))).toBe(false);
  });

  test('discards unreadable session files', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const file = path.join(tmpDir, 's.bin');
    fs.writeFileSync(file, 'garbage');
    expect(new TokenStore({ filePath: file, safeStorage: fakeSafeStorage() }).load()).toBeNull();
    expect(fs.existsSync(file)).toBe(false);
    warn.mockRestore();
  });
});

// ============================================================
// GoogleAuthService
// ============================================================
describe('GoogleAuthService', () => {
  test('reports not configured and refuses to sign in', async () => {
    const service = newService({ config: null });
    expect(service.getStatus()).toMatchObject({ configured: false, signedIn: false });
    await expect(service.signIn()).rejects.toMatchObject({ code: 'not_configured' });
  });

  test('full sign-in flow stores the session and exposes only status', async () => {
    const google = fakeGoogle({ tokenBody: GOOD_TOKENS });
    const service = newService({ fetchImpl: google.fetchImpl, openExternal: google.openExternal });

    const status = await service.signIn();

    expect(status).toEqual({
      configured: true, signedIn: true, signingIn: false, persistent: true,
      email: 'tienda@example.com', name: 'Tienda'
    });
    expect(JSON.stringify(status)).not.toContain('refresh-1');

    const exchange = google.calls.token[0];
    expect(exchange.get('grant_type')).toBe('authorization_code');
    expect(exchange.get('code')).toBe('auth-code-xyz');
    const challenge = new URL(google.calls.opened[0]).searchParams.get('code_challenge');
    expect(crypto.createHash('sha256').update(exchange.get('code_verifier')).digest('base64url')).toBe(challenge);

    // A new service instance (app restart) restores the session from disk.
    expect(newService().getStatus()).toMatchObject({ signedIn: true, email: 'tienda@example.com' });
  });

  test('access denied leaves the user signed out', async () => {
    const google = fakeGoogle({ approve: false });
    const service = newService({ fetchImpl: google.fetchImpl, openExternal: google.openExternal });
    await expect(service.signIn()).rejects.toMatchObject({ code: 'access_denied' });
    expect(service.getStatus()).toMatchObject({ signedIn: false, signingIn: false });
  });

  test('missing Drive scope is rejected and the token revoked', async () => {
    const google = fakeGoogle({ tokenBody: Object.assign({}, GOOD_TOKENS, { scope: 'openid email profile' }) });
    const service = newService({ fetchImpl: google.fetchImpl, openExternal: google.openExternal });
    await expect(service.signIn()).rejects.toMatchObject({ code: 'scope_denied' });
    expect(google.calls.revoke).toHaveLength(1);
    expect(service.getStatus().signedIn).toBe(false);
  });

  test('only one sign-in at a time, and it can be canceled', async () => {
    const service = newService({ openExternal: async () => {}, fetchImpl: jest.fn() });
    const first = service.signIn();
    await new Promise((r) => setImmediate(r));
    expect(service.getStatus().signingIn).toBe(true);
    await expect(service.signIn()).rejects.toMatchObject({ code: 'in_progress' });
    service.cancelSignIn();
    await expect(first).rejects.toMatchObject({ code: 'canceled' });
    expect(service.getStatus().signingIn).toBe(false);
  });

  test('concurrent sign-in calls start a single flow', async () => {
    const openExternal = jest.fn(async () => {});
    const service = newService({ openExternal, fetchImpl: jest.fn() });
    // No await between calls: the guard must hold before the loopback server starts.
    const first = service.signIn();
    const second = service.signIn();
    await expect(second).rejects.toMatchObject({ code: 'in_progress' });
    await new Promise((r) => setImmediate(r));
    expect(openExternal).toHaveBeenCalledTimes(1);
    service.cancelSignIn();
    await expect(first).rejects.toMatchObject({ code: 'canceled' });
    expect(service.getStatus().signingIn).toBe(false);
  });

  test('canceling before the browser opens aborts the flow', async () => {
    const openExternal = jest.fn(async () => {});
    const service = newService({ openExternal, fetchImpl: jest.fn() });
    const pending = service.signIn();
    service.cancelSignIn();
    await expect(pending).rejects.toMatchObject({ code: 'canceled' });
    expect(openExternal).not.toHaveBeenCalled();
    expect(service.getStatus().signingIn).toBe(false);
  });

  test('getAccessToken caches, refreshes when expired, and drops revoked sessions', async () => {
    let now = 1000000;
    const google = fakeGoogle({ tokenBody: GOOD_TOKENS, refreshBody: { access_token: 'access-2', expires_in: 3600 } });
    const service = newService({ fetchImpl: google.fetchImpl, openExternal: google.openExternal, now: () => now });
    await service.signIn();

    expect(await service.getAccessToken()).toBe('access-1');
    now += 3600 * 1000;
    expect(await service.getAccessToken()).toBe('access-2');
    expect(google.calls.token[1].get('refresh_token')).toBe('refresh-1');

    const expired = fakeGoogle({ refreshBody: { status: 400, error: 'invalid_grant' } });
    service.fetchImpl = expired.fetchImpl;
    now += 3600 * 1000;
    await expect(service.getAccessToken()).rejects.toMatchObject({ code: 'session_expired' });
    expect(service.getStatus().signedIn).toBe(false);
    expect(newService().getStatus().signedIn).toBe(false);
  });

  test('sign-out clears the session and revokes the refresh token', async () => {
    const google = fakeGoogle({ tokenBody: GOOD_TOKENS });
    const service = newService({ fetchImpl: google.fetchImpl, openExternal: google.openExternal });
    await service.signIn();
    await service.signOut();
    expect(service.getStatus().signedIn).toBe(false);
    expect(google.calls.revoke[0].get('token')).toBe('refresh-1');
    expect(newService().getStatus().signedIn).toBe(false);
    await expect(service.getAccessToken()).rejects.toBeInstanceOf(GoogleAuthError);
  });

  test('factory only lets Google sign-in URLs reach the browser', async () => {
    fs.writeFileSync(path.join(tmpDir, 'google-oauth.json'), JSON.stringify({ installed: { client_id: 'cid' } }));
    const openExternal = jest.fn();
    const service = createGoogleAuthService({
      userDataPath: tmpDir, appPath: tmpDir, safeStorage: fakeSafeStorage(), openExternal
    });
    expect(service.getStatus().configured).toBe(true);
    expect(() => service.openExternal('https://evil.example.com')).toThrow(GoogleAuthError);
    service.openExternal(AUTH_ENDPOINT + '?client_id=cid');
    expect(openExternal).toHaveBeenCalledTimes(1);
  });
});

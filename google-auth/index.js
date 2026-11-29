// Google account session for the app: sign in, remember, refresh, sign out.
// Electron-specific dependencies (safeStorage, shell.openExternal, paths) are
// injected from main.js so this module can be unit-tested with plain Node.
const {
  GoogleAuthError, DRIVE_FILE_SCOPE, AUTH_ENDPOINT,
  createPkcePair, createState, buildAuthUrl, startLoopbackServer,
  exchangeCode, refreshAccessToken, revokeToken, decodeIdToken, hasScope
} = require('./oauth');
const { TokenStore } = require('./token-store');
const { loadGoogleConfig, CONFIG_FILE_NAME } = require('./config');

const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;
const EXPIRY_MARGIN_MS = 60 * 1000;

class GoogleAuthService {
  constructor({ config, tokenStore, openExternal, fetchImpl, now, signInTimeoutMs }) {
    this.config = config || null;
    this.tokenStore = tokenStore;
    this.openExternal = openExternal;
    this.fetchImpl = fetchImpl || globalThis.fetch;
    this.now = now || Date.now;
    this.signInTimeoutMs = signInTimeoutMs || SIGN_IN_TIMEOUT_MS;
    this.session = this.config ? tokenStore.load() : null;
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
    this.pendingSignIn = null;
  }

  getStatus() {
    return {
      configured: !!this.config,
      signedIn: !!this.session,
      signingIn: !!this.pendingSignIn,
      persistent: this.tokenStore.canPersist(),
      email: this.session ? this.session.email : '',
      name: this.session ? this.session.name : ''
    };
  }

  async signIn() {
    if (!this.config) throw new GoogleAuthError('not_configured');
    if (this.pendingSignIn) throw new GoogleAuthError('in_progress');

    // Reserve the slot before any await so concurrent calls cannot both pass the guard.
    let canceledEarly = false;
    this.pendingSignIn = { close() { canceledEarly = true; } };

    const state = createState();
    const pkce = createPkcePair();
    let server;
    try {
      server = await startLoopbackServer({ state, timeoutMs: this.signInTimeoutMs });
      this.pendingSignIn = server;
      if (canceledEarly) throw new GoogleAuthError('canceled', 'Sign-in canceled.');
      const authUrl = buildAuthUrl({
        clientId: this.config.clientId,
        redirectUri: server.redirectUri,
        state,
        codeChallenge: pkce.challenge
      });
      await this.openExternal(authUrl);
      const code = await server.code;

      const tokens = await exchangeCode({
        clientId: this.config.clientId,
        clientSecret: this.config.clientSecret,
        code,
        codeVerifier: pkce.verifier,
        redirectUri: server.redirectUri
      }, this.fetchImpl);

      // With granular consent the user can uncheck Drive access.
      if (!hasScope(tokens.scope, DRIVE_FILE_SCOPE)) {
        await revokeToken(tokens.access_token, this.fetchImpl);
        throw new GoogleAuthError('scope_denied', 'Google Drive access was not granted.');
      }
      if (!tokens.refresh_token) throw new GoogleAuthError('no_refresh_token');

      const profile = decodeIdToken(tokens.id_token);
      this.session = {
        refreshToken: tokens.refresh_token,
        email: profile.email,
        name: profile.name,
        scope: tokens.scope,
        connectedAt: new Date(this.now()).toISOString()
      };
      this.setAccessToken(tokens);
      this.tokenStore.save(this.session);
    } finally {
      if (server) server.close();
      this.pendingSignIn = null;
    }
    return this.getStatus();
  }

  cancelSignIn() {
    if (this.pendingSignIn) this.pendingSignIn.close();
    return this.getStatus();
  }

  async signOut() {
    const session = this.session;
    this.session = null;
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
    this.tokenStore.clear();
    if (session) await revokeToken(session.refreshToken, this.fetchImpl);
    return this.getStatus();
  }

  /**
   * Returns a valid access token for Google APIs, refreshing it when needed.
   * Not used by the UI yet; this is the entry point for the upcoming Sheets sync.
   */
  async getAccessToken() {
    if (!this.session) throw new GoogleAuthError('not_signed_in');
    if (this.accessToken && this.now() < this.accessTokenExpiresAt - EXPIRY_MARGIN_MS) {
      return this.accessToken;
    }
    try {
      const tokens = await refreshAccessToken({
        clientId: this.config.clientId,
        clientSecret: this.config.clientSecret,
        refreshToken: this.session.refreshToken
      }, this.fetchImpl);
      this.setAccessToken(tokens);
      return this.accessToken;
    } catch (err) {
      if (err.code === 'session_expired') {
        this.session = null;
        this.tokenStore.clear();
      }
      throw err;
    }
  }

  setAccessToken(tokens) {
    this.accessToken = tokens.access_token;
    this.accessTokenExpiresAt = this.now() + (Number(tokens.expires_in) || 3600) * 1000;
  }
}

/**
 * Builds the service from Electron primitives.
 * Only Google's sign-in page may be opened by the injected openExternal.
 */
function createGoogleAuthService({ userDataPath, appPath, safeStorage, openExternal }) {
  const path = require('path');
  const config = loadGoogleConfig({
    searchPaths: [path.join(userDataPath, CONFIG_FILE_NAME), path.join(appPath, CONFIG_FILE_NAME)]
  });
  return new GoogleAuthService({
    config,
    tokenStore: new TokenStore({ filePath: path.join(userDataPath, 'google-session.bin'), safeStorage }),
    openExternal: (url) => {
      if (!url.startsWith(AUTH_ENDPOINT + '?')) throw new GoogleAuthError('auth_failed', 'Refusing to open a non-Google URL.');
      return openExternal(url);
    }
  });
}

module.exports = { GoogleAuthService, GoogleAuthError, createGoogleAuthService };

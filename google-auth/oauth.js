// Google OAuth 2.0 for installed (desktop) apps: authorization code flow with
// PKCE and a loopback redirect. See docs/google-sign-in.md.
const crypto = require('crypto');
const http = require('http');

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const CALLBACK_PATH = '/oauth2callback';
const REQUEST_TIMEOUT_MS = 15000;

// drive.file only grants access to files this app creates or the user opens with it,
// so it is a non-sensitive scope and does not require Google's app verification.
const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPES = ['openid', 'email', 'profile', DRIVE_FILE_SCOPE];

class GoogleAuthError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'GoogleAuthError';
    this.code = code;
  }
}

function base64url(buffer) {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function createPkcePair() {
  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function createState() {
  return base64url(crypto.randomBytes(16));
}

function buildAuthUrl({ clientId, redirectUri, state, codeChallenge }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    // offline + consent makes Google return a refresh token on every sign-in.
    access_type: 'offline',
    prompt: 'select_account consent'
  });
  return AUTH_ENDPOINT + '?' + params.toString();
}

function callbackPage(title, message) {
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + title + '</title>' +
    '<style>body{font-family:system-ui,sans-serif;background:#f7f3ea;color:#24312f;' +
    'display:flex;align-items:center;justify-content:center;height:100vh;margin:0}' +
    'main{text-align:center;max-width:420px}</style></head><body><main><h2>' + title +
    '</h2><p>' + message + '</p></main></body></html>';
}

const SUCCESS_PAGE = callbackPage('Pape', 'Sign-in complete. You can close this tab and return to the app.<br>' +
  'Inicio de sesión completado. Puedes cerrar esta pestaña y volver a la app.');
const ERROR_PAGE = callbackPage('Pape', 'Sign-in was not completed. Return to the app and try again.<br>' +
  'No se completó el inicio de sesión. Vuelve a la app e inténtalo de nuevo.');

/**
 * Starts a one-shot HTTP server on 127.0.0.1 (random port) that receives the
 * OAuth redirect. Returns { redirectUri, code, close }:
 *  - code: Promise resolving to the authorization code (or rejecting with GoogleAuthError)
 *  - close(): stops the server; a still-pending code promise rejects with "canceled"
 */
function startLoopbackServer({ state, timeoutMs }) {
  return new Promise((resolveServer, rejectServer) => {
    let settle;
    const code = new Promise((resolve, reject) => {
      settle = (err, value) => {
        if (!settle.done) {
          settle.done = true;
          clearTimeout(timer);
          if (err) reject(err); else resolve(value);
        }
      };
    });
    // Avoid unhandled-rejection warnings if the flow is canceled before anyone awaits.
    code.catch(() => {});

    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname !== CALLBACK_PATH) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
        return;
      }
      const params = url.searchParams;
      let error = null;
      if (params.get('state') !== state) error = new GoogleAuthError('state_mismatch');
      else if (params.get('error')) {
        error = new GoogleAuthError(params.get('error') === 'access_denied' ? 'access_denied' : 'auth_failed',
          'Google returned: ' + params.get('error'));
      } else if (!params.get('code')) error = new GoogleAuthError('auth_failed', 'Missing authorization code.');

      res.writeHead(error ? 400 : 200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Connection': 'close'
      });
      res.end(error ? ERROR_PAGE : SUCCESS_PAGE);
      // A wrong state may be a stray/forged request: ignore it and keep waiting.
      if (error && error.code === 'state_mismatch') return;
      settle(error, error ? undefined : params.get('code'));
      close();
    });

    const timer = setTimeout(() => {
      settle(new GoogleAuthError('timeout', 'Sign-in timed out.'));
      close();
    }, timeoutMs);

    function close() {
      settle(new GoogleAuthError('canceled', 'Sign-in canceled.'));
      if (server.listening) server.close();
    }

    server.on('error', (err) => {
      settle(new GoogleAuthError('auth_failed', err.message));
      rejectServer(new GoogleAuthError('auth_failed', 'Could not start the local sign-in server: ' + err.message));
    });

    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolveServer({ redirectUri: 'http://127.0.0.1:' + port + CALLBACK_PATH, code, close });
    });
  });
}

async function postForm(url, fields, fetchImpl) {
  try {
    return await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (err) {
    throw new GoogleAuthError('network', 'Could not reach Google: ' + (err && err.message));
  }
}

async function readJson(res) {
  try { return await res.json(); } catch (e) { return {}; }
}

async function exchangeCode({ clientId, clientSecret, code, codeVerifier, redirectUri }, fetchImpl) {
  const res = await postForm(TOKEN_ENDPOINT, {
    client_id: clientId,
    client_secret: clientSecret,
    code,
    code_verifier: codeVerifier,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code'
  }, fetchImpl);
  const body = await readJson(res);
  if (!res.ok || !body.access_token) {
    throw new GoogleAuthError('token_exchange_failed', 'Token exchange failed: ' + (body.error || res.status));
  }
  return body;
}

async function refreshAccessToken({ clientId, clientSecret, refreshToken }, fetchImpl) {
  const res = await postForm(TOKEN_ENDPOINT, {
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  }, fetchImpl);
  const body = await readJson(res);
  if (body.error === 'invalid_grant') {
    throw new GoogleAuthError('session_expired', 'The Google session expired or was revoked.');
  }
  if (!res.ok || !body.access_token) {
    throw new GoogleAuthError('token_refresh_failed', 'Token refresh failed: ' + (body.error || res.status));
  }
  return body;
}

// Best effort: a failed revoke must not block signing out locally.
async function revokeToken(token, fetchImpl) {
  try {
    const res = await postForm(REVOKE_ENDPOINT, { token }, fetchImpl);
    return res.ok;
  } catch (e) {
    return false;
  }
}

// The ID token comes straight from Google's token endpoint over TLS, so its claims
// can be read without verifying the signature (per Google's OpenID Connect docs).
function decodeIdToken(idToken) {
  try {
    const payload = String(idToken || '').split('.')[1];
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return { email: claims.email || '', name: claims.name || '' };
  } catch (e) {
    return { email: '', name: '' };
  }
}

function hasScope(grantedScopes, scope) {
  return String(grantedScopes || '').split(/\s+/).indexOf(scope) !== -1;
}

module.exports = {
  GoogleAuthError,
  SCOPES,
  DRIVE_FILE_SCOPE,
  CALLBACK_PATH,
  AUTH_ENDPOINT,
  TOKEN_ENDPOINT,
  REVOKE_ENDPOINT,
  createPkcePair,
  createState,
  buildAuthUrl,
  startLoopbackServer,
  exchangeCode,
  refreshAccessToken,
  revokeToken,
  decodeIdToken,
  hasScope
};

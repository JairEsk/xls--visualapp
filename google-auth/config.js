// Loads the OAuth client used for Google sign-in.
// Sources (first match wins):
//   1. PAPE_GOOGLE_CLIENT_ID / PAPE_GOOGLE_CLIENT_SECRET environment variables
//   2. google-oauth.json in one of the given search paths (the JSON file downloaded
//      from Google Cloud Console for a "Desktop app" OAuth client)
// For installed apps Google does not treat the client secret as confidential;
// security relies on user consent and PKCE. The file is still kept out of git.
const fs = require('fs');

const CONFIG_FILE_NAME = 'google-oauth.json';
const ENV_CLIENT_ID = 'PAPE_GOOGLE_CLIENT_ID';
const ENV_CLIENT_SECRET = 'PAPE_GOOGLE_CLIENT_SECRET';

function parseClientConfig(json) {
  if (!json || typeof json !== 'object') return null;
  if (json.web && !json.installed) {
    console.warn('[google-auth] ' + CONFIG_FILE_NAME + ' is a "Web application" client; create a "Desktop app" client instead.');
    return null;
  }
  const c = json.installed || json;
  const clientId = typeof c.client_id === 'string' ? c.client_id.trim() : '';
  if (!clientId) return null;
  return { clientId, clientSecret: typeof c.client_secret === 'string' ? c.client_secret.trim() : '' };
}

function loadGoogleConfig({ env = process.env, searchPaths = [] } = {}) {
  if (env[ENV_CLIENT_ID]) {
    return { clientId: env[ENV_CLIENT_ID].trim(), clientSecret: (env[ENV_CLIENT_SECRET] || '').trim() };
  }
  for (const filePath of searchPaths) {
    if (!fs.existsSync(filePath)) continue;
    try {
      const config = parseClientConfig(JSON.parse(fs.readFileSync(filePath, 'utf8')));
      if (config) return config;
    } catch (err) {
      console.warn('[google-auth] Could not read ' + filePath + ': ' + err.message);
    }
  }
  return null;
}

module.exports = { CONFIG_FILE_NAME, ENV_CLIENT_ID, ENV_CLIENT_SECRET, parseClientConfig, loadGoogleConfig };

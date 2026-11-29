# Google sign-in

Pape can connect to a Google account so that, in a later version, the inventory can sync with a Google Sheet in the user's Drive. **This version only implements sign-in**: connect, remember the session, refresh tokens, and disconnect. No data is read from or written to Google yet.

## How it works

The app uses OAuth 2.0 for installed apps ([Google docs](https://developers.google.com/identity/protocols/oauth2/native-app)). It never asks for or sees the user's Google password.

1. The user clicks **Admin → Settings → Connect with Google**.
2. The main process starts a temporary HTTP server on `http://127.0.0.1:<random port>/oauth2callback` and opens the system browser on Google's sign-in page. Google blocks sign-in inside embedded webviews, so the system browser is required.
3. The user signs in and approves access. Google redirects to the loopback server with a one-time code. The `state` parameter is checked, and PKCE (`S256`) binds the code to this app instance.
4. The main process exchanges the code for an access token (about 1 hour) and a refresh token (long-lived).
5. The refresh token and the account email are saved **encrypted** with Electron `safeStorage` in `<userData>/google-session.bin`. If OS encryption is unavailable, the session is kept in memory only.
6. **Disconnect** deletes the local session and revokes the token with Google.

Tokens never reach the renderer. The renderer only receives `{ configured, signedIn, signingIn, persistent, email, name }`.

### Scopes

| Scope | Why |
|---|---|
| `openid`, `email`, `profile` | Show which account is connected |
| `https://www.googleapis.com/auth/drive.file` | Access **only** files created by the app (the future inventory sheet) |

`drive.file` is a non-sensitive scope, so the app does not need Google's verification review. If the user unchecks Drive access on the consent screen, sign-in fails with `scope_denied` and the token is revoked.

## One-time setup (developer)

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project (for example, "Pape").
2. **APIs & Services → Library**: enable **Google Sheets API** and **Google Drive API**. They are not used yet, but the sync will need them.
3. **Google Auth Platform → Branding** (OAuth consent screen): set the app name, support email, and developer contact. User type: **External**.
4. **Data Access**: add the scopes `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`, and `.../auth/drive.file`.
5. **Audience**: while the app is in **Testing**, add your Google account under **Test users**.
6. **Clients → Create client → Application type: Desktop app**. Download the JSON file.
7. Save it as `google-oauth.json` in one of these locations (first match wins):
   - the repository root (development), or
   - the app's user data folder (`%APPDATA%\stationery-manager\` on Windows).

   Alternatively, set the `PAPE_GOOGLE_CLIENT_ID` and `PAPE_GOOGLE_CLIENT_SECRET` environment variables.
8. Run `npm start`, open **Admin → Settings**, and click **Connect with Google**.

`google-oauth.json` and `client_secret*.json` are ignored by git. For desktop clients Google does not consider the client secret confidential (it can be extracted from any installed app), but it should still not be committed.

### Testing vs. production

- In **Testing** mode, refresh tokens expire after **7 days** and only listed test users (up to 100) can sign in. Expect to reconnect weekly during development.
- Before distributing the app, publish it (**Audience → Publish app**). With only non-sensitive scopes this does not require Google's review, but a privacy policy URL is recommended.

## Code map

| File | Responsibility |
|---|---|
| `google-auth/oauth.js` | PKCE, auth URL, loopback server, token exchange/refresh/revoke (pure Node) |
| `google-auth/token-store.js` | Encrypted session persistence with `safeStorage` |
| `google-auth/config.js` | Loads the OAuth client from env vars or `google-oauth.json` |
| `google-auth/index.js` | `GoogleAuthService`: `getStatus`, `signIn`, `cancelSignIn`, `signOut`, `getAccessToken` |
| `main.js` | IPC: `google:getStatus`, `google:signIn`, `google:cancelSignIn`, `google:signOut` |
| `preload.js` | `window.api.google.*` |
| `renderer/js/google-account.js` | Settings card UI |
| `tests/google-auth.test.js` | Unit tests (no network) |

## Next steps

Tracked as **P1.5** in [`ROADMAP.md`](../ROADMAP.md). Sync work that touches inventory data must wait for P0.2 (atomic writes and backups) and P0.3 (save failures block success).

- [ ] Create the inventory spreadsheet in the user's Drive on first connect and store its `spreadsheetId`.
- [ ] Push local changes to the sheet (local `.xlsx` stays the source of truth; works offline).
- [ ] Pull edits made in the sheet (polling via `files.get` `modifiedTime`), with per-row updates to avoid overwriting concurrent changes.
- [ ] Show sync state (last synced, pending changes, errors) in the Settings card.

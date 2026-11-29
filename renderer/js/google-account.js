// ---- GOOGLE ACCOUNT (Settings) ----
// Sign-in skeleton: connects/disconnects a Google account. Sheets sync is not wired yet.
var googleStatus = null;
var googleStatusEl  = $id('googleAccountStatus');
var googleSignInBtn = $id('googleSignInBtn');
var googleCancelBtn = $id('googleCancelBtn');
var googleSignOutBtn = $id('googleSignOutBtn');

function googleApiAvailable() {
  return !!(window.api && window.api.google);
}

function renderGoogleAccount() {
  if (!googleStatusEl) return;
  var s = googleStatus;
  var message, tone = '';

  if (!googleApiAvailable()) {
    message = t('googleUnavailable');
  } else if (!s) {
    message = t('googleChecking');
  } else if (!s.configured) {
    message = t('googleNotConfigured');
    tone = 'is-warning';
  } else if (s.signingIn) {
    message = t('googleWaiting');
  } else if (s.signedIn) {
    message = t('googleConnectedAs', s.email || s.name || t('googleUnknownAccount'));
    if (!s.persistent) message += ' ' + t('googleNotPersistent');
    tone = 'is-connected';
  } else {
    message = t('googleDisconnected');
  }

  googleStatusEl.textContent = message;
  googleStatusEl.className = 'google-account-status' + (tone ? ' ' + tone : '');

  var configured = !!(s && s.configured);
  var signingIn = !!(s && s.signingIn);
  var signedIn = !!(s && s.signedIn);
  if (googleSignInBtn) {
    googleSignInBtn.classList.toggle('hidden', signedIn);
    googleSignInBtn.disabled = !configured || signingIn;
  }
  if (googleCancelBtn) googleCancelBtn.classList.toggle('hidden', !signingIn);
  if (googleSignOutBtn) googleSignOutBtn.classList.toggle('hidden', !signedIn || signingIn);
}

function translateGoogleAccount() {
  setText('googleAccountTitle', 'googleAccountTitle');
  setText('googleAccountBadge', 'googlePreview');
  setText('googleAccountDesc', 'googleAccountDesc');
  setText('googleSignInBtn', 'googleSignIn');
  setText('googleCancelBtn', 'cancel');
  setText('googleSignOutBtn', 'googleSignOut');
  renderGoogleAccount();
}

async function refreshGoogleStatus() {
  if (!googleApiAvailable()) { renderGoogleAccount(); return; }
  try { googleStatus = await window.api.google.getStatus(); }
  catch (err) { console.error(err); }
  renderGoogleAccount();
}

function googleErrorMessage(code) {
  var key = 'googleErr_' + code;
  var msg = t(key);
  return msg === key ? t('googleErr_unknown') : msg;
}

if (googleSignInBtn) {
  googleSignInBtn.addEventListener('click', async function () {
    if (!googleApiAvailable() || googleSignInBtn.disabled) return;
    googleStatus = Object.assign({}, googleStatus, { signingIn: true });
    renderGoogleAccount();
    try {
      var result = await window.api.google.signIn();
      googleStatus = result.status;
      if (result.ok) showToast(t('googleSignedIn'), 'success');
      else if (result.code !== 'canceled') showToast(googleErrorMessage(result.code), 'error');
    } catch (err) {
      console.error(err);
      showToast(t('googleErr_unknown'), 'error');
      await refreshGoogleStatus();
    }
    renderGoogleAccount();
  });
}

if (googleCancelBtn) {
  googleCancelBtn.addEventListener('click', function () {
    if (googleApiAvailable()) window.api.google.cancelSignIn();
  });
}

if (googleSignOutBtn) {
  googleSignOutBtn.addEventListener('click', async function () {
    if (!googleApiAvailable()) return;
    googleSignOutBtn.disabled = true;
    try {
      var result = await window.api.google.signOut();
      googleStatus = result.status;
      showToast(t('googleSignedOut'), 'info');
    } catch (err) {
      console.error(err);
      showToast(t('googleErr_unknown'), 'error');
    } finally {
      googleSignOutBtn.disabled = false;
    }
    renderGoogleAccount();
  });
}

refreshGoogleStatus();

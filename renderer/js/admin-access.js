// ---- OPTIONAL ADMIN ACCESS ----

var pendingAdminTab = 'admin';
var adminReturnFocus = null;
var adminUnlockInProgress = false;

function translateAdminAccess() {
  var labels = {
    adminSecurityTitle: 'adminSecurityTitle', adminSecurityHint: 'adminSecurityHint',
    adminPasswordHint: 'adminPasswordHint', lblCurrentAdminPassword: 'currentAdminPassword',
    lblNewAdminPassword: 'newAdminPassword', lblConfirmAdminPassword: 'confirmAdminPassword',
    btnRemoveAdminPassword: 'removeAdminPassword', btnLockAdmin: 'lockAdmin',
    adminUnlockTitle: 'adminUnlockTitle', adminUnlockHint: 'adminUnlockHint',
    lblAdminUnlockPassword: 'adminPassword', btnUnlockAdmin: 'unlockAdmin', btnCancelAdminUnlock: 'cancel'
  };
  Object.keys(labels).forEach(function (id) { setText(id, labels[id]); });
  setText('adminSecurityStatus', adminState.enabled ? 'adminSecurityEnabled' : 'adminSecurityDisabled');
  setText('btnSaveAdminPassword', adminState.enabled ? 'changeAdminPassword' : 'enableAdminPassword');
  $id('currentAdminPasswordGroup').hidden = !adminState.enabled;
  $id('currentAdminPassword').required = adminState.enabled;
  $id('btnRemoveAdminPassword').hidden = !adminState.enabled;
  $id('btnLockAdmin').hidden = !adminState.enabled;
  ['adminUnlockError', 'adminPasswordError'].forEach(function (id) {
    var element = $id(id);
    if (element.dataset.errorKey) element.textContent = t(element.dataset.errorKey);
  });
}

function setAdminError(id, key) {
  var element = $id(id);
  element.dataset.errorKey = key || '';
  element.textContent = key ? t(key) : '';
}

async function initAdminAccess() {
  try {
    if (apiAvailable()) adminState = await window.api.getAdminStatus();
    else adminState = { enabled: false, unlocked: true };
    translateAdminAccess();
  } catch (error) {
    console.error(error);
    showToast(t('adminAccessError'), 'error');
  }
}

function requestAdminAccess(tabName) {
  pendingAdminTab = tabName || 'admin';
  adminReturnFocus = document.activeElement;
  setAdminError('adminUnlockError');
  $id('adminUnlockPassword').value = '';
  $id('adminUnlockOverlay').classList.remove('hidden');
  $id('adminUnlockPassword').focus();
}

function closeAdminUnlock() {
  if (adminUnlockInProgress) return;
  $id('adminUnlockOverlay').classList.add('hidden');
  $id('adminUnlockPassword').value = '';
  if (adminReturnFocus) adminReturnFocus.focus();
}

$id('adminUnlockForm').addEventListener('submit', async function (event) {
  event.preventDefault();
  var button = $id('btnUnlockAdmin');
  if (button.disabled || inventoryBusy) return;
  button.disabled = true;
  adminUnlockInProgress = true;
  $id('btnCancelAdminUnlock').disabled = true;
  try {
    var valid = await window.api.unlockAdmin($id('adminUnlockPassword').value);
    $id('adminUnlockPassword').value = '';
    if (!valid) {
      setAdminError('adminUnlockError', 'adminPasswordWrong');
      $id('adminUnlockPassword').focus();
      return;
    }
    adminState = await window.api.getAdminStatus();
    await runInventoryOperation(async function () {
      await loadFromDB();
      adminUnlockInProgress = false;
      closeAdminUnlock();
      translateAdminAccess();
      switchTab(pendingAdminTab);
    });
  } catch (error) {
    console.error(error);
    setAdminError('adminUnlockError', 'adminAccessError');
  } finally {
    adminUnlockInProgress = false;
    $id('btnCancelAdminUnlock').disabled = false;
    button.disabled = false;
  }
});

$id('btnCancelAdminUnlock').addEventListener('click', closeAdminUnlock);
$id('adminUnlockOverlay').addEventListener('click', function (event) {
  if (event.target === event.currentTarget) closeAdminUnlock();
});
$id('adminUnlockForm').addEventListener('keydown', function (event) {
  if (event.key === 'Escape') { event.preventDefault(); closeAdminUnlock(); }
  if (event.key === 'Tab') {
    var first = $id('adminUnlockPassword');
    var last = $id('btnCancelAdminUnlock');
    if (adminUnlockInProgress) { event.preventDefault(); first.focus(); return; }
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
});

async function updateAdminPassword(remove) {
  return runInventoryOperation(async function () {
    setAdminError('adminPasswordError');
    var next = remove ? '' : $id('newAdminPassword').value;
    if (!remove && (next.trim().length < 4 || next.length > 128)) {
      setAdminError('adminPasswordError', 'adminPasswordInvalid'); return;
    }
    if (!remove && next !== $id('confirmAdminPassword').value) {
      setAdminError('adminPasswordError', 'adminPasswordMismatch'); return;
    }
    $id('btnSaveAdminPassword').disabled = true;
    $id('btnRemoveAdminPassword').disabled = true;
    try {
      var valid = await window.api.setAdminPassword($id('currentAdminPassword').value, next);
      if (!valid) { setAdminError('adminPasswordError', 'adminPasswordWrong'); return; }
      $id('adminPasswordForm').reset();
      adminState = await window.api.getAdminStatus();
      translateAdminAccess();
      showToast(t(remove ? 'adminPasswordRemoved' : 'adminPasswordSaved'), 'success');
    } catch (error) {
      console.error(error);
      setAdminError('adminPasswordError', 'adminAccessError');
    } finally {
      $id('btnSaveAdminPassword').disabled = false;
      $id('btnRemoveAdminPassword').disabled = false;
    }
  });
}

$id('adminPasswordForm').addEventListener('submit', function (event) {
  event.preventDefault();
  updateAdminPassword(false);
});
$id('btnRemoveAdminPassword').addEventListener('click', function () { updateAdminPassword(true); });
$id('btnLockAdmin').addEventListener('click', async function () {
  await runInventoryOperation(async function () {
    try {
      await window.api.lockAdmin();
      adminState = await window.api.getAdminStatus();
      switchTab('explorer');
      products = products.map(function (product) {
        var publicProduct = Object.assign({}, product);
        delete publicProduct.purchasePrice;
        delete publicProduct.boxPurchasePrice;
        return publicProduct;
      });
      sales = [];
      $id('adminPasswordForm').reset();
      setAdminError('adminPasswordError');
      $id('dbList').innerHTML = '';
      resetForm();
      refreshProductViews();
      await loadFromDB();
      $id('explorerSearch').focus();
    } catch (error) {
      console.error(error);
      showToast(t('adminAccessError'), 'error');
    }
  });
});

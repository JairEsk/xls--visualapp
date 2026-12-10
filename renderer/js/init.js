// ---- INIT ----
(async function init() {
  lang = localStorage.getItem('lang') || 'en';
  currentDbName = localStorage.getItem('dbName') || '';
  loadTitle();
  updateDbNameLabel();
  updateCategoryOptions();
  translateAllUI();
  rebuildTableHead();
  await runInventoryOperation(async function () {
    await initAdminAccess();
    await loadFromDB();
  });
  renderCart();
})();

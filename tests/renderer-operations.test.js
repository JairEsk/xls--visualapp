const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { roundMoney } = require('../shared/money');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function renderer() {
  const nodes = new Map();
  function node(id) {
    if (nodes.has(id)) return nodes.get(id);
    const classes = new Set(['hidden']);
    const element = {
      id, value: '', textContent: '', innerHTML: '', dataset: {}, style: {}, disabled: false,
      children: [], listeners: {},
      classList: { add: value => classes.add(value), remove: value => classes.delete(value), contains: value => classes.has(value) },
      addEventListener(event, callback) { (this.listeners[event] ||= []).push(callback); },
      appendChild(child) { this.children.push(child); },
      querySelector: () => null, querySelectorAll: () => [], focus() {}, select() {}, reset() {},
      async emit(event, extra = {}) {
        for (const listener of this.listeners[event] || []) {
          await listener({ preventDefault() {}, target: this, currentTarget: this, ...extra });
        }
      }
    };
    nodes.set(id, element);
    return element;
  }
  const api = { getProducts: jest.fn(), getSales: jest.fn().mockResolvedValue([]), saveProducts: jest.fn().mockResolvedValue(true), completeSale: jest.fn() };
  const context = vm.createContext({
    roundMoney, console: { error: jest.fn() }, setTimeout: jest.fn(), clearTimeout: jest.fn(),
    window: { api }, localStorage: { getItem: jest.fn(), setItem: jest.fn() },
    document: {
      getElementById: node, createElement: () => node('created-' + nodes.size),
      querySelector: selector => selector === 'main' || selector === 'header' ? node(selector) : null,
      querySelectorAll: () => [], activeElement: null
    }
  });
  for (const name of ['app-core', 'explorer-pos', 'projects', 'sales', 'admin-access', 'i18n-ui']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/js', name + '.js'), 'utf8'), context);
  }
  context.adminState = { enabled: true, unlocked: true };
  context.currentDbName = 'A';
  context.products = [{ id: '1', name: 'Pencil', stock: 10, salePrice: 5 }];
  context.cart = [{ product: context.products[0], quantity: 1 }];
  context.refreshProductViews = jest.fn();
  context.renderCart = jest.fn();
  context.renderTable = jest.fn();
  context.resetForm = jest.fn();
  context.updateDbNameLabel = jest.fn();
  context.updateHelpDbName = jest.fn();
  context.showToast = jest.fn();
  context.escapeHtml = value => String(value || '');
  return { context, api, node };
}

test('failed project reads preserve the active name, inventory, ledger and cart without success', async () => {
  const { context, api } = renderer();
  const previous = { products: context.products, sales: context.sales, cart: context.cart };
  api.getProducts.mockRejectedValue(new Error('Unreadable B'));
  expect(await context.switchToDb('B')).toBe(false);
  expect(context.currentDbName).toBe('A');
  expect(context.localStorage.setItem).not.toHaveBeenCalled();
  for (const key of Object.keys(previous)) expect(context[key]).toBe(previous[key]);
  expect(context.showToast).toHaveBeenCalledWith(context.t('dbLoadError'), 'error');
  expect(context.showToast.mock.calls.some(call => call[1] === 'success')).toBe(false);
});

test('a project switch publishes only after its load and prevents a second overlapping switch', async () => {
  const { context, api } = renderer();
  const read = deferred();
  api.getProducts.mockReturnValue(read.promise);
  const switching = context.switchToDb('B');
  expect(context.currentDbName).toBe('A');
  expect(await context.switchToDb('C')).toBe(false);
  read.resolve([{ id: '2', name: 'Eraser', salePrice: 2, stock: 5 }]);
  expect(await switching).toBe(true);
  expect(context.currentDbName).toBe('B');
  expect(context.localStorage.setItem).toHaveBeenCalledWith('dbName', 'B');
  expect(context.cart).toEqual([]);
  expect(api.getProducts).toHaveBeenCalledTimes(1);
});

test('pending checkout prevents reopening, duplicate submission, edits and project changes until reload', async () => {
  const { context, api, node } = renderer();
  const write = deferred();
  const read = deferred();
  api.completeSale.mockReturnValue(write.promise);
  api.getProducts.mockReturnValue(read.promise);
  context.beginPriceEdit('1', 5);
  const priceInput = node('exp-price-1').children[0];
  priceInput.value = '20';
  const sale = context.executeCompleteSale();
  expect(node('main').inert).toBe(true);
  context.openSaleConfirmModal();
  context.updateChangeCalculation(5);
  expect(node('saleConfirmBtn').disabled).toBe(true);
  await context.executeCompleteSale();
  await priceInput.emit('blur');
  await context.setTimeout.mock.calls.at(-1)[0]();
  await context.switchToDb('B');
  expect(api.completeSale).toHaveBeenCalledTimes(1);
  expect(api.saveProducts).not.toHaveBeenCalled();
  expect(api.getProducts).not.toHaveBeenCalled();
  expect(context.products[0].salePrice).toBe(5);
  write.resolve(true);
  await Promise.resolve();
  await Promise.resolve();
  expect(context.inventoryBusy).toBe(true);
  expect(context.products[0].stock).toBe(9);
  read.resolve([{ id: '1', name: 'Pencil', salePrice: 5, stock: 9 }]);
  await sale;
  expect(context.inventoryBusy).toBe(false);
  expect(node('main').inert).toBe(false);
  expect(context.cart).toEqual([]);
  expect(context.currentDbName).toBe('A');
});

test('an earlier price write blocks checkout until it finishes and blur cannot write twice', async () => {
  const { context, api, node } = renderer();
  const write = deferred();
  api.saveProducts.mockReturnValue(write.promise);
  context.beginPriceEdit('1', 5);
  const input = node('exp-price-1').children[0];
  input.value = '7';
  const editing = input.emit('keydown', { key: 'Enter' });
  await input.emit('blur');
  await context.setTimeout.mock.calls.at(-1)[0]();
  await context.executeCompleteSale();
  expect(api.saveProducts).toHaveBeenCalledTimes(1);
  expect(api.completeSale).not.toHaveBeenCalled();
  write.resolve(true);
  await editing;
  expect(context.inventoryBusy).toBe(false);
});

test('failed checkout releases the workspace and preserves the cart', async () => {
  const { context, api, node } = renderer();
  api.completeSale.mockRejectedValue(new Error('Disk failure'));
  await context.executeCompleteSale();
  expect(context.cart).toHaveLength(1);
  expect(context.products[0].stock).toBe(10);
  expect(context.inventoryBusy).toBe(false);
  expect(node('main').inert).toBe(false);
});

test('failed price writes restore the previous price and allow a fresh editor', async () => {
  const { context, api, node } = renderer();
  api.saveProducts.mockRejectedValueOnce(new Error('Disk failure'));
  context.beginPriceEdit('1', 5);
  const input = node('exp-price-1').children[0];
  input.value = '7';
  await input.emit('keydown', { key: 'Enter' });
  expect(context.products[0].salePrice).toBe(5);
  expect(context.cart[0].product.salePrice).toBe(5);
  expect(node('exp-price-1').textContent).toBe('$5.00');
  context.beginPriceEdit('1', 5);
  const retry = node('exp-price-1').children.at(-1);
  retry.value = '8';
  await retry.emit('keydown', { key: 'Enter' });
  expect(api.saveProducts).toHaveBeenCalledTimes(2);
  expect(context.products[0].salePrice).toBe(8);
});

test('startup holds the operation lock until its original database has loaded', async () => {
  const { context, api } = renderer();
  const read = deferred();
  api.getProducts.mockReturnValue(read.promise);
  context.initAdminAccess = jest.fn().mockResolvedValue();
  context.loadTitle = jest.fn();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/js/init.js'), 'utf8'), context);
  await Promise.resolve();
  expect(context.inventoryBusy).toBe(true);
  expect(await context.switchToDb('B')).toBe(false);
  read.resolve(context.products);
  await new Promise(resolve => setImmediate(resolve));
  expect(context.inventoryBusy).toBe(false);
  expect(api.getProducts).toHaveBeenCalledTimes(1);
});

test('committed checkout preserves deducted stock when reloading fails', async () => {
  const { context, api } = renderer();
  api.completeSale.mockResolvedValue(true);
  api.getProducts.mockRejectedValue(new Error('Read failure'));
  await context.executeCompleteSale();
  expect(context.cart).toEqual([]);
  expect(context.products[0].stock).toBe(9);
});

test('cashier uses rounded unit prices and accepts exact cash for three 10-cent units', () => {
  const { context, node } = renderer();
  context.products[0].salePrice = 0.1;
  context.cart[0].quantity = 3;
  expect(context.calculateCartTotals().total).toBe(0.3);
  node('cashReceived').value = '0.30';
  context.updateChangeCalculation(0.3);
  expect(node('saleConfirmBtn').disabled).toBe(false);
  context.products[0].salePrice = 2.675;
  context.cart[0].quantity = 2;
  expect(context.formatCurrency(2.675)).toBe('$2.68');
  expect(context.calculateCartTotals().total).toBe(5.36);
});

test('restoring Admin on the Projects subpanel reloads its emptied list', () => {
  const { context, node } = renderer();
  context.document.querySelector = selector => selector.includes('data-subtab="projects"') ? node('projects-tab') : null;
  context.renderDbList = jest.fn();
  context.switchTab('admin');
  expect(context.renderDbList).toHaveBeenCalledTimes(1);
});

test('unlock close, Escape and outside clicks are disabled while authentication is pending', async () => {
  const { context, api, node } = renderer();
  const auth = deferred();
  api.unlockAdmin = jest.fn().mockReturnValue(auth.promise);
  api.getAdminStatus = jest.fn().mockResolvedValue({ enabled: true, unlocked: true });
  api.getProducts.mockResolvedValue(context.products);
  context.requestAdminAccess('admin');
  const submitting = node('adminUnlockForm').emit('submit');
  expect(node('btnCancelAdminUnlock').disabled).toBe(true);
  context.closeAdminUnlock();
  await node('adminUnlockForm').emit('keydown', { key: 'Escape' });
  await node('adminUnlockOverlay').emit('click');
  expect(node('adminUnlockOverlay').classList.contains('hidden')).toBe(false);
  auth.resolve(true);
  await submitting;
  expect(node('adminUnlockOverlay').classList.contains('hidden')).toBe(true);
  expect(node('btnCancelAdminUnlock').disabled).toBe(false);
});

test('language switching repaints payment rows and active password errors', () => {
  const { context, node } = renderer();
  context.setAdminError('adminPasswordError', 'adminPasswordMismatch');
  context.setAdminError('adminUnlockError', 'adminPasswordWrong');
  context.sales = [{ total: 5, paymentMethod: 'Cash' }];
  context.switchLanguage('es');
  expect(node('salesTableBody').innerHTML).toContain('Efectivo');
  expect(node('adminPasswordError').textContent).toBe(context.i18n.es.adminPasswordMismatch);
  expect(node('adminUnlockError').textContent).toBe(context.i18n.es.adminPasswordWrong);
  context.switchLanguage('en');
  expect(node('salesTableBody').innerHTML).toContain('Cash');
});

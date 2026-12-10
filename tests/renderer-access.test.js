const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadRenderer() {
  const nodes = new Map();
  const context = vm.createContext({
    roundMoney: require('../shared/money').roundMoney,
    console: { error: jest.fn() },
    window: { api: { getProducts: jest.fn(), getSales: jest.fn() } },
    document: {
      querySelectorAll: () => [],
      querySelector: () => null,
      getElementById(id) {
        if (!nodes.has(id)) nodes.set(id, { innerHTML: '', textContent: '' });
        return nodes.get(id);
      },
      createElement: () => ({ textContent: '', get innerHTML() { return this.textContent; } })
    }
  });
  for (const file of ['app-core.js', 'sales.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/js', file), 'utf8'), context);
  }
  return context;
}

test('sales load failure does not prevent refreshing products', async () => {
  const context = loadRenderer();
  const products = [{ id: '1', name: 'Pencil' }];
  context.adminState.unlocked = true;
  context.window.api.getProducts.mockResolvedValue(products);
  context.window.api.getSales.mockRejectedValue(new Error('Damaged sales sheet'));
  context.refreshProductViews = jest.fn();
  context.showToast = jest.fn();
  await context.loadFromDB();
  expect(context.products).toEqual(products);
  expect(context.sales).toEqual([]);
  expect(context.refreshProductViews).toHaveBeenCalledTimes(1);
  expect(context.showToast).not.toHaveBeenCalled();
});

test('locked product loading does not request private sales history', async () => {
  const context = loadRenderer();
  context.window.api.getProducts.mockResolvedValue([]);
  await context.loadFromDB();
  expect(context.window.api.getSales).not.toHaveBeenCalled();
});

test.each([['en', 'Cash'], ['es', 'Efectivo']])('cash history uses the current UI language: %s', (language, label) => {
  const context = loadRenderer();
  context.lang = language;
  context.sales = [{ paymentMethod: 'Cash', total: 5 }, { paymentMethod: 'Efectivo', total: 5 }];
  context.renderSalesHistory();
  expect(context.document.getElementById('salesTableBody').innerHTML.match(new RegExp('>' + label + '<', 'g'))).toHaveLength(2);
});

const fs = require('fs');
const XLSX = require('xlsx');
const { saveProducts, loadProducts, saveSales, loadSales, completeSale, getDbPath, HEADERS, createProject } = require('../database');
const db = '__test_cashier_sale__';

beforeEach(() => {
  saveProducts([{ id: '1', name: 'Pencil', purchasePrice: 2, salePrice: 5, stock: 10 }], db);
});
afterEach(() => {
  jest.restoreAllMocks();
  fs.unlinkSync(getDbPath(db));
});

test('cashier sale uses stored prices, preserves costs, and saves the ledger with stock', () => {
  completeSale([{ productId: '1', quantity: 3, salePrice: 0 }], 20, db);
  expect(loadProducts(db)[0]).toMatchObject({ stock: 7, purchasePrice: 2, salePrice: 5 });
  expect(loadSales(db)[0]).toMatchObject({ total: 15, received: 20, change: 5, itemsCount: 3 });
});

test.each([
  [], [{ productId: '1', quantity: -1 }], [{ productId: '1', quantity: 1.5 }],
  [{ productId: 'missing', quantity: 1 }], [{ productId: '1', quantity: 11 }],
  [{ productId: '1', quantity: 6 }, { productId: '1', quantity: 6 }]
].map(items => [items]))('invalid sale cannot change stock or ledger: %p', items => {
  expect(() => completeSale(items, 0, db)).toThrow();
  expect(loadProducts(db)[0].stock).toBe(10);
  expect(loadSales(db)).toEqual([]);
});

test('rejects insufficient cash without saving', () => {
  expect(() => completeSale([{ productId: '1', quantity: 1 }], 2, db)).toThrow('Insufficient cash');
  expect(loadProducts(db)[0].stock).toBe(10);
});

test('exact cash is accepted despite floating point rounding', () => {
  saveProducts([{ id: '1', name: 'Pencil', salePrice: 0.1, stock: 10 }], db);
  completeSale([{ productId: '1', quantity: 3 }], 0.3, db);
  expect(loadSales(db)[0]).toMatchObject({ total: 0.3, change: 0 });
});

test.each([[2.675, 2.68], [10.075, 10.08], [80.085, 80.09]])('legacy price %s uses shared per-unit cents', (price, rounded) => {
  saveProducts([{ id: '1', name: 'Pencil', salePrice: price, stock: 10 }], db);
  completeSale([{ productId: '1', quantity: 2 }], rounded * 2, db);
  expect(loadSales(db)[0]).toMatchObject({ total: rounded * 2, received: rounded * 2, change: 0 });
  expect(loadSales(db)[0].details).toContain('$' + rounded.toFixed(2));
});

test('positive sub-cent underpayment cannot become unspecified cash', () => {
  expect(() => completeSale([{ productId: '1', quantity: 1 }], 0.001, db)).toThrow('Insufficient cash');
  expect(loadProducts(db)[0].stock).toBe(10);
  expect(loadSales(db)).toEqual([]);
});

test('extra legacy columns stay in their workbook without mutating the project schema', () => {
  const headers = HEADERS.slice();
  const workbook = XLSX.readFile(getDbPath(db));
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets.Products);
  rows[0].location = 'Shelf A';
  workbook.Sheets.Products = XLSX.utils.json_to_sheet(rows);
  XLSX.writeFile(workbook, getDbPath(db));
  completeSale([{ productId: '1', quantity: 1 }], 5, db);
  expect(XLSX.utils.sheet_to_json(XLSX.readFile(getDbPath(db)).Sheets.Products)[0].location).toBe('Shelf A');
  expect(HEADERS).toEqual(headers);
  const fresh = db + '_new';
  try {
    createProject(fresh);
    const sheet = XLSX.readFile(getDbPath(fresh)).Sheets.Products;
    expect(XLSX.utils.sheet_to_json(sheet, { header: 1 })[0]).toEqual(headers);
  } finally {
    fs.unlinkSync(getDbPath(fresh));
  }
});

test('write failure leaves the original workbook intact', () => {
  jest.spyOn(fs, 'renameSync').mockImplementation(() => { throw new Error('Disk failure'); });
  expect(() => completeSale([{ productId: '1', quantity: 1 }], 0, db)).toThrow('Disk failure');
  expect(loadProducts(db)[0].stock).toBe(10);
  expect(loadSales(db)).toEqual([]);
  expect(fs.existsSync(getDbPath(db) + '.tmp')).toBe(false);
});

test('reads and updates Products when Sales is the first sheet', () => {
  saveSales([{ total: 10, itemsCount: 2, paymentMethod: 'Cash' }], db);
  const workbook = XLSX.readFile(getDbPath(db));
  workbook.SheetNames = ['Sales', 'Products'];
  XLSX.writeFile(workbook, getDbPath(db));

  completeSale([{ productId: '1', quantity: 2 }], 10, db);
  expect(loadProducts(db)[0]).toMatchObject({ name: 'Pencil', stock: 8, purchasePrice: 2 });
  expect(loadSales(db)).toHaveLength(2);
  const products = loadProducts(db);
  products[0].stock = 12;
  saveProducts(products, db);
  expect(loadProducts(db)[0].stock).toBe(12);
});

test('legacy first-sheet inventory migrates to Products without losing stock changes', () => {
  const workbook = XLSX.readFile(getDbPath(db));
  workbook.Sheets.Inventory = workbook.Sheets.Products;
  delete workbook.Sheets.Products;
  workbook.SheetNames = ['Inventory'];
  XLSX.writeFile(workbook, getDbPath(db));

  completeSale([{ productId: '1', quantity: 2 }], 10, db);
  expect(loadProducts(db)[0]).toMatchObject({ stock: 8, purchasePrice: 2 });
  expect(XLSX.readFile(getDbPath(db)).SheetNames).toContain('Products');
});

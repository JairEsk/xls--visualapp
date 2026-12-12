/**
 * Import Excel Tests
 *
 * Verifies that importing a workbook really replaces the current
 * project's products and sales: the source file is read and validated
 * first, the replacement happens in one atomic write, and an invalid
 * or unreadable file throws before anything changes.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const XLSX = require('xlsx');
const { loadProducts, saveProducts, loadSales, saveSales, importProject, getDbPath, HEADERS, SALES_HEADERS } = require('../database');

// ---- Test database helpers ----
const TEST_DB = '__test_import_excel__';
const SOURCE_DB = '__test_import_source__';
let tmpDir;

function cleanDb(name) {
  const dbPath = getDbPath(name);
  if (fs.existsSync(dbPath)) {
    if (fs.statSync(dbPath).isDirectory()) fs.rmdirSync(dbPath);
    else fs.unlinkSync(dbPath);
  }
  const tmpPath = dbPath + '.tmp';
  if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
}

function writeWorkbook(filePath, sheets) {
  const wb = XLSX.utils.book_new();
  for (const [name, rows, header] of sheets) {
    const ws = XLSX.utils.json_to_sheet(rows, { header });
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  XLSX.writeFile(wb, filePath, { bookType: 'xlsx' });
  return filePath;
}

const PRODUCTS = [
  { id: '1', barcode: '7501234567890', name: 'Pencil', category: 'Writing', purchasePrice: 3, salePrice: 5, stock: 100, soldByBox: false, boxUnits: 0, boxPurchasePrice: 0, boxSalePrice: 0 },
  { id: '2', barcode: '', name: 'Notebook', category: 'Paper', purchasePrice: 10, salePrice: 18, stock: 40, soldByBox: false, boxUnits: 0, boxPurchasePrice: 0, boxSalePrice: 0 }
];
const SALES = [
  { date: '2026-12-11 10:00:00', total: 50, itemsCount: 2, paymentMethod: 'Efectivo', details: '2x Pencil ($5.00 c/u)', received: 50, change: 0 }
];

beforeEach(() => {
  cleanDb(TEST_DB);
  cleanDb(SOURCE_DB);
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pape-import-'));
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

afterAll(() => { cleanDb(TEST_DB); cleanDb(SOURCE_DB); });

// ============================================================
// IMPORT — ROUND-TRIP THROUGH A REAL WORKBOOK
// ============================================================
describe('importProject', () => {
  test('round-trip: a workbook written by the app imports into an empty project with matching data', () => {
    saveProducts(PRODUCTS, SOURCE_DB);
    saveSales(SALES, SOURCE_DB);
    const expectedProducts = loadProducts(SOURCE_DB);
    const expectedSales = loadSales(SOURCE_DB);

    const counts = importProject(getDbPath(SOURCE_DB), TEST_DB);

    expect(counts).toEqual({ products: 2, sales: 1 });
    expect(loadProducts(TEST_DB)).toEqual(expectedProducts);
    expect(loadSales(TEST_DB)).toEqual(expectedSales);
  });

  test('import replaces the existing project data', () => {
    saveProducts([{ id: '9', name: 'Old product', category: 'Other', purchasePrice: 1, salePrice: 2, stock: 3 }], TEST_DB);
    saveProducts(PRODUCTS, SOURCE_DB);
    saveSales(SALES, SOURCE_DB);

    importProject(getDbPath(SOURCE_DB), TEST_DB);

    const loaded = loadProducts(TEST_DB);
    expect(loaded).toHaveLength(2);
    expect(loaded.map(p => p.name)).toEqual(['Pencil', 'Notebook']);
    expect(loadSales(TEST_DB)).toHaveLength(1);
  });

  test('importing the project file onto itself keeps the data intact', () => {
    saveProducts(PRODUCTS, TEST_DB);
    saveSales(SALES, TEST_DB);

    const counts = importProject(getDbPath(TEST_DB), TEST_DB);

    expect(counts).toEqual({ products: 2, sales: 1 });
    expect(loadProducts(TEST_DB).map(p => p.name)).toEqual(['Pencil', 'Notebook']);
    expect(loadSales(TEST_DB)).toHaveLength(1);
  });

  test('a workbook without a Sales sheet imports with zero sales', () => {
    const file = writeWorkbook(path.join(tmpDir, 'no-sales.xlsx'), [
      ['Products', [{ id: '1', barcode: '', name: 'Ruler', category: 'School', purchase_price: 4, sale_price: 8, stock: 15, sold_by_box: 'false', box_units: 0, box_purchase_price: 0, box_sale_price: 0 }], HEADERS]
    ]);

    const counts = importProject(file, TEST_DB);

    expect(counts).toEqual({ products: 1, sales: 0 });
    expect(loadProducts(TEST_DB)[0].name).toBe('Ruler');
    expect(loadSales(TEST_DB)).toEqual([]);
  });

  // ============================================================
  // IMPORT — INVALID FILES CHANGE NOTHING
  // ============================================================
  test('a workbook missing product columns throws and preserves the current project', () => {
    saveProducts([{ id: '1', name: 'Keep me', category: 'Other', purchasePrice: 1, salePrice: 2, stock: 5 }], TEST_DB);
    const file = writeWorkbook(path.join(tmpDir, 'bad-headers.xlsx'), [
      ['Products', [{ id: '1', name: 'Nope' }], ['id', 'name']]
    ]);

    expect(() => importProject(file, TEST_DB)).toThrow(/missing column/);
    const loaded = loadProducts(TEST_DB);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe('Keep me');
  });

  test('a workbook with an invalid Sales sheet throws and preserves the current project', () => {
    saveProducts([{ id: '1', name: 'Keep me', category: 'Other', purchasePrice: 1, salePrice: 2, stock: 5 }], TEST_DB);
    const productRows = PRODUCTS.map(p => ({
      id: p.id, barcode: p.barcode, name: p.name, category: p.category,
      purchase_price: p.purchasePrice, sale_price: p.salePrice, stock: p.stock,
      sold_by_box: 'false', box_units: 0, box_purchase_price: 0, box_sale_price: 0
    }));
    const file = writeWorkbook(path.join(tmpDir, 'bad-sales.xlsx'), [
      ['Products', productRows, HEADERS],
      ['Sales', [{ date: '2026-12-11' }], ['date']]
    ]);

    expect(() => importProject(file, TEST_DB)).toThrow(/missing column/);
    expect(loadProducts(TEST_DB).map(p => p.name)).toEqual(['Keep me']);
  });

  test('a file that is not a workbook throws and writes nothing', () => {
    const file = path.join(tmpDir, 'not-a-workbook.xlsx');
    fs.writeFileSync(file, 'this is not an Excel file');

    expect(() => importProject(file, TEST_DB)).toThrow();
    expect(fs.existsSync(getDbPath(TEST_DB))).toBe(false);
  });

  test('a missing source file throws and writes nothing', () => {
    const file = path.join(tmpDir, 'does-not-exist.xlsx');

    expect(() => importProject(file, TEST_DB)).toThrow();
    expect(fs.existsSync(getDbPath(TEST_DB))).toBe(false);
  });
});

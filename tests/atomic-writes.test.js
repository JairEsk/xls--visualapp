/**
 * Atomic Writes Tests
 *
 * Verifies that saving a workbook never leaves a half-written .xlsx
 * behind: writes go to a temp file first and are renamed over the
 * target, so a failure leaves the previous file intact and no .tmp
 * file behind.
 */

const fs = require('fs');
const XLSX = require('xlsx');
const { loadProducts, saveProducts, loadSales, saveSales, createProject, writeWorkbookAtomic, getDbPath } = require('../database');

// ---- Test database helpers ----
const TEST_DB = '__test_atomic_writes__';

function cleanDb(name) {
  const dbPath = getDbPath(name);
  if (fs.existsSync(dbPath)) {
    if (fs.statSync(dbPath).isDirectory()) fs.rmdirSync(dbPath);
    else fs.unlinkSync(dbPath);
  }
  const tmpPath = dbPath + '.tmp';
  if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
}

function cleanTestDbs() {
  cleanDb(TEST_DB);
}

beforeEach(() => { cleanTestDbs(); });
afterAll(() => { cleanTestDbs(); });

// ============================================================
// ATOMIC WRITES — NO TEMP FILE LEFT BEHIND, DATA INTACT
// ============================================================
describe('atomic writes', () => {
  test('saveProducts leaves no .tmp file and data round-trips', () => {
    const products = [
      { id: '1', name: 'Pencil', category: 'Writing', purchasePrice: 3, salePrice: 5, stock: 100 }
    ];
    saveProducts(products, TEST_DB);
    expect(fs.existsSync(getDbPath(TEST_DB) + '.tmp')).toBe(false);
    const loaded = loadProducts(TEST_DB);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe('Pencil');
    expect(loaded[0].stock).toBe(100);
  });

  test('saveSales leaves no .tmp file and data round-trips', () => {
    const sales = [
      { date: '2026-12-05', total: 50, itemsCount: 2, paymentMethod: 'cash', details: 'Pencil x2', received: 50, change: 0 }
    ];
    saveSales(sales, TEST_DB);
    expect(fs.existsSync(getDbPath(TEST_DB) + '.tmp')).toBe(false);
    const loaded = loadSales(TEST_DB);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].total).toBe(50);
  });

  test('createProject leaves no .tmp file behind', () => {
    expect(createProject(TEST_DB)).toBe(true);
    expect(fs.existsSync(getDbPath(TEST_DB) + '.tmp')).toBe(false);
    expect(loadProducts(TEST_DB)).toEqual([]);
  });

  test('FIX: a failed rename leaves the previous file intact and removes the temp file', () => {
    // First save succeeds.
    const products = [
      { id: '1', name: 'Notebook', category: 'Paper', purchasePrice: 10, salePrice: 18, stock: 40 }
    ];
    saveProducts(products, TEST_DB);
    const dbPath = getDbPath(TEST_DB);
    const before = fs.readFileSync(dbPath);

    // Make the rename fail: replace the target with a non-empty directory,
    // so renameSync(tmp, dbPath) cannot overwrite it.
    fs.unlinkSync(dbPath);
    fs.mkdirSync(dbPath);
    fs.writeFileSync(dbPath + '/keep.txt', 'must survive');

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet([{ id: '9', name: 'ShouldNotLand' }], { header: ['id', 'name'] });
    XLSX.utils.book_append_sheet(wb, ws, 'Products');

    expect(() => writeWorkbookAtomic(wb, dbPath)).toThrow();

    // Temp file cleaned up, placeholder directory untouched.
    expect(fs.existsSync(dbPath + '.tmp')).toBe(false);
    expect(fs.existsSync(dbPath + '/keep.txt')).toBe(true);

    // Restore the good file and confirm it still loads.
    fs.unlinkSync(dbPath + '/keep.txt');
    fs.rmdirSync(dbPath);
    fs.writeFileSync(dbPath, before);
    expect(loadProducts(TEST_DB)[0].name).toBe('Notebook');
  });
});

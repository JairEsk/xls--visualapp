/**
 * Export Excel Tests
 *
 * Verifies that exporting a project produces a real .xlsx copy of the
 * current workbook at the chosen destination: the current products and
 * sales are saved first, so the exported file matches what the user
 * sees, and failures throw instead of being reported as success.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const XLSX = require('xlsx');
const { loadProducts, loadSales, exportProject, getDbPath } = require('../database');

// ---- Test database helpers ----
const TEST_DB = '__test_export_excel__';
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

function readSheetRows(filePath, sheetName) {
  const wb = XLSX.readFile(filePath);
  const ws = wb.Sheets[sheetName];
  return XLSX.utils.sheet_to_json(ws, { defval: '' });
}

beforeEach(() => {
  cleanDb(TEST_DB);
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pape-export-'));
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

afterAll(() => { cleanDb(TEST_DB); });

// ============================================================
// EXPORT — A REAL COPY OF THE CURRENT WORKBOOK
// ============================================================
describe('exportProject', () => {
  test('exported file contains the current products and sales, saved first', () => {
    const products = [
      { id: '1', barcode: '7501234567890', name: 'Pencil', category: 'Writing', purchasePrice: 3, salePrice: 5, stock: 100, soldByBox: false, boxUnits: 0, boxPurchasePrice: 0, boxSalePrice: 0 },
      { id: '2', barcode: '', name: 'Notebook', category: 'Paper', purchasePrice: 10, salePrice: 18, stock: 40, soldByBox: false, boxUnits: 0, boxPurchasePrice: 0, boxSalePrice: 0 }
    ];
    const sales = [
      { date: '2026-12-11 10:00:00', total: 50, itemsCount: 2, paymentMethod: 'Efectivo', details: '2x Pencil ($5.00 c/u)', received: 50, change: 0 }
    ];
    const dest = path.join(tmpDir, 'exported.xlsx');

    const returned = exportProject(products, sales, TEST_DB, dest);

    expect(returned).toBe(dest);
    expect(fs.existsSync(dest)).toBe(true);

    const productRows = readSheetRows(dest, 'Products');
    expect(productRows).toHaveLength(2);
    expect(productRows[0].name).toBe('Pencil');
    expect(Number(productRows[0].stock)).toBe(100);
    expect(productRows[1].name).toBe('Notebook');

    const salesRows = readSheetRows(dest, 'Sales');
    expect(salesRows).toHaveLength(1);
    expect(Number(salesRows[0].total)).toBe(50);
  });

  test('exporting again overwrites the destination with the latest data', () => {
    const dest = path.join(tmpDir, 'exported.xlsx');
    exportProject([{ id: '1', name: 'Old', category: 'Other', purchasePrice: 1, salePrice: 2, stock: 1 }], [], TEST_DB, dest);
    exportProject([{ id: '1', name: 'New', category: 'Other', purchasePrice: 1, salePrice: 2, stock: 7 }], [], TEST_DB, dest);

    const rows = readSheetRows(dest, 'Products');
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('New');
    expect(Number(rows[0].stock)).toBe(7);
  });

  test('exporting onto the project file itself succeeds and keeps the data', () => {
    const products = [
      { id: '1', name: 'Eraser', category: 'School', purchasePrice: 2, salePrice: 4, stock: 25 }
    ];
    const dbPath = getDbPath(TEST_DB);

    const returned = exportProject(products, [], TEST_DB, dbPath);

    expect(returned).toBe(dbPath);
    const loaded = loadProducts(TEST_DB);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe('Eraser');
    expect(loadSales(TEST_DB)).toEqual([]);
  });

  test('export throws when the destination directory does not exist', () => {
    const dest = path.join(tmpDir, 'no-such-dir', 'exported.xlsx');
    expect(() => exportProject([], [], TEST_DB, dest)).toThrow();
    expect(fs.existsSync(dest)).toBe(false);
  });
});

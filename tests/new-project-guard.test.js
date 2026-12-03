/**
 * New Project Overwrite Guard Tests
 *
 * Verifies that creating a project never wipes an existing database:
 * - createProject creates a new empty project
 * - createProject refuses (returns false) when the file already exists
 * - existing products survive a refused createProject
 * - names that sanitize to the same path are also protected
 */

const fs = require('fs');
const { loadProducts, saveProducts, createProject, getDbPath } = require('../database');

// ---- Test database helpers ----
const TEST_DB = '__test_new_project_guard__';

function cleanDb(name) {
  const dbPath = getDbPath(name);
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
}

function cleanTestDbs() {
  cleanDb(TEST_DB);
  cleanDb('a_b'); // file created by the sanitized-path test
}

beforeEach(() => { cleanTestDbs(); });
afterAll(() => { cleanTestDbs(); });

// ============================================================
// CREATE PROJECT — OVERWRITE GUARD
// ============================================================
describe('createProject — overwrite guard', () => {
  test('creates a new empty project and returns true', () => {
    const created = createProject(TEST_DB);
    expect(created).toBe(true);
    expect(fs.existsSync(getDbPath(TEST_DB))).toBe(true);
    expect(loadProducts(TEST_DB)).toEqual([]);
  });

  test('refuses to overwrite an existing empty project', () => {
    expect(createProject(TEST_DB)).toBe(true);
    expect(createProject(TEST_DB)).toBe(false);
  });

  test('FIX: existing products survive a refused createProject', () => {
    const products = [
      { id: '1', name: 'Pencil', category: 'Writing', purchasePrice: 3, salePrice: 5, stock: 100 },
      { id: '2', name: 'Notebook', category: 'Paper', purchasePrice: 10, salePrice: 18, stock: 40 }
    ];
    saveProducts(products, TEST_DB);

    const created = createProject(TEST_DB);
    expect(created).toBe(false);

    const loaded = loadProducts(TEST_DB);
    expect(loaded).toHaveLength(2);
    expect(loaded[0].name).toBe('Pencil');
    expect(loaded[0].stock).toBe(100);
    expect(loaded[1].name).toBe('Notebook');
    expect(loaded[1].stock).toBe(40);
  });

  test('FIX: names that sanitize to the same path are protected', () => {
    // getDbPath replaces invalid characters with '_', so 'a/b' and 'a_b'
    // resolve to the same .xlsx file. The guard must protect both.
    const products = [
      { id: '1', name: 'Eraser', category: 'Writing', purchasePrice: 2, salePrice: 4, stock: 25 }
    ];
    saveProducts(products, 'a/b');
    expect(getDbPath('a/b')).toBe(getDbPath('a_b'));

    const created = createProject('a_b');
    expect(created).toBe(false);
    expect(loadProducts('a/b')).toHaveLength(1);
    expect(loadProducts('a/b')[0].name).toBe('Eraser');
  });
});

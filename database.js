const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');

const HEADERS = [
  'id', 'barcode', 'name', 'category', 'purchase_price', 'sale_price',
  'stock', 'sold_by_box', 'box_units',
  'box_purchase_price', 'box_sale_price'
];

const SALES_HEADERS = [
  'date', 'total', 'items_count', 'payment_method', 'details', 'received', 'change'
];

function getDbPath(dbName) {
  var safe = (dbName || 'products').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'products';
  return path.join(DATA_DIR, safe + '.xlsx');
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Write the workbook atomically: write to a temp file in the same
// directory, then rename it over the target. A crash mid-write leaves
// the previous file intact instead of a half-written .xlsx. On failure
// the temp file is removed and the error is rethrown so callers can
// show it (the renderer already shows a toast on save errors).
function writeWorkbookAtomic(workbook, dbPath) {
  var tmpPath = dbPath + '.tmp';
  try {
    XLSX.writeFile(workbook, tmpPath, { bookType: 'xlsx' });
    fs.renameSync(tmpPath, dbPath);
  } catch (err) {
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (e) { /* best effort */ }
    throw err;
  }
}

function createEmptyWorkbook(dbPath) {
  var dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  var wb = XLSX.utils.book_new();
  var ws = XLSX.utils.json_to_sheet([], { header: HEADERS });
  XLSX.utils.book_append_sheet(wb, ws, 'Products');
  writeWorkbookAtomic(wb, dbPath);
  return true;
}

// Create a new empty project. Refuses to overwrite an existing database:
// returns false (and touches nothing) when the file already exists.
function createProject(dbName) {
  var dbPath = getDbPath(dbName);
  ensureDataDir();
  if (fs.existsSync(dbPath)) {
    return false;
  }
  createEmptyWorkbook(dbPath);
  return true;
}

function mapProductRow(r, i) {
  return {
    id: (r.id !== undefined && r.id !== '') ? String(r.id) : String(i + 1),
    barcode: (r.barcode !== undefined && r.barcode !== null) ? String(r.barcode).trim() : '',
    name: r.name || '',
    category: r.category || '',
    purchasePrice: Number(r.purchase_price) || 0,
    salePrice: Number(r.sale_price) || 0,
    stock: Math.max(0, Number(r.stock) || 0),
    soldByBox: r.sold_by_box === true || r.sold_by_box === 'true' || r.sold_by_box === 1 || r.sold_by_box === '1',
    boxUnits: Number(r.box_units) || 0,
    boxPurchasePrice: Number(r.box_purchase_price) || 0,
    boxSalePrice: Number(r.box_sale_price) || 0
  };
}

function productToRow(p, i) {
  return {
    id: (p.id !== undefined && p.id !== '') ? String(p.id) : String(i + 1),
    barcode: (p.barcode !== undefined && p.barcode !== null) ? String(p.barcode).trim() : '',
    name: p.name || '',
    category: p.category || '',
    purchase_price: Number(p.purchasePrice) || 0,
    sale_price: Number(p.salePrice) || 0,
    stock: Math.max(0, Number(p.stock) || 0),
    sold_by_box: p.soldByBox ? 'true' : 'false',
    box_units: Number(p.boxUnits) || 0,
    box_purchase_price: Number(p.boxPurchasePrice) || 0,
    box_sale_price: Number(p.boxSalePrice) || 0
  };
}

function mapSaleRow(r) {
  return {
    date: r.date || '',
    total: Number(r.total) || 0,
    itemsCount: Number(r.items_count) || 0,
    paymentMethod: r.payment_method || '',
    details: r.details || '',
    received: Number(r.received) || 0,
    change: Number(r.change) || 0
  };
}

function saleToRow(s) {
  return {
    date: s.date || '',
    total: Number(s.total) || 0,
    items_count: Number(s.itemsCount) || 0,
    payment_method: s.paymentMethod || '',
    details: s.details || '',
    received: Number(s.received) || 0,
    change: Number(s.change) || 0
  };
}

function loadProducts(dbName) {
  var dbPath = getDbPath(dbName);
  ensureDataDir();
  if (!fs.existsSync(dbPath)) {
    createEmptyWorkbook(dbPath);
    return [];
  }
  var workbook = XLSX.readFile(dbPath);
  var sheet = workbook.Sheets[workbook.SheetNames[0]];
  var rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  return rows.map(mapProductRow);
}

function saveProducts(products, dbName) {
  var dbPath = getDbPath(dbName);
  ensureDataDir();
  
  var workbook;
  if (fs.existsSync(dbPath)) {
    workbook = XLSX.readFile(dbPath);
  } else {
    workbook = XLSX.utils.book_new();
  }
  
  var data = products.map(productToRow);
  
  var ws = XLSX.utils.json_to_sheet(data, { header: HEADERS });
  
  if (workbook.SheetNames.indexOf('Products') !== -1) {
    workbook.Sheets['Products'] = ws;
  } else {
    XLSX.utils.book_append_sheet(workbook, ws, 'Products');
  }
  
  writeWorkbookAtomic(workbook, dbPath);
  return true;
}

function loadSales(dbName) {
  var dbPath = getDbPath(dbName);
  ensureDataDir();
  if (!fs.existsSync(dbPath)) {
    createEmptyWorkbook(dbPath);
    return [];
  }
  var workbook = XLSX.readFile(dbPath);
  if (workbook.SheetNames.indexOf('Sales') === -1) {
    return [];
  }
  var sheet = workbook.Sheets['Sales'];
  var rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  return rows.map(mapSaleRow);
}

function saveSales(sales, dbName) {
  var dbPath = getDbPath(dbName);
  ensureDataDir();
  
  var workbook;
  if (fs.existsSync(dbPath)) {
    workbook = XLSX.readFile(dbPath);
  } else {
    workbook = XLSX.utils.book_new();
  }
  
  var data = sales.map(saleToRow);
  
  var ws = XLSX.utils.json_to_sheet(data, { header: SALES_HEADERS });
  
  if (workbook.SheetNames.indexOf('Sales') !== -1) {
    workbook.Sheets['Sales'] = ws;
  } else {
    XLSX.utils.book_append_sheet(workbook, ws, 'Sales');
  }
  
  writeWorkbookAtomic(workbook, dbPath);
  return true;
}

// ---- IMPORT ----

// Read the header row of a sheet as trimmed strings.
function sheetHeaders(sheet) {
  var rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  if (!rows.length) return [];
  return rows[0].map(function(h) { return String(h).trim(); });
}

function requireHeaders(sheet, expected, sheetName) {
  var actual = sheetHeaders(sheet);
  var missing = expected.filter(function(h) { return actual.indexOf(h) === -1; });
  if (missing.length) {
    throw new Error('Invalid ' + sheetName + ' sheet: missing column(s): ' + missing.join(', '));
  }
}

// Validate an imported workbook and map its rows. The products sheet is
// the one named 'Products' (or the first sheet, matching loadProducts);
// a 'Sales' sheet is optional. Throws on any schema problem, so callers
// can abort before the current project is touched.
function parseImportWorkbook(workbook) {
  if (!workbook.SheetNames.length) {
    throw new Error('Invalid workbook: it has no sheets');
  }
  var productsSheetName = workbook.SheetNames.indexOf('Products') !== -1 ? 'Products' : workbook.SheetNames[0];
  var productsSheet = workbook.Sheets[productsSheetName];
  requireHeaders(productsSheet, HEADERS, 'Products');
  var products = XLSX.utils.sheet_to_json(productsSheet, { defval: '' }).map(mapProductRow);

  var sales = [];
  if (workbook.SheetNames.indexOf('Sales') !== -1) {
    var salesSheet = workbook.Sheets['Sales'];
    requireHeaders(salesSheet, SALES_HEADERS, 'Sales');
    sales = XLSX.utils.sheet_to_json(salesSheet, { defval: '' }).map(mapSaleRow);
  }
  return { products: products, sales: sales };
}

// Import a workbook into a project: read and validate the source first,
// then replace the project's products and sales in a single atomic
// write. Validation failures throw before anything is written, so the
// current project is preserved. Returns the imported row counts.
function importProject(sourcePath, dbName) {
  var workbook = XLSX.readFile(sourcePath);
  var parsed = parseImportWorkbook(workbook);

  var wb = XLSX.utils.book_new();
  var wsProducts = XLSX.utils.json_to_sheet(parsed.products.map(productToRow), { header: HEADERS });
  XLSX.utils.book_append_sheet(wb, wsProducts, 'Products');
  var wsSales = XLSX.utils.json_to_sheet(parsed.sales.map(saleToRow), { header: SALES_HEADERS });
  XLSX.utils.book_append_sheet(wb, wsSales, 'Sales');

  ensureDataDir();
  writeWorkbookAtomic(wb, getDbPath(dbName));
  return { products: parsed.products.length, sales: parsed.sales.length };
}

module.exports = { loadProducts, saveProducts, loadSales, saveSales, createProject, writeWorkbookAtomic, importProject, HEADERS, SALES_HEADERS, getDbPath };

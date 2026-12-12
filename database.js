const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
const { roundMoney } = require('./shared/money');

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
  var ws = XLSX.utils.json_to_sheet([], { header: [...HEADERS] });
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

function loadProducts(dbName) {
  var dbPath = getDbPath(dbName);
  ensureDataDir();
  if (!fs.existsSync(dbPath)) {
    createEmptyWorkbook(dbPath);
    return [];
  }
  var workbook = XLSX.readFile(dbPath);
  var sheet = workbook.Sheets[workbook.SheetNames.includes('Products') ? 'Products' : workbook.SheetNames[0]];
  var rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  return rows.map(function(r, i) {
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
  });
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
  
  var data = products.map(function(p, i) {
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
  });
  
  var ws = XLSX.utils.json_to_sheet(data, { header: [...HEADERS] });
  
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
  return rows.map(function(r) {
    return {
      date: r.date || '',
      total: Number(r.total) || 0,
      itemsCount: Number(r.items_count) || 0,
      paymentMethod: r.payment_method || '',
      details: r.details || '',
      received: Number(r.received) || 0,
      change: Number(r.change) || 0
    };
  });
}

function toSalesRows(sales) {
  return sales.map(function(s) {
    return {
      date: s.date || '',
      total: Number(s.total) || 0,
      items_count: Number(s.itemsCount) || 0,
      payment_method: s.paymentMethod || '',
      details: s.details || '',
      received: Number(s.received) || 0,
      change: Number(s.change) || 0
    };
  });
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
  
  var ws = XLSX.utils.json_to_sheet(toSalesRows(sales), { header: [...SALES_HEADERS] });

  if (workbook.SheetNames.indexOf('Sales') !== -1) {
    workbook.Sheets['Sales'] = ws;
  } else {
    XLSX.utils.book_append_sheet(workbook, ws, 'Sales');
  }
  
  writeWorkbookAtomic(workbook, dbPath);
  return true;
}

// Cashiers can deduct stock at the stored price, but cannot edit inventory.
function completeSale(items, received, dbName) {
  if (!Array.isArray(items) || items.length === 0 || !Number.isFinite(received) || received < 0) {
    throw new Error('Invalid sale');
  }
  const products = loadProducts(dbName);
  const quantities = new Map();
  for (const item of items) {
    if (!item || typeof item.productId !== 'string' || !Number.isSafeInteger(item.quantity) || item.quantity <= 0) {
      throw new Error('Invalid sale item');
    }
    quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
  }
  let total = 0;
  let itemsCount = 0;
  const details = [];
  for (const [id, quantity] of quantities) {
    const product = products.find(p => p.id === id);
    if (!product || !Number.isSafeInteger(quantity) || product.stock < quantity ||
        !Number.isFinite(product.salePrice) || product.salePrice < 0) {
      throw new Error('Insufficient stock or invalid product');
    }
    const unitPrice = roundMoney(product.salePrice);
    total += unitPrice * quantity;
    itemsCount += quantity;
    product.stock -= quantity;
    details.push(quantity + 'x ' + product.name + ' ($' + unitPrice.toFixed(2) + ' c/u)');
  }
  total = roundMoney(total);
  const unspecifiedCash = received === 0;
  received = roundMoney(received);
  if (!Number.isFinite(total) || !Number.isFinite(received) || (!unspecifiedCash && received < total)) throw new Error('Insufficient cash');
  const sales = loadSales(dbName);
  const date = new Date();
  const pad = value => String(value).padStart(2, '0');
  sales.push({
    date: date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
      ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds()),
    total, itemsCount, paymentMethod: 'Cash', details: details.join(', '),
    received: unspecifiedCash ? total : received, change: unspecifiedCash ? 0 : roundMoney(received - total)
  });
  // Write both sheets together so failures do not leave a partial stock update.
  const dbPath = getDbPath(dbName);
  const workbook = XLSX.readFile(dbPath);
  const productSheetName = workbook.SheetNames.includes('Products') ? 'Products' : workbook.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[productSheetName], { defval: '' });
  rows.forEach((row, index) => { row.stock = products[index].stock; });
  const productSheet = XLSX.utils.json_to_sheet(rows, { header: [...HEADERS] });
  if (workbook.SheetNames.includes('Products')) workbook.Sheets.Products = productSheet;
  else XLSX.utils.book_append_sheet(workbook, productSheet, 'Products');
  const salesSheet = XLSX.utils.json_to_sheet(toSalesRows(sales), { header: [...SALES_HEADERS] });
  if (workbook.SheetNames.includes('Sales')) workbook.Sheets.Sales = salesSheet;
  else XLSX.utils.book_append_sheet(workbook, salesSheet, 'Sales');
  writeWorkbookAtomic(workbook, dbPath);
  return true;
}

// Export the active project to an arbitrary destination: save the current
// products and sales first so the exported copy matches what the user sees,
// then copy the workbook file. Exporting onto the project's own file is a
// no-op copy (it is already saved). Returns the destination path and throws
// on failure so the caller can report it instead of showing a false success.
function exportProject(products, sales, dbName, destPath) {
  saveProducts(products, dbName);
  saveSales(sales, dbName);
  var dbPath = getDbPath(dbName);
  if (path.resolve(destPath) !== path.resolve(dbPath)) {
    fs.copyFileSync(dbPath, destPath);
  }
  return destPath;
}

module.exports = { loadProducts, saveProducts, loadSales, saveSales, completeSale, createProject, writeWorkbookAtomic, exportProject, HEADERS, SALES_HEADERS, getDbPath };

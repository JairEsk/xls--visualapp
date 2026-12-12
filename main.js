const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { loadProducts, saveProducts, loadSales, completeSale, createProject, exportProject, HEADERS } = require('./database');
const { createAdminAccess } = require('./admin-access');

let mainWindow;
let adminAccess;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#24312f',
      symbolColor: '#fffdf8',
      height: 58
    },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.setMenuBarVisibility(false);
  const contents = mainWindow.webContents;
  contents.on('did-start-navigation', (_event, _url, _inPlace, isMainFrame) => {
    if (isMainFrame) adminAccess.lock(contents.id);
  });
  contents.on('destroyed', () => adminAccess.lock(contents.id));

  mainWindow.loadFile('renderer/index.html');
}

app.whenReady().then(() => {
  const accessFile = path.join(app.getPath('userData'), 'admin-access.json');
  try {
    adminAccess = createAdminAccess(accessFile);
  } catch (error) {
    dialog.showErrorBox('Invalid admin security settings',
      'The admin password settings could not be read. Close the app and delete this file to reset admin access, then restart:\n' + accessFile);
    app.quit();
    return;
  }
  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (adminAccess && BrowserWindow.getAllWindows().length === 0) createWindow();
});

ipcMain.handle('admin:status', (event) => adminAccess.status(event.sender.id));
ipcMain.handle('admin:unlock', (event, password) => adminAccess.unlock(event.sender.id, password));
ipcMain.handle('admin:lock', (event) => adminAccess.lock(event.sender.id));
ipcMain.handle('admin:setPassword', (event, current, next) => {
  adminAccess.requireAdmin(event.sender.id);
  return adminAccess.setPassword(event.sender.id, current, next);
});

ipcMain.handle('db:getProducts', async (event, dbName) => {
  const products = loadProducts(dbName);
  if (adminAccess.status(event.sender.id).unlocked) return products;
  return products.map(({ purchasePrice, boxPurchasePrice, ...product }) => product);
});

ipcMain.handle('db:getSales', async (event, dbName) => {
  adminAccess.requireAdmin(event.sender.id);
  return loadSales(dbName);
});

ipcMain.handle('db:completeSale', async (_event, items, received, dbName) => {
  return completeSale(items, received, dbName);
});

ipcMain.handle('db:saveProducts', async (event, products, dbName) => {
  adminAccess.requireAdmin(event.sender.id);
  return saveProducts(products, dbName);
});

ipcMain.handle('db:newProject', async (event, dbName) => {
  adminAccess.requireAdmin(event.sender.id);
  return createProject(dbName);
});

ipcMain.handle('db:getHeaders', async () => {
  return HEADERS;
});

ipcMain.handle('window:updateTitleBar', async (_event, { color, symbolColor }) => {
  if (mainWindow) {
    mainWindow.setTitleBarOverlay({ color, symbolColor });
    return true;
  }
  return false;
});

ipcMain.handle('db:listDatabases', async (event) => {
  adminAccess.requireAdmin(event.sender.id);
  const fs = require('fs');
  const path = require('path');
  const dataDir = path.join(__dirname, 'data');
  if (!fs.existsSync(dataDir)) return [];
  return fs.readdirSync(dataDir)
    .filter(f => f.endsWith('.xlsx'))
    .map(f => f.replace('.xlsx', ''));
});

ipcMain.handle('dialog:openExcel', async (event) => {
  adminAccess.requireAdmin(event.sender.id);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Excel File',
    filters: [{ name: 'Excel', extensions: ['xlsx', 'xls', 'csv'] }],
    properties: ['openFile']
  });
  if (result.canceled) return null;
  return result.filePaths[0];
});

ipcMain.handle('db:exportExcel', async (event, products, sales, dbName) => {
  adminAccess.requireAdmin(event.sender.id);
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Excel',
    defaultPath: (dbName || 'products') + '.xlsx',
    filters: [{ name: 'Excel', extensions: ['xlsx'] }]
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  exportProject(products, sales, dbName, result.filePath);
  return { ok: true, canceled: false, path: result.filePath };
});

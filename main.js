const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { loadProducts, saveProducts, loadSales, saveSales, createProject, exportProject, HEADERS } = require('./database');

let mainWindow;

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

  mainWindow.loadFile('renderer/index.html');
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

ipcMain.handle('db:getProducts', async (_event, dbName) => {
  return loadProducts(dbName);
});

ipcMain.handle('db:getSales', async (_event, dbName) => {
  return loadSales(dbName);
});

ipcMain.handle('db:saveSales', async (_event, sales, dbName) => {
  return saveSales(sales, dbName);
});

ipcMain.handle('db:saveProducts', async (_event, products, dbName) => {
  return saveProducts(products, dbName);
});

ipcMain.handle('db:newProject', async (_event, dbName) => {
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

ipcMain.handle('db:listDatabases', async () => {
  const fs = require('fs');
  const path = require('path');
  const dataDir = path.join(__dirname, 'data');
  if (!fs.existsSync(dataDir)) return [];
  return fs.readdirSync(dataDir)
    .filter(f => f.endsWith('.xlsx'))
    .map(f => f.replace('.xlsx', ''));
});

ipcMain.handle('dialog:openExcel', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Excel File',
    filters: [{ name: 'Excel', extensions: ['xlsx', 'xls', 'csv'] }],
    properties: ['openFile']
  });
  if (result.canceled) return null;
  return result.filePaths[0];
});

ipcMain.handle('db:exportExcel', async (_event, products, sales, dbName) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Excel',
    defaultPath: (dbName || 'products') + '.xlsx',
    filters: [{ name: 'Excel', extensions: ['xlsx'] }]
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  exportProject(products, sales, dbName, result.filePath);
  return { ok: true, canceled: false, path: result.filePath };
});

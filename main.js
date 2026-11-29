const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } = require('electron');
const path = require('path');
const { loadProducts, saveProducts, loadSales, saveSales, HEADERS } = require('./database');
const { createGoogleAuthService, GoogleAuthError } = require('./google-auth');

let mainWindow;
let googleAuth;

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

app.whenReady().then(() => {
  // safeStorage is only usable after "ready".
  googleAuth = createGoogleAuthService({
    userDataPath: app.getPath('userData'),
    appPath: app.getAppPath(),
    safeStorage,
    openExternal: (url) => shell.openExternal(url)
  });
  createWindow();
});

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
  saveProducts([], dbName);
  return true;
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

// ---- Google account (sign-in skeleton; Sheets sync comes later) ----
// Tokens never leave the main process: the renderer only receives status objects.

function authError(err) {
  if (!(err instanceof GoogleAuthError)) console.error(err);
  return { ok: false, code: err instanceof GoogleAuthError ? err.code : 'unknown', status: googleAuth.getStatus() };
}

ipcMain.handle('google:getStatus', async () => googleAuth.getStatus());

ipcMain.handle('google:signIn', async () => {
  try {
    return { ok: true, status: await googleAuth.signIn() };
  } catch (err) {
    return authError(err);
  } finally {
    // Bring the app back to the front after the browser step.
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.focus();
  }
});

ipcMain.handle('google:cancelSignIn', async () => ({ ok: true, status: googleAuth.cancelSignIn() }));

ipcMain.handle('google:signOut', async () => {
  try {
    return { ok: true, status: await googleAuth.signOut() };
  } catch (err) {
    return authError(err);
  }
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

ipcMain.handle('dialog:saveExcel', async () => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save As',
    filters: [{ name: 'Excel', extensions: ['xlsx'] }]
  });
  if (result.canceled) return null;
  return result.filePath;
});

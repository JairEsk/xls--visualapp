const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getAdminStatus: () => ipcRenderer.invoke('admin:status'),
  unlockAdmin: (password) => ipcRenderer.invoke('admin:unlock', password),
  lockAdmin: () => ipcRenderer.invoke('admin:lock'),
  setAdminPassword: (current, next) => ipcRenderer.invoke('admin:setPassword', current, next),
  completeSale: (items, received, dbName) => ipcRenderer.invoke('db:completeSale', items, received, dbName),
  getProducts: (dbName) => ipcRenderer.invoke('db:getProducts', dbName),
  saveProducts: (products, dbName) => ipcRenderer.invoke('db:saveProducts', products, dbName),
  getSales: (dbName) => ipcRenderer.invoke('db:getSales', dbName),
  newProject: (dbName) => ipcRenderer.invoke('db:newProject', dbName),
  getHeaders: () => ipcRenderer.invoke('db:getHeaders'),
  listDatabases: () => ipcRenderer.invoke('db:listDatabases'),
  openExcel: () => ipcRenderer.invoke('dialog:openExcel'),
  exportExcel: (products, sales, dbName) => ipcRenderer.invoke('db:exportExcel', products, sales, dbName),
  updateTitleBar: (color, symbolColor) => ipcRenderer.invoke('window:updateTitleBar', { color, symbolColor })
});

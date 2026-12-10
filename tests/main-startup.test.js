const fs = require('fs');
const os = require('os');
const path = require('path');

let directory;
let electron;
beforeEach(() => {
  jest.resetModules();
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pape-startup-'));
  electron = {
    app: { whenReady: () => Promise.resolve(), getPath: () => directory, on: jest.fn(), quit: jest.fn() },
    BrowserWindow: jest.fn(() => ({
      setMenuBarVisibility: jest.fn(), webContents: { id: 1, on: jest.fn() }, loadFile: jest.fn()
    })),
    ipcMain: { handle: jest.fn() },
    dialog: { showErrorBox: jest.fn() }
  };
  jest.doMock('electron', () => electron);
});
afterEach(() => {
  jest.dontMock('electron');
  fs.rmSync(directory, { recursive: true, force: true });
});

test.each(['{bad json', '{}'])('corrupt credentials show recovery path and quit without opening a window: %s', async content => {
  const file = path.join(directory, 'admin-access.json');
  fs.writeFileSync(file, content);
  require('../main');
  await Promise.resolve();
  expect(electron.dialog.showErrorBox).toHaveBeenCalledWith('Invalid admin security settings', expect.stringContaining(file));
  expect(electron.app.quit).toHaveBeenCalledTimes(1);
  expect(electron.dialog.showErrorBox.mock.invocationCallOrder[0]).toBeLessThan(electron.app.quit.mock.invocationCallOrder[0]);
  expect(electron.BrowserWindow).not.toHaveBeenCalled();
});

test('missing optional credentials still opens the app normally', async () => {
  require('../main');
  await Promise.resolve();
  expect(electron.BrowserWindow).toHaveBeenCalledTimes(1);
  expect(electron.dialog.showErrorBox).not.toHaveBeenCalled();
  expect(electron.app.quit).not.toHaveBeenCalled();
});

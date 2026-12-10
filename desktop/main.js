const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');

process.chdir(path.join(__dirname, '..'));
try { require('../server.js'); } catch (e) { console.error('server:', e && e.message); }

const PORT = process.env.PORT || 3000;

function createWindow() {
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    width: 1280, height: 720, backgroundColor: '#1b0b33', title: 'SCAMBOX',
    autoHideMenuBar: true,
  });
  const load = (n) => win.loadURL(`http://localhost:${PORT}/host`).catch(() => {
    if (n < 20) setTimeout(() => load(n + 1), 300);
  });
  load(0);
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type === 'keyDown' && i.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());

'use strict';

const {
  app, BrowserWindow, Tray, Menu, shell, nativeImage, ipcMain, session, Notification, dialog
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const { Store } = require('./store');

const APP_NAME = 'Google Chat';
const APP_ID = 'com.google.chat.linux';
const START_URL = 'https://chat.google.com/?hl=en';
// The exact link Google's own Chat page uses for "Sign in".
const LOGIN_URL =
  'https://accounts.google.com/ServiceLogin' +
  '?continue=https%3A%2F%2Fchat.google.com%2F%3Freferrer%3D2' +
  '&ec=wgc-chat-[module]-signin&hl=en';
const ERROR_PAGE = path.join(__dirname, 'error.html');
const ICON_PATH = path.join(__dirname, 'assets', 'icon.png');
const TRAY_ICON_PATH = path.join(__dirname, 'assets', 'tray.png');
const TRAY_UNREAD_ICON_PATH = path.join(__dirname, 'assets', 'tray-unread.png');

// Firefox user agent: Google account pages reject Chrome/Chromium UA as
// "browser or app may not be secure". Presenting Firefox avoids that.
const FIREFOX_UA = 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:156.0) Gecko/20100101 Firefox/156.0';

app.setName(APP_NAME);
app.setAppUserModelId(APP_ID);
app.setAboutPanelOptions({ applicationName: APP_NAME });

// Force English everywhere.
app.commandLine.appendSwitch('lang', 'en-US');
app.commandLine.appendSwitch('accept-lang', 'en-US,en');

// Identify as Google Chat in system monitor / window manager (WM_CLASS).
app.commandLine.appendSwitch('class', 'google-chat');
app.commandLine.appendSwitch('name', 'google-chat');

// Reduce RAM: disable GPU (software-rendered anyway), shared memory, and
// site-per-process isolation (fewer renderer processes). Cap V8 heap.
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-dev-shm-usage');
app.commandLine.appendSwitch('disable-features', 'IsolateOrigins,site-per-process,Translate,BackgroundNetworking');
app.commandLine.appendSwitch('max_old_space_size', '256');

// --- module-level state (accessible by all functions) ---
let prefs = null;
let tray = null;
let mainWindow = null;
let winSession = null;
let unread = 0;
let lastTitle = '';
let quitting = false;
let isClosing = false;
let errorShown = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  bootstrap();
}

function bootstrap() {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('activate', () => {
    if (!mainWindow) createWindow();
    else mainWindow.show();
  });
  app.on('window-all-closed', () => {
    if (!tray) app.quit();
  });

  app.whenReady().then(() => {
    prefs = new Store(path.join(app.getPath('userData'), 'preferences.json'));

    // Persistent session: cookies, localStorage, sign-in state survive restarts.
    winSession = session.fromPartition('persist:google-chat', { cache: true });

    // Present Firefox identity so Google account pages accept the embedded browser.
    winSession.setUserAgent(FIREFOX_UA, 'en-US,en');

    // Strip sec-ch-ua* headers to match the Firefox identity.
    winSession.webRequest.onBeforeSendHeaders(
      { urls: ['*://*.google.com/*', '*://google.com/*', '*://*.google.ae/*', '*://accounts.google.com/*', '*://workspace.google.com/*', '*://chat.google.com/*'] },
      (details, callback) => {
        const headers = {};
        for (const [name, value] of Object.entries(details.requestHeaders || {})) {
          if (!name.toLowerCase().startsWith('sec-ch-ua')) {
            headers[name] = value;
          }
        }
        callback({ requestHeaders: headers });
      }
    );

    // Force Accept-Language to English.
    winSession.webRequest.onBeforeSendHeaders(
      { urls: ['<all_urls>'] },
      (details, callback) => {
        const headers = { ...(details.requestHeaders || {}) };
        headers['Accept-Language'] = 'en-US,en';
        callback({ requestHeaders: headers });
      }
    );

    createTray();
    registerIpc();
    createWindow();
  });
}

// ------------------------------------------------------------------ window

function createWindow() {
  const saved = prefs.get('window') || {};

  mainWindow = new BrowserWindow({
    width: clampNumber(saved.width, 640, 10000, 1200),
    height: clampNumber(saved.height, 480, 10000, 860),
    x: Number.isInteger(saved.x) ? saved.x : undefined,
    y: Number.isInteger(saved.y) ? saved.y : undefined,
    maximized: saved.maximized === true,
    show: false,
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      session: winSession
    }
  });

  mainWindow.loadURL(START_URL);

  // Offline / load failure -> show error page with retry.
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    if (errorShown) return;
    errorShown = true;
    mainWindow.loadFile(ERROR_PAGE, {
      query: { code: String(errorCode), description: errorDescription, url: validatedURL || START_URL }
    }).catch(() => {});
  });

  // External links open in the default browser, not inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Track page title for unread badge: "^(\(\d+\))" e.g. "(3) Google Chat".
  mainWindow.webContents.on('page-title-updated', (event, title) => {
    event.preventDefault();
    updateUnread(title);
    mainWindow.setTitle(title || APP_NAME);
  });

  // Auto sign-in redirect: marketing page -> official sign-in URL.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (typeof url !== 'string') return;
    if (url.startsWith('https://workspace.google.com/') || url.startsWith('https://www.google.com/')) {
      event.preventDefault();
      mainWindow.loadURL(LOGIN_URL);
    }
  });

  // Persist zoom factor.
  const savedZoom = prefs.get('zoomFactor') || 1;
  mainWindow.webContents.setZoomFactor(Math.min(3, Math.max(0.5, savedZoom)));
  mainWindow.webContents.on('zoom-changed', () => {
    mainWindow.webContents.getZoomLevel((level) => {
      prefs.set('zoomFactor', level);
    });
  });

  // Persist window bounds.
  mainWindow.on('resize', saveWinState);
  mainWindow.on('move', saveWinState);
  mainWindow.on('maximize', saveWinState);
  mainWindow.on('unmaximize', saveWinState);

  // Close-to-tray behaviour.
  mainWindow.on('close', (event) => {
    if (!quitting && prefs.get('closeToTray') !== false && tray) {
      event.preventDefault();
      isClosing = true;
      mainWindow.hide();
      return;
    }
    isClosing = false;
    app.quit();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (!tray) app.quit();
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });
}

function saveWinState() {
  if (!mainWindow || !prefs) return;
  const bounds = mainWindow.getBounds();
  prefs.set('window', {
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    maximized: mainWindow.isMaximized()
  });
}

// ------------------------------------------------------------------ unread

function updateUnread(title) {
  lastTitle = title || '';
  const match = /^\((\d+)\)/.exec(lastTitle);
  const count = match ? parseInt(match[1], 10) : 0;
  if (count === unread) return;
  unread = count;
  updateTray();
}

// ------------------------------------------------------------------ tray

function createTray() {
  const image = loadTrayImage(TRAY_ICON_PATH, 24);
  if (image.isEmpty()) return false;

  try {
    tray = new Tray(image);
    tray.setToolTip(APP_NAME);
    tray.on('click', () => showWindow());
    tray.on('double-click', () => showWindow());
    updateTray();
    return true;
  } catch (error) {
    console.error('Could not create the tray icon', error);
    tray = null;
    return false;
  }
}

function updateTray(status) {
  if (!tray) return;

  const iconPath = unread > 0 ? TRAY_UNREAD_ICON_PATH : TRAY_ICON_PATH;
  const image = loadTrayImage(iconPath, 24);
  if (!image.isEmpty()) tray.setImage(image);

  const suffix = unread > 0 ? `${APP_NAME} — ${unread} unread` : APP_NAME;
  tray.setToolTip(status ? `${suffix} (${status})` : suffix);
  app.setBadgeCount(unread);
  updateTrayMenu();
}

function loadTrayImage(file, size) {
  const image = nativeImage.createFromPath(file);
  return image.isEmpty() ? image : image.resize({ width: size, height: size });
}

function updateTrayMenu() {
  if (!tray) return;

  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Google Chat', click: () => showWindow() },
    {
      label: 'Reload',
      enabled: Boolean(mainWindow && !mainWindow.isDestroyed()),
      click: () => {
        if (mainWindow) mainWindow.reload();
      }
    },
    { type: 'separator' },
    {
      label: 'Notifications',
      type: 'checkbox',
      checked: prefs.get('notifications') !== false,
      click: (item) => {
        prefs.set('notifications', item.checked);
        updateTrayMenu();
      }
    },
    {
      label: 'Spellcheck',
      type: 'checkbox',
      checked: prefs.get('spellcheck') !== false,
      click: (item) => {
        prefs.set('spellcheck', item.checked);
        updateTrayMenu();
      }
    },
    { type: 'separator' },
    {
      label: 'Launch at login',
      type: 'checkbox',
      checked: prefs.get('launchAtLogin') === true,
      click: (item) => {
        const ok = setAutostart(item.checked);
        prefs.set('launchAtLogin', ok && item.checked);
        updateTrayMenu();
      }
    },
    {
      label: 'Start hidden',
      type: 'checkbox',
      checked: prefs.get('startHidden') === true,
      click: (item) => {
        prefs.set('startHidden', item.checked);
        updateTrayMenu();
      }
    },
    { type: 'separator' },
    { label: 'Reset application data…', click: resetApplicationData },
    { type: 'separator' },
    { label: `About ${APP_NAME}`, click: showAbout },
    { label: 'Quit', click: quitApp }
  ]));
}

function showWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// ------------------------------------------------------------------ lifecycle

function quitApp() {
  quitting = true;
  app.quit();
}

function showAbout() {
  dialog.showMessageBox(mainWindow || undefined, {
    type: 'info',
    title: `About ${APP_NAME}`,
    message: `${APP_NAME} for Linux`,
    detail:
      `Version ${app.getVersion()}\n` +
      `Wrapper Electron ${process.versions.electron}\n\n` +
      'Self-contained desktop client for chat.google.com.\n' +
      'Bundles its own browser engine — no separate web browser required.\n' +
      'Presents a Firefox identity to Google account pages.\n' +
      'Defaults to English.\n\n' +
      'Unofficial client. Not affiliated with or endorsed by Google.',
    buttons: ['OK']
  });
}

function resetApplicationData() {
  dialog.showMessageBox(mainWindow || undefined, {
    type: 'warning',
    title: 'Reset application data',
    message: 'Sign out and reset Google Chat?',
    detail:
      'This deletes the persistent session (cookies, local storage, sign-in state) ' +
      'and restarts the app. You will need to sign in again.',
    buttons: ['Cancel', 'Reset'],
    defaultId: 0,
    cancelId: 0
  }).then(async ({ response }) => {
    if (response !== 1) return;

    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy();

    try {
      const userData = app.getPath('userData');
      const partitionsDir = path.join(userData, 'Partitions');
      if (fs.existsSync(partitionsDir)) {
        fs.rmSync(partitionsDir, { recursive: true, force: true });
      }
    } catch (error) {
      console.error('Could not delete session data', error);
    }

    app.relaunch();
    app.exit(0);
  }).catch((error) => console.error(error));
}

// ------------------------------------------------------------------ autostart

function autostartPath() {
  const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(configHome, 'autostart', 'google-chat.desktop');
}

function setAutostart(enabled) {
  const file = autostartPath();
  try {
    if (!enabled) {
      fs.rmSync(file, { force: true });
      return true;
    }
    const executable = process.env.APPIMAGE || process.execPath;
    const quoted = `"${executable.replace(/(["\\$`])/g, '\\$1')}"`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, [
      '[Desktop Entry]',
      'Type=Application',
      'Version=1.0',
      `Name=${APP_NAME}`,
      'Comment=Google Chat desktop client',
      `Exec=${quoted} --hidden`,
      'Icon=google-chat',
      'Terminal=false',
      'X-GNOME-Autostart-enabled=true',
      'Categories=Network;InstantMessaging;',
      ''
    ].join('\n'), { mode: 0o755 });
    return true;
  } catch (error) {
    console.error('Could not update autostart entry', error);
    dialog.showErrorBox('Autostart', `Could not update the autostart entry:\n${error.message}`);
    return false;
  }
}

// ------------------------------------------------------------------ ipc

function registerIpc() {
  ipcMain.handle('gchat:info', () => ({
    name: APP_NAME,
    version: app.getVersion(),
    electron: process.versions.electron,
    unread,
    title: lastTitle
  }));
}

// ------------------------------------------------------------------ helpers

function clampNumber(value, min, max, fallback) {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

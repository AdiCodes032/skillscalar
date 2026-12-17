import {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  screen,
  session,
  shell,
  systemPreferences,
} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig, mintEphemeralToken } from '../server/tokenService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// Load .env from app root or cwd if present; never fail when absent.
for (const envPath of [path.join(ROOT_DIR, '.env'), undefined]) {
  try {
    if (envPath) {
      process.loadEnvFile?.(envPath);
    } else {
      process.loadEnvFile?.();
    }
    break;
  } catch {
    // Ignore missing .env
  }
}

let mainWindow = null;
let guideWindow = null;
let overlayWindow = null;
let overlayReady = false;
let pendingOverlayBox = null;
let capturedDisplayId = null;
let closingGuideProgrammatically = false;
let latestGuideState = null;

function getRendererEntry() {
  const devUrl = process.env.VITE_DEV_SERVER_URL?.trim();
  if (devUrl) {
    return { type: 'url', value: devUrl };
  }
  if (process.argv.includes('--dev')) {
    return { type: 'url', value: 'http://localhost:5173' };
  }
  return { type: 'file', value: path.join(ROOT_DIR, 'dist', 'index.html') };
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 980,
    height: 780,
    minWidth: 520,
    minHeight: 600,
    title: 'Spiti',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const entry = getRendererEntry();
  if (entry.type === 'url') {
    void mainWindow.loadURL(entry.value);
  } else {
    void mainWindow.loadFile(entry.value);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    closeGuideWindow();
    closeOverlayWindow();
  });
}

function openGuideWindow(initialState) {
  if (initialState) {
    latestGuideState = initialState;
  }

  if (guideWindow && !guideWindow.isDestroyed()) {
    guideWindow.setAlwaysOnTop(true, 'screen-saver');
    guideWindow.show();
    guideWindow.moveTop();
    if (latestGuideState) {
      guideWindow.webContents.send('skillscalar:guide-state', latestGuideState);
    }
    return true;
  }

  const primaryDisplay = screen.getPrimaryDisplay();
  const { workArea } = primaryDisplay;
  const width = 360;
  const height = 440;
  const x = Math.max(workArea.x, workArea.x + workArea.width - width - 20);
  const y = workArea.y + 20;

  guideWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    frame: false,
    alwaysOnTop: true,
    resizable: true,
    minWidth: 320,
    minHeight: 380,
    skipTaskbar: false,
    title: 'Spiti Guide',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  guideWindow.setAlwaysOnTop(true, 'screen-saver');
  guideWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  guideWindow.once('ready-to-show', () => {
    if (guideWindow && !guideWindow.isDestroyed()) {
      guideWindow.setAlwaysOnTop(true, 'screen-saver');
      guideWindow.moveTop();
    }
  });

  const entry = getRendererEntry();
  if (entry.type === 'url') {
    const url = new URL(entry.value);
    url.searchParams.set('guide', '1');
    void guideWindow.loadURL(url.toString());
  } else {
    void guideWindow.loadFile(entry.value, { query: { guide: '1' } });
  }

  guideWindow.webContents.on('did-finish-load', () => {
    if (guideWindow && !guideWindow.isDestroyed() && latestGuideState) {
      guideWindow.webContents.send('skillscalar:guide-state', latestGuideState);
    }
  });

  guideWindow.on('closed', () => {
    guideWindow = null;
    if (!closingGuideProgrammatically && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('skillscalar:guide-closed');
    }
    closingGuideProgrammatically = false;
  });

  return true;
}

function closeGuideWindow() {
  if (guideWindow && !guideWindow.isDestroyed()) {
    closingGuideProgrammatically = true;
    guideWindow.close();
  }
  guideWindow = null;
  latestGuideState = null;
}

function getCapturedDisplay() {
  const displays = screen.getAllDisplays();
  if (capturedDisplayId) {
    const match = displays.find((d) => String(d.id) === String(capturedDisplayId));
    if (match) {
      return match;
    }
  }
  return screen.getPrimaryDisplay();
}

function openOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    return true;
  }

  const { x, y, width, height } = getCapturedDisplay().bounds;
  overlayReady = false;
  pendingOverlayBox = null;

  overlayWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: true,
    focusable: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    hasShadow: false,
    enableLargerThanScreen: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  overlayWindow.setIgnoreMouseEvents(true);
  overlayWindow.setAlwaysOnTop(true, 'screen-saver');

  const entry = getRendererEntry();
  if (entry.type === 'url') {
    const url = new URL(entry.value);
    url.searchParams.set('overlay', '1');
    void overlayWindow.loadURL(url.toString());
  } else {
    void overlayWindow.loadFile(entry.value, { query: { overlay: '1' } });
  }

  overlayWindow.once('ready-to-show', () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.showInactive();
      overlayWindow.setBounds(getCapturedDisplay().bounds);
      overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    }
  });

  overlayWindow.on('closed', () => {
    overlayWindow = null;
    overlayReady = false;
    pendingOverlayBox = null;
  });

  return true;
}

function closeOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.destroy();
  }
  overlayWindow = null;
  overlayReady = false;
  pendingOverlayBox = null;
}

function flashOverlay(box) {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    return;
  }
  if (!Array.isArray(box) || box.length !== 4) {
    return;
  }
  if (!overlayReady) {
    pendingOverlayBox = box;
    return;
  }
  overlayWindow.webContents.send('skillscalar:overlay-flash', box);
}

function setupMediaAndDisplayHandlers() {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'display-capture') {
      callback(true);
      return;
    }
    callback(false);
  });

  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      if (process.platform === 'darwin') {
        const screenStatus = systemPreferences.getMediaAccessStatus('screen');
        if (screenStatus === 'denied' || screenStatus === 'restricted') {
          callback({});
          return;
        }
      }

      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      if (!sources.length) {
        callback({});
        return;
      }

      const primaryId = String(screen.getPrimaryDisplay().id);
      const primarySource =
        sources.find((src) => src.display_id === primaryId) || sources[0];
      capturedDisplayId = primarySource.display_id || primaryId;

      callback({ video: primarySource });
    } catch (err) {
      console.error('[electron] Failed to acquire display media source:', err);
      callback({});
    }
  });
}

function getMemoryPaths() {
  const userDataDir = app.getPath('userData');
  return {
    currentPath: path.join(userDataDir, 'memory.md'),
    prevPath: path.join(userDataDir, 'memory.prev.md'),
  };
}

function stripMemoryHeader(raw) {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw.replace(/^# v1(?:\r?\n)?/, '');
}

async function readRawFileOrEmpty(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return '';
    }
    throw err;
  }
}

async function writeAtomicFile(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  await fs.writeFile(tmpPath, content, 'utf8');
  await fs.rename(tmpPath, filePath);
}

async function getMemoryText() {
  const { currentPath } = getMemoryPaths();
  return stripMemoryHeader(await readRawFileOrEmpty(currentPath));
}

async function getPrevMemoryText() {
  const { prevPath } = getMemoryPaths();
  return stripMemoryHeader(await readRawFileOrEmpty(prevPath));
}

async function setMemoryText(text) {
  const { currentPath, prevPath } = getMemoryPaths();
  const prevRaw = await readRawFileOrEmpty(currentPath);
  if (prevRaw) {
    await writeAtomicFile(prevPath, prevRaw);
  }
  const cleanBody = stripMemoryHeader(typeof text === 'string' ? text : '').replace(/\r\n/g, '\n');
  const nextRaw = cleanBody.trim() ? `# v1\n${cleanBody}` : '';
  await writeAtomicFile(currentPath, nextRaw);
}

let logWriteQueue = Promise.resolve();

function getLogsDir() {
  return path.join(app.getPath('userData'), 'logs');
}

function sanitizeSessionId(sessionId) {
  const safe = String(sessionId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return safe || 'unknown';
}

function getSessionLogPath(sessionId) {
  return path.join(getLogsDir(), `${sanitizeSessionId(sessionId)}.jsonl`);
}

function enqueueLogWrite(fn) {
  logWriteQueue = logWriteQueue.then(fn).catch((err) => {
    console.error('[electron] Log write error:', err);
  });
  return logWriteQueue;
}

function appendLogEvent(event) {
  if (!event || typeof event !== 'object' || !event.sessionId) {
    return;
  }
  enqueueLogWrite(async () => {
    const logsDir = getLogsDir();
    await fs.mkdir(logsDir, { recursive: true });
    const filePath = getSessionLogPath(event.sessionId);
    await fs.appendFile(filePath, `${JSON.stringify(event)}\n`, 'utf8');
  });
}

async function listLogSessions() {
  await logWriteQueue;
  const logsDir = getLogsDir();
  let entries;
  try {
    entries = await fs.readdir(logsDir, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  const summaries = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.jsonl')) {
      continue;
    }
    const filePath = path.join(logsDir, entry.name);
    const sessionId = entry.name.slice(0, -'.jsonl'.length);
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const lines = raw.split(/\r?\n/).filter(Boolean);
      let startedAt = '';
      let updatedAt = '';
      if (lines.length > 0) {
        try {
          startedAt = JSON.parse(lines[0])?.ts || '';
        } catch {
          // Ignore malformed line
        }
        try {
          updatedAt = JSON.parse(lines[lines.length - 1])?.ts || startedAt;
        } catch {
          updatedAt = startedAt;
        }
      }
      summaries.push({
        sessionId,
        startedAt,
        updatedAt,
        eventCount: lines.length,
      });
    } catch (err) {
      console.error('[electron] Failed to read log summary:', filePath, err);
    }
  }

  return summaries.sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')));
}

async function getLogSession(sessionId) {
  await logWriteQueue;
  if (!sessionId) {
    return [];
  }
  const filePath = getSessionLogPath(sessionId);
  const raw = await readRawFileOrEmpty(filePath);
  if (!raw) {
    return [];
  }
  const events = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    try {
      events.push(JSON.parse(line));
    } catch {
      // Ignore malformed JSONL line
    }
  }
  return events;
}

async function deleteLogSession(sessionId) {
  await logWriteQueue;
  if (!sessionId) {
    return;
  }
  const filePath = getSessionLogPath(sessionId);
  try {
    await fs.unlink(filePath);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      throw err;
    }
  }
}

async function deleteAllLogSessions() {
  await logWriteQueue;
  const logsDir = getLogsDir();
  let entries;
  try {
    entries = await fs.readdir(logsDir, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return;
    }
    throw err;
  }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.jsonl')) {
      continue;
    }
    try {
      await fs.unlink(path.join(logsDir, entry.name));
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        console.error('[electron] Failed to delete log file:', entry.name, err);
      }
    }
  }
}

function registerIpcHandlers() {
  ipcMain.handle('skillscalar:get-config', () => {
    return getConfig();
  });

  ipcMain.handle('skillscalar:mint-token', async () => {
    return mintEphemeralToken();
  });

  ipcMain.handle('skillscalar:check-permissions', async () => {
    const platform = process.platform;
    let micStatus = 'granted';
    let screenStatus = 'granted';

    if (platform === 'darwin') {
      micStatus = systemPreferences.getMediaAccessStatus('microphone');
      if (micStatus === 'not-determined') {
        const granted = await systemPreferences.askForMediaAccess('microphone');
        micStatus = granted ? 'granted' : 'denied';
      }
      screenStatus = systemPreferences.getMediaAccessStatus('screen');
    }

    return { platform, micStatus, screenStatus };
  });

  ipcMain.handle('skillscalar:open-guide', (_event, initialState) => {
    return openGuideWindow(initialState);
  });

  ipcMain.handle('skillscalar:close-guide', () => {
    closeGuideWindow();
    return true;
  });

  ipcMain.on('skillscalar:update-guide-state', (_event, state) => {
    latestGuideState = state;
    if (guideWindow && !guideWindow.isDestroyed()) {
      guideWindow.webContents.send('skillscalar:guide-state', state);
    }
  });

  ipcMain.on('skillscalar:guide-ready', (event) => {
    if (latestGuideState) {
      event.sender.send('skillscalar:guide-state', latestGuideState);
    }
  });

  ipcMain.on('skillscalar:guide-action', (_event, action) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('skillscalar:guide-action', action);
    }
  });

  ipcMain.handle('skillscalar:open-overlay', () => {
    return openOverlayWindow();
  });

  ipcMain.handle('skillscalar:close-overlay', () => {
    closeOverlayWindow();
    return true;
  });

  ipcMain.on('skillscalar:flash-overlay', (_event, box) => {
    flashOverlay(box);
  });

  ipcMain.handle('skillscalar:get-memory', async () => {
    return getMemoryText();
  });

  ipcMain.handle('skillscalar:set-memory', async (_event, text) => {
    await setMemoryText(text);
    return true;
  });

  ipcMain.handle('skillscalar:get-prev-memory', async () => {
    return getPrevMemoryText();
  });

  ipcMain.on('skillscalar:log-emit', (_event, logEvent) => {
    appendLogEvent(logEvent);
  });

  ipcMain.handle('skillscalar:log-list-sessions', async () => {
    try {
      return await listLogSessions();
    } catch (err) {
      console.error('[electron] Failed to list log sessions:', err);
      return [];
    }
  });

  ipcMain.handle('skillscalar:log-get-session', async (_event, sessionId) => {
    try {
      return await getLogSession(sessionId);
    } catch (err) {
      console.error('[electron] Failed to get log session:', err);
      return [];
    }
  });

  ipcMain.handle('skillscalar:log-delete-session', async (_event, sessionId) => {
    try {
      await deleteLogSession(sessionId);
    } catch (err) {
      console.error('[electron] Failed to delete log session:', err);
    }
    return true;
  });

  ipcMain.handle('skillscalar:log-delete-all', async () => {
    try {
      await deleteAllLogSessions();
    } catch (err) {
      console.error('[electron] Failed to delete all log sessions:', err);
    }
    return true;
  });

  ipcMain.on('skillscalar:overlay-ready', (event) => {
    if (overlayWindow && !overlayWindow.isDestroyed() && event.sender === overlayWindow.webContents) {
      overlayReady = true;
      if (pendingOverlayBox) {
        const box = pendingOverlayBox;
        pendingOverlayBox = null;
        overlayWindow.webContents.send('skillscalar:overlay-flash', box);
      }
    }
  });
}

async function migrateLegacyUserData() {
  const userDataDir = app.getPath('userData');
  const parentDir = path.dirname(userDataDir);
  const legacyDirs = ['SkillScalar', 'skillscalar']
    .map((name) => path.join(parentDir, name))
    .filter((dir) => path.resolve(dir) !== path.resolve(userDataDir));

  for (const legacyDir of legacyDirs) {
    try {
      await fs.access(legacyDir);
    } catch {
      continue;
    }

    await fs.mkdir(userDataDir, { recursive: true });

    for (const fileName of ['memory.md', 'memory.prev.md']) {
      const src = path.join(legacyDir, fileName);
      const dest = path.join(userDataDir, fileName);
      try {
        await fs.access(src);
        try {
          await fs.access(dest);
        } catch {
          await fs.copyFile(src, dest);
        }
      } catch {
        // Source file doesn't exist in this legacy dir.
      }
    }

    const srcLogs = path.join(legacyDir, 'logs');
    const destLogs = path.join(userDataDir, 'logs');
    try {
      await fs.access(srcLogs);
      try {
        await fs.access(destLogs);
      } catch {
        await fs.cp(srcLogs, destLogs, { recursive: true });
      }
    } catch {
      // Legacy logs dir doesn't exist.
    }
  }
}

app.whenReady().then(async () => {
  await migrateLegacyUserData();
  setupMediaAndDisplayHandlers();
  registerIpcHandlers();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

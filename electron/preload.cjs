const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('skillscalarDesktop', {
  isElectron: true,
  platform: process.platform,

  getConfig: () => ipcRenderer.invoke('skillscalar:get-config'),
  mintToken: () => ipcRenderer.invoke('skillscalar:mint-token'),
  checkPermissions: () => ipcRenderer.invoke('skillscalar:check-permissions'),

  openGuideWindow: (initialState) => ipcRenderer.invoke('skillscalar:open-guide', initialState),
  closeGuideWindow: () => ipcRenderer.invoke('skillscalar:close-guide'),
  updateGuideState: (state) => ipcRenderer.send('skillscalar:update-guide-state', state),
  notifyGuideReady: () => ipcRenderer.send('skillscalar:guide-ready'),
  sendGuideAction: (action) => ipcRenderer.send('skillscalar:guide-action', action),

  onGuideState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('skillscalar:guide-state', listener);
    return () => ipcRenderer.removeListener('skillscalar:guide-state', listener);
  },

  onGuideAction: (callback) => {
    const listener = (_event, action) => callback(action);
    ipcRenderer.on('skillscalar:guide-action', listener);
    return () => ipcRenderer.removeListener('skillscalar:guide-action', listener);
  },

  onGuideClosed: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('skillscalar:guide-closed', listener);
    return () => ipcRenderer.removeListener('skillscalar:guide-closed', listener);
  },

  openOverlayWindow: () => ipcRenderer.invoke('skillscalar:open-overlay'),
  closeOverlayWindow: () => ipcRenderer.invoke('skillscalar:close-overlay'),
  flashOverlay: (box) => ipcRenderer.send('skillscalar:flash-overlay', box),
  notifyOverlayReady: () => ipcRenderer.send('skillscalar:overlay-ready'),
  onOverlayFlash: (callback) => {
    const listener = (_event, box) => callback(box);
    ipcRenderer.on('skillscalar:overlay-flash', listener);
    return () => ipcRenderer.removeListener('skillscalar:overlay-flash', listener);
  },

  getMemory: () => ipcRenderer.invoke('skillscalar:get-memory'),
  setMemory: (text) => ipcRenderer.invoke('skillscalar:set-memory', text),
  getPrevMemory: () => ipcRenderer.invoke('skillscalar:get-prev-memory'),

  logEmit: (event) => ipcRenderer.send('skillscalar:log-emit', event),
  logListSessions: () => ipcRenderer.invoke('skillscalar:log-list-sessions'),
  logGetSession: (id) => ipcRenderer.invoke('skillscalar:log-get-session', id),
  logDeleteSession: (id) => ipcRenderer.invoke('skillscalar:log-delete-session', id),
  logDeleteAll: () => ipcRenderer.invoke('skillscalar:log-delete-all'),
});

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.send('data:save', data),
  onChanged: (fn) => ipcRenderer.on('data:changed', (_e, s) => fn(s)),
  exportData: () => ipcRenderer.send('data:export'),
  importData: () => ipcRenderer.send('data:import'),
  setPanel: (open) => ipcRenderer.send('panel:set', open),
  dragStart: () => ipcRenderer.send('drag:start'),
  dragEnd: () => ipcRenderer.invoke('drag:end'),
  flyHold: (on) => ipcRenderer.send('fly:hold', on),
  showMenu: () => ipcRenderer.send('menu:show'),
  onToggle: (fn) => ipcRenderer.on('panel:toggle', fn),
  openDash: (page) => ipcRenderer.send('dash:open', page),
  onFly: (fn) => ipcRenderer.on('fly:state', (_e, st) => fn(st)),
  comeHere: () => ipcRenderer.send('fly:come'),
  onGoto: (fn) => ipcRenderer.on('dash:goto', (_e, p) => fn(p)),
  claudeAsk: (req) => ipcRenderer.invoke('claude:ask', req),
  onClaudeDelta: (fn) => ipcRenderer.on('claude:delta', (_e, d) => fn(d)),
  claudeLogin: () => ipcRenderer.invoke('claude:login'),
});

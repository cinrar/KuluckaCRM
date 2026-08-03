const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("crmDesktop", {
  pickFiles: (payload) => ipcRenderer.invoke("desktop:pick-files", payload),
  readFile: (filePath) => ipcRenderer.invoke("desktop:read-file", filePath),
  openExternal: (url) => ipcRenderer.invoke("desktop:open-external", url),
  saveHtmlPdf: (payload) => ipcRenderer.invoke("desktop:save-html-pdf", payload),
  notify: (payload) => ipcRenderer.invoke("desktop:notify", payload),
});

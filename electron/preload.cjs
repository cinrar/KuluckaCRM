const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("crmDesktop", {
  pickFiles: (payload) => ipcRenderer.invoke("desktop:pick-files", payload),
  readFile: (filePath) => ipcRenderer.invoke("desktop:read-file", filePath),
  openExternal: (url) => ipcRenderer.invoke("desktop:open-external", url),
  saveHtmlPdf: (payload) => ipcRenderer.invoke("desktop:save-html-pdf", payload),
  notify: (payload) => ipcRenderer.invoke("desktop:notify", payload),
  fetchText: (url) => ipcRenderer.invoke("desktop:fetch-text", url),
  onShortcut: (callback) => {
    const listener = (_event, payload) => {
      callback(payload || {});
    };
    ipcRenderer.on("desktop:shortcut", listener);
    return () => {
      ipcRenderer.removeListener("desktop:shortcut", listener);
    };
  },
});

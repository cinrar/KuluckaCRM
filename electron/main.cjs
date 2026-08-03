const { app, BrowserWindow, dialog, ipcMain, shell, Notification } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 940,
    minWidth: 1200,
    minHeight: 760,
    backgroundColor: "#f4f7fb",
    icon: path.join(__dirname, "assets", "app-icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function registerDesktopHandlers() {
  ipcMain.handle("desktop:pick-files", async (_event, payload = {}) => {
    const multi = Boolean(payload.multi);
    const filters = Array.isArray(payload.filters) && payload.filters.length > 0
      ? payload.filters
      : [{ name: "Tüm Dosyalar", extensions: ["*"] }];
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: multi ? "Dosya seç" : "Dosya seç",
      properties: multi ? ["openFile", "multiSelections"] : ["openFile"],
      filters,
    });
    return { canceled, filePaths: canceled ? [] : filePaths };
  });

  ipcMain.handle("desktop:read-file", async (_event, filePath) => {
    const resolved = path.resolve(String(filePath || ""));
    if (!fs.existsSync(resolved)) {
      throw new Error("Dosya bulunamadı.");
    }
    const buffer = fs.readFileSync(resolved);
    const name = path.basename(resolved);
    const ext = path.extname(name).toLowerCase();
    const mimeMap = {
      ".pdf": "application/pdf",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".txt": "text/plain",
      ".doc": "application/msword",
      ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };
    return {
      name,
      size: buffer.length,
      mimeType: mimeMap[ext] || "application/octet-stream",
      base64: buffer.toString("base64"),
    };
  });

  ipcMain.handle("desktop:open-external", async (_event, url) => {
    await shell.openExternal(String(url || ""));
    return { opened: true };
  });

  ipcMain.handle("desktop:save-html-pdf", async (_event, payload = {}) => {
    const htmlContent = String(payload.html || "");
    const defaultFileName = String(payload.defaultFileName || `kulucka-rapor-${Date.now()}.pdf`);
    const dialogTitle = String(payload.title || "PDF kaydet");

    if (!htmlContent.trim()) {
      throw new Error("PDF içeriği boş.");
    }

    const htmlFilePath = path.join(app.getPath("temp"), `kulucka-report-${Date.now()}.html`);
    fs.writeFileSync(htmlFilePath, htmlContent, "utf8");

    const reportWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: false,
      },
    });

    try {
      await reportWindow.loadFile(htmlFilePath);
      await reportWindow.webContents.executeJavaScript(
        "new Promise((resolve) => { if (document.readyState === 'complete') resolve(true); else window.addEventListener('load', () => resolve(true), { once: true }); })",
      );

      const pdfBuffer = await reportWindow.webContents.printToPDF({
        printBackground: true,
        pageSize: "A4",
        marginsType: 1,
      });

      const { canceled, filePath } = await dialog.showSaveDialog({
        title: dialogTitle,
        defaultPath: path.join(app.getPath("documents"), defaultFileName),
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });

      if (canceled || !filePath) {
        return { saved: false, path: undefined };
      }

      fs.writeFileSync(filePath, pdfBuffer);
      return { saved: true, path: filePath };
    } finally {
      if (!reportWindow.isDestroyed()) {
        reportWindow.destroy();
      }
      if (fs.existsSync(htmlFilePath)) {
        fs.unlinkSync(htmlFilePath);
      }
    }
  });

  ipcMain.handle("desktop:notify", async (_event, payload = {}) => {
    const title = String(payload.title || "Kuluçka CRM").trim() || "Kuluçka CRM";
    const body = String(payload.body || "").trim();

    if (!Notification.isSupported()) {
      return { shown: false, error: "Bu sistemde masaüstü bildirimi desteklenmiyor." };
    }

    const notification = new Notification({
      title,
      body,
      silent: false,
    });

    notification.on("click", () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        return;
      }
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    });

    notification.show();
    return { shown: true };
  });
}

app.whenReady().then(() => {
  registerDesktopHandlers();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

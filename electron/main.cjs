const { app, BrowserWindow, dialog, ipcMain, shell, Notification, Menu } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

let mainWindow = null;

function sendShortcut(action) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  mainWindow.webContents.send("desktop:shortcut", { action });
}

function installApplicationMenu() {
  const isMac = process.platform === "darwin";

  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "Dosya",
      submenu: [
        {
          label: "Yeni Aday",
          accelerator: "CmdOrCtrl+N",
          click: () => sendShortcut("new-lead"),
        },
        {
          label: "Komut Paleti",
          accelerator: "CmdOrCtrl+K",
          click: () => sendShortcut("command-palette"),
        },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "Düzen",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        ...(isMac ? [{ role: "pasteAndMatchStyle" }, { role: "delete" }, { role: "selectAll" }] : [
          { role: "delete" },
          { type: "separator" },
          { role: "selectAll" },
        ]),
      ],
    },
    {
      label: "Git",
      submenu: [
        {
          label: "Günlük",
          accelerator: "CmdOrCtrl+1",
          click: () => sendShortcut("nav-group-0"),
        },
        {
          label: "Aday",
          accelerator: "CmdOrCtrl+2",
          click: () => sendShortcut("nav-group-1"),
        },
        {
          label: "Operasyon",
          accelerator: "CmdOrCtrl+3",
          click: () => sendShortcut("nav-group-2"),
        },
        {
          label: "Yönetim",
          accelerator: "CmdOrCtrl+4",
          click: () => sendShortcut("nav-group-3"),
        },
      ],
    },
    {
      label: "Görünüm",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Pencere",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        ...(isMac
          ? [{ type: "separator" }, { role: "front" }]
          : [{ role: "close" }]),
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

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

  // Mac'te Cmd+N varsayılan "yeni pencere" davranışını engelle, uygulamaya yönlendir
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") {
      return;
    }
    const mod = input.control || input.meta;
    if (!mod || input.alt || input.shift) {
      return;
    }
    const key = String(input.key || "").toLowerCase();
    if (key === "n") {
      event.preventDefault();
      sendShortcut("new-lead");
      return;
    }
    if (key === "k") {
      event.preventDefault();
      sendShortcut("command-palette");
    }
  });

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
  installApplicationMenu();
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

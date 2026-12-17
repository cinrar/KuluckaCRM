const { app, BrowserWindow, dialog, ipcMain, shell, Notification, Menu } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { autoUpdater } = require("electron-updater");
const { createReadAllowlist, isAllowedExternalUrl, isAppOwnedNavigation } = require("./desktopGuard.cjs");

let mainWindow = null;
let updateCheckFromMenu = false;
const approvedReads = createReadAllowlist();

function appNavigationRoots() {
  return [path.resolve(__dirname, ".."), app.getPath("temp")];
}

function allowAppNavigation(url) {
  return isAppOwnedNavigation(url, {
    devServerUrl: process.env.VITE_DEV_SERVER_URL,
    roots: appNavigationRoots(),
  });
}

async function openExternalUrl(url) {
  if (isAllowedExternalUrl(url)) {
    await shell.openExternal(String(url));
    return { opened: true };
  }

  let parsed;
  try {
    parsed = new URL(String(url || ""));
  } catch {
    throw new Error("Bu adres açılamaz.");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new Error("Bu adres açılamaz.");
  }

  const prompt = {
    type: "warning",
    buttons: ["Vazgeç", "Yine de aç"],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: "Dış bağlantı",
    message: "Bu adres bilinen bağlantı listesinde değil.",
    detail: parsed.href,
  };
  const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  const choice = parent ? await dialog.showMessageBox(parent, prompt) : await dialog.showMessageBox(prompt);
  if (choice.response !== 1) {
    return { opened: false };
  }
  await shell.openExternal(parsed.href);
  return { opened: true };
}

function attachWebContentsGuards(webContents) {
  webContents.setWindowOpenHandler(({ url }) => {
    void openExternalUrl(url).catch((error) => {
      console.error("openExternalUrl", error);
    });
    return { action: "deny" };
  });

  const blockExternalNavigation = (event, url) => {
    if (!allowAppNavigation(url)) {
      event.preventDefault();
    }
  };
  webContents.on("will-navigate", blockExternalNavigation);
  webContents.on("will-redirect", blockExternalNavigation);
}

function sendShortcut(action) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  mainWindow.webContents.send("desktop:shortcut", { action });
}

const GITHUB_REPO = "cinrar/KuluckaCRM";
const isMac = process.platform === "darwin";

async function openMacReleaseInstaller(version) {
  const tag = version ? `v${String(version).replace(/^v/i, "")}` : "";
  let url = tag
    ? `https://github.com/${GITHUB_REPO}/releases/tag/${tag}`
    : `https://github.com/${GITHUB_REPO}/releases/latest`;
  try {
    const api = tag
      ? `https://api.github.com/repos/${GITHUB_REPO}/releases/tags/${tag}`
      : `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
    const response = await fetch(api, { headers: { "User-Agent": "KuluckaCRM" } });
    if (response.ok) {
      const data = await response.json();
      const dmg = (data.assets || []).find((asset) => /\.dmg$/i.test(asset.name || ""));
      if (dmg && dmg.browser_download_url) {
        url = dmg.browser_download_url;
      }
    }
  } catch (error) {
    console.error("openMacReleaseInstaller", error);
  }
  await openExternalUrl(url);
}

function checkForAppUpdates(fromMenu = false) {
  if (process.env.VITE_DEV_SERVER_URL || !app.isPackaged) {
    if (fromMenu) {
      void dialog.showMessageBox({
        type: "info",
        title: "Güncelleme",
        message: "Geliştirme modunda güncelleme aranmaz.",
      });
    }
    return;
  }
  updateCheckFromMenu = fromMenu;
  void autoUpdater.checkForUpdates().catch((error) => {
    console.error("checkForUpdates", error);
    if (fromMenu) {
      void dialog.showMessageBox({
        type: "error",
        title: "Güncelleme",
        message: "Güncelleme kontrol edilemedi.",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  });
}

function setupAutoUpdates() {
  if (process.env.VITE_DEV_SERVER_URL || !app.isPackaged) {
    return;
  }

  // Unsigned Mac builds cannot install via Squirrel; offer the DMG instead.
  autoUpdater.autoDownload = !isMac;
  autoUpdater.autoInstallOnAppQuit = !isMac;

  autoUpdater.on("update-available", (info) => {
    const version = info && info.version ? String(info.version) : "";
    if (isMac) {
      void dialog
        .showMessageBox(mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined, {
          type: "info",
          title: "Güncelleme var",
          message: version ? `KuluckaCRM ${version} hazır.` : "Yeni sürüm hazır.",
          detail: "Mac’te otomatik kurulum için Apple imzası gerekir. DMG’yi indirip Applications’a sürükleyin; sonra Cmd+Q ile eski uygulamayı kapatın.",
          buttons: ["DMG indir", "Sonra"],
          defaultId: 0,
          cancelId: 1,
        })
        .then(({ response }) => {
          if (response === 0) {
            void openMacReleaseInstaller(version);
          }
        });
      return;
    }
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    void dialog.showMessageBox(mainWindow, {
      type: "info",
      title: "Güncelleme var",
      message: version ? `KuluckaCRM ${version} indiriliyor.` : "Güncelleme indiriliyor.",
      buttons: ["Tamam"],
    });
  });

  autoUpdater.on("update-not-available", () => {
    if (!updateCheckFromMenu) {
      return;
    }
    updateCheckFromMenu = false;
    void dialog.showMessageBox({
      type: "info",
      title: "Güncelleme",
      message: "Uygulama güncel.",
    });
  });

  autoUpdater.on("update-downloaded", (info) => {
    if (isMac) {
      return;
    }
    const version = info && info.version ? String(info.version) : "";
    void dialog
      .showMessageBox(mainWindow || undefined, {
        type: "info",
        title: "Güncelleme hazır",
        message: version ? `KuluckaCRM ${version} indirildi.` : "Güncelleme indirildi.",
        detail: "Uygulamayı şimdi yeniden başlatarak güncelleyebilirsiniz.",
        buttons: ["Şimdi güncelle", "Sonra"],
        defaultId: 0,
        cancelId: 1,
      })
      .then(({ response }) => {
        if (response === 0) {
          autoUpdater.quitAndInstall(false, true);
        }
      });
  });

  autoUpdater.on("error", (error) => {
    console.error("autoUpdater", error);
    if (isMac || updateCheckFromMenu) {
      void dialog.showMessageBox({
        type: "error",
        title: "Güncelleme",
        message: "Güncelleme sırasında bir hata oluştu.",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  });

  checkForAppUpdates(false);
}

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
      label: "Yardım",
      submenu: [
        {
          label: "Kullanım kılavuzu",
          accelerator: "F1",
          click: () => sendShortcut("open-help"),
        },
        { type: "separator" },
        {
          label: "Güncellemeleri denetle",
          click: () => checkForAppUpdates(true),
        },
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
      sandbox: true,
    },
  });

  attachWebContentsGuards(mainWindow.webContents);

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
    const approvedPaths = canceled ? [] : filePaths;
    for (const filePath of approvedPaths) {
      approvedReads.remember(filePath);
    }
    return { canceled, filePaths: approvedPaths };
  });

  ipcMain.handle("desktop:read-file", async (_event, filePath) => {
    const resolved = path.resolve(String(filePath || ""));
    if (!approvedReads.allows(resolved)) {
      throw new Error("Yalnızca az önce seçilen dosya okunabilir.");
    }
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

  ipcMain.handle("desktop:open-external", async (_event, url) => openExternalUrl(url));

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
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    attachWebContentsGuards(reportWindow.webContents);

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

  ipcMain.handle("desktop:fetch-text", async (_event, rawUrl) => {
    const parsed = new URL(String(rawUrl || ""));
    const allowedHosts = new Set(["www.tcmb.gov.tr", "open.er-api.com"]);
    if (parsed.protocol !== "https:" || !allowedHosts.has(parsed.hostname)) {
      throw new Error("Bu adresten kur alınamaz.");
    }
    const response = await fetch(parsed.toString());
    if (!response.ok) {
      throw new Error(`Kur servisi yanıt vermedi (${response.status}).`);
    }
    return { text: await response.text(), url: parsed.toString() };
  });
}

app.whenReady().then(() => {
  registerDesktopHandlers();
  installApplicationMenu();
  createWindow();
  setupAutoUpdates();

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

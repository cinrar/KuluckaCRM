const fs = require("node:fs");
const path = require("node:path");
const { fileURLToPath } = require("node:url");

const GITHUB_REPO_PATH = "/cinrar/kuluckacrm";
const SUPABASE_STORAGE_HOST = "gengciozlkswnqpjobjt.supabase.co";

const normalizePath = (filePath) => {
  const resolved = path.resolve(String(filePath || ""));
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
};

const isPathInside = (candidate, root) => {
  const base = normalizePath(root);
  const target = normalizePath(candidate);
  const relative = path.relative(base, target);
  if (relative === "") {
    return true;
  }
  if (path.isAbsolute(relative)) {
    return false;
  }
  const first = relative.split(path.sep)[0];
  return first !== ".." && first !== ".";
};

const isAllowedExternalUrl = (raw) => {
  let parsed;
  try {
    parsed = new URL(String(raw || ""));
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  if (parsed.protocol === "mailto:" || parsed.protocol === "tel:") {
    return true;
  }
  if (parsed.protocol !== "https:") {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  if (host === "wa.me" || host === "www.wa.me" || host === "api.whatsapp.com") {
    return true;
  }
  if (host === "github.com" || host === "www.github.com") {
    const pathName = parsed.pathname.toLowerCase();
    return pathName === GITHUB_REPO_PATH || pathName.startsWith(`${GITHUB_REPO_PATH}/`);
  }
  if (host === SUPABASE_STORAGE_HOST) {
    return parsed.pathname.startsWith("/storage/v1/");
  }
  return false;
};

const createReadAllowlist = () => {
  const approved = new Set();

  const remember = (filePath) => {
    const resolved = path.resolve(String(filePath || ""));
    approved.add(normalizePath(resolved));
    try {
      approved.add(normalizePath(fs.realpathSync(resolved)));
    } catch {
      // The dialog path is still recorded when realpath is unavailable.
    }
  };

  const allows = (filePath) => {
    const resolved = path.resolve(String(filePath || ""));
    if (approved.has(normalizePath(resolved))) {
      return true;
    }
    try {
      return approved.has(normalizePath(fs.realpathSync(resolved)));
    } catch {
      return false;
    }
  };

  return { remember, allows };
};

const isAppOwnedNavigation = (url, options = {}) => {
  const devServerUrl = options.devServerUrl || "";
  if (devServerUrl) {
    try {
      if (new URL(url).origin === new URL(devServerUrl).origin) {
        return true;
      }
    } catch {
      return false;
    }
  }

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "file:") {
    return false;
  }

  let filePath;
  try {
    filePath = fileURLToPath(parsed);
  } catch {
    return false;
  }
  return (options.roots || []).some((root) => isPathInside(filePath, root));
};

module.exports = {
  createReadAllowlist,
  isAllowedExternalUrl,
  isAppOwnedNavigation,
};

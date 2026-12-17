const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");
const { createReadAllowlist, isAllowedExternalUrl, isAppOwnedNavigation } = require("./desktopGuard.cjs");

test("external urls stay on known hosts", () => {
  assert.equal(isAllowedExternalUrl("https://wa.me/905551112233"), true);
  assert.equal(isAllowedExternalUrl("https://api.whatsapp.com/send?phone=905551112233"), true);
  assert.equal(isAllowedExternalUrl("https://github.com/cinrar/KuluckaCRM/releases/latest"), true);
  assert.equal(
    isAllowedExternalUrl(
      "https://gengciozlkswnqpjobjt.supabase.co/storage/v1/object/sign/crm-files/a?token=1",
    ),
    true,
  );
  assert.equal(isAllowedExternalUrl("mailto:ada@example.com"), true);
  assert.equal(isAllowedExternalUrl("tel:+905551112233"), true);
  assert.equal(isAllowedExternalUrl("https://github.com/cinrar/KuluckaCRM.evil/releases"), false);
  assert.equal(isAllowedExternalUrl("https://github.com/other/KuluckaCRM/releases"), false);
  assert.equal(isAllowedExternalUrl("https://evil.example/phish"), false);
  assert.equal(isAllowedExternalUrl("https://wa.me.evil.example/"), false);
  assert.equal(isAllowedExternalUrl("http://wa.me/90555"), false);
  assert.equal(isAllowedExternalUrl("https://attacker.supabase.co/storage/v1/object/public/x"), false);
  assert.equal(isAllowedExternalUrl("file:///C:/Windows/win.ini"), false);
  assert.equal(isAllowedExternalUrl("javascript:alert(1)"), false);
  assert.equal(isAllowedExternalUrl("data:text/html,hi"), false);
  assert.equal(isAllowedExternalUrl("not a url"), false);
});

test("readFile accepts only paths returned by the file dialog", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kulucka-read-"));
  const picked = path.join(dir, "picked.txt");
  const secret = path.join(dir, "secret.txt");
  fs.writeFileSync(picked, "ok");
  fs.writeFileSync(secret, "no");

  const allowlist = createReadAllowlist();
  allowlist.remember(picked);

  assert.equal(allowlist.allows(picked), true);
  assert.equal(allowlist.allows(secret), false);
  assert.equal(allowlist.allows(path.join(dir, "..", path.basename(dir), "secret.txt")), false);
});

test("navigation stays on the dev server or app files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kulucka-app-"));
  const page = path.join(root, "dist", "index.html");
  fs.mkdirSync(path.dirname(page), { recursive: true });
  fs.writeFileSync(page, "<html></html>");
  const outside = path.join(os.tmpdir(), "outside.html");

  const options = { devServerUrl: "http://localhost:5173", roots: [root] };
  assert.equal(isAppOwnedNavigation("http://localhost:5173/src/main.tsx", options), true);
  assert.equal(isAppOwnedNavigation("http://localhost:5173.evil.example/", options), false);
  assert.equal(isAppOwnedNavigation(pathToFileURL(page).href, options), true);
  assert.equal(isAppOwnedNavigation(pathToFileURL(outside).href, options), false);
  assert.equal(isAppOwnedNavigation("https://wa.me/90555", options), false);
});

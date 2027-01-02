// The demo database with wrong records (scripts/report-demo.js). Every page gets a large label,
// and nothing can be changed or paid from it. Any other database: these functions do nothing.
const fs = require("fs");
const path = require("path");
const { isDemo } = require("./contract/store");
const { sendError } = require("./utils/envelope");

const TEXT = "DEMO – WRONG RECORDS ON PURPOSE";
const BANNER = `<style>html{scroll-padding-top:120px}</style><div role="note" style="position:sticky;top:0;z-index:99999;padding:14px 16px;background:#a32d2d;color:#fff;font:800 22px/1.3 system-ui,sans-serif;text-align:center">${TEXT}<br><span style="font-size:15px;font-weight:600">This is not our real data. It only shows how PlugLytics finds mistakes.</span></div>`;
const PUBLIC = path.join(__dirname, "../public");

function demoPages(req, res, next) {
  if (!isDemo() || req.method !== "GET") return next();
  const name = req.path === "/" || req.path === "/public/" ? "index.html" : /^\/public\/([\w-]+\.html)$/.exec(req.path)?.[1];
  const file = name && path.join(PUBLIC, name === "student-pay.html" ? "pay.html" : name);
  if (!file || !fs.existsSync(file)) return next();
  // At / the page would look for its files in the wrong folder.
  if (req.path === "/") return res.redirect("/public/");
  res.set("Cache-Control", "no-store");
  return res.type("html").send(fs.readFileSync(file, "utf8").replace(/<title>/, "<title>DEMO – ").replace(/<body[^>]*>/, (body) => body + BANNER));
}

function demoIsReadOnly(req, res, next) {
  if (!isDemo() || req.method === "GET" || req.path.startsWith("/auth/")) return next();
  return sendError(res, 409, "DEMO_DATABASE", "This is a demo database with wrong records, so nothing can be changed, paid or approved here.");
}

const demoDocsStyle = () => (isDemo() ? `body::before{content:"${TEXT}";display:block;padding:14px;background:#a32d2d;color:#fff;font:800 22px system-ui;text-align:center}` : "");

module.exports = { demoPages, demoIsReadOnly, demoDocsStyle };

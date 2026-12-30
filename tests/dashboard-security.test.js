const fs = require("fs");
const path = require("path");
const request = require("supertest");
const app = require("../src/app");

const opener = async (url) => (await request(app).get(url)).headers["cross-origin-opener-policy"];
const policy = async (url) => Object.fromEntries((await request(app).get(url)).headers["content-security-policy"].split(";").map((rule) => { const [name, ...values] = rule.trim().split(" "); return [name, values]; }));
const pages = fs.readdirSync(path.join(__dirname, "../public")).filter((file) => file.endsWith(".html"));

describe("the link between our pages and a wallet's window", () => {
  test("only the dashboard may talk to a window that it opened, and the protection stays on", async () => {
    expect(await opener("/public/dashboard.html")).toBe("same-origin-allow-popups");
  });

  test("every other page keeps the strictest setting", async () => {
    const others = pages.filter((file) => file !== "dashboard.html").map((file) => `/public/${file}`);
    expect(others).toEqual(expect.arrayContaining(["/public/index.html", "/public/pay.html"]));
    for (const url of [...others, "/", "/public/", "/pay", "/docs/", "/api/v1/health", "/public/app.js", "/public/missing.html"]) expect([url, await opener(url)]).toEqual([url, "same-origin"]);
  });
});

test("the dashboard may contact only our site and the free test XLM service", async () => {
  const { "connect-src": contact, ...rest } = await policy("/public/dashboard.html");
  expect(contact).toEqual(["'self'", "https://friendbot.stellar.org"]);
  expect(rest).toEqual(await policy("/public/index.html")); // Everything else is the same as on other pages.
});

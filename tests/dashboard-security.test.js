const fs = require("fs");
const path = require("path");
const request = require("supertest");
const app = require("../src/app");

const opener = async (url) => (await request(app).get(url)).headers["cross-origin-opener-policy"];
const policy = async (url) => Object.fromEntries((await request(app).get(url)).headers["content-security-policy"].split(";").map((rule) => { const [name, ...values] = rule.trim().split(" "); return [name, values]; }));
const pages = fs.readdirSync(path.join(__dirname, "../public")).filter((file) => file.endsWith(".html"));

describe("the link between our pages and a wallet's window", () => {
  test("only the dashboard, the student guide and the phone page may talk to a window that they opened, and the protection stays on", async () => {
    for (const url of ["/public/dashboard.html", "/public/student-pay.html", "/public/phone-pay.html"]) expect(await opener(url)).toBe("same-origin-allow-popups");
  });

  test("every other page keeps the strictest setting", async () => {
    const others = pages.filter((file) => !["dashboard.html", "phone-pay.html"].includes(file)).map((file) => `/public/${file}`);
    expect(others).toEqual(expect.arrayContaining(["/public/index.html", "/public/pay.html"]));
    for (const url of [...others, "/", "/public/", "/pay", "/qr", "/docs/", "/api/v1/health", "/public/app.js", "/public/missing.html"]) expect([url, await opener(url)]).toEqual([url, "same-origin"]);
  });
});

test("the dashboard may contact only our site and the free test XLM service", async () => {
  const { "connect-src": contact, ...rest } = await policy("/public/dashboard.html");
  expect(contact).toEqual(["'self'", "https://friendbot.stellar.org"]);
  expect(rest).toEqual(await policy("/public/index.html")); // Everything else is the same as on other pages.
});

test("the phone page has exactly the rules of /pay", async () => {
  expect(await policy("/public/phone-pay.html")).toEqual(await policy("/public/pay.html"));
});

describe("the student guide", () => {
  test("is exactly the /pay page, and is never kept in the browser's cache", async () => {
    const [guide, pay] = await Promise.all(["/public/student-pay.html", "/public/pay.html"].map((url) => request(app).get(url)));
    expect(guide.status).toBe(200);
    expect(guide.headers["content-type"]).toMatch(/text\/html/);
    expect(guide.headers["cache-control"]).toBe("no-store");
    expect(guide.text).toBe(pay.text);
  });

  test("has the same rules as /pay, and may contact the free test XLM service", async () => {
    const rules = await policy("/public/student-pay.html");
    expect(rules).toEqual(await policy("/public/pay.html"));
    expect(rules["connect-src"]).toContain("https://friendbot.stellar.org");
  });
});

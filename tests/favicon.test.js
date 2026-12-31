const fs = require("fs");
const path = require("path");
const request = require("supertest");
const app = require("../src/app");

const publicDir = path.join(__dirname, "../public");
const pages = fs.readdirSync(publicDir).filter((file) => file.endsWith(".html"));
const icons = ["favicon.ico", "favicon-32.png", "icon-192.png", "apple-touch-icon.png"];

describe("the PlugLytics logo as the browser tab icon", () => {
  test.each(pages)("%s links every icon", (page) => {
    const html = fs.readFileSync(path.join(publicDir, page), "utf8");
    for (const icon of icons) expect(html).toContain(`href="./${icon}"`);
  });

  test.each(icons)("%s is served", async (icon) => {
    const response = await request(app).get(`/public/${icon}`);
    expect(response.status).toBe(200);
    expect(response.body.length).toBeGreaterThan(0);
  });
});

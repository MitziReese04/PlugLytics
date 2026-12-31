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

describe("the link preview on X and other sites", () => {
  test.each(["index.html", "pay.html", "dashboard.html"])("%s has a large image card with an absolute image address", (page) => {
    const html = fs.readFileSync(path.join(publicDir, page), "utf8");
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).toContain('<meta property="og:image" content="https://www.pluglytics.xyz/og-image.png">');
    expect(html).toContain('<meta name="twitter:image" content="https://www.pluglytics.xyz/og-image.png">');
    expect(html).toMatch(/<meta property="og:title" content="[^"]+">/);
  });

  test("the preview image is a 1200 by 630 PNG", () => {
    const image = fs.readFileSync(path.join(publicDir, "og-image.png"));
    expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([1200, 630]);
  });
});

describe("the address people share", () => {
  test("/ goes straight to the homepage in one redirect, so link previews have fewer hops to follow", async () => {
    const response = await request(app).get("/");
    expect(response.status).toBe(302);
    expect(response.headers.location).toBe("/public/");
    const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, "../vercel.json"), "utf8"));
    expect(vercel.redirects).toContainEqual(expect.objectContaining({ source: "/", destination: "/public/", permanent: false }));
  });

  test("on Vercel, link preview crawlers such as X's get the homepage at / with no redirect", () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, "../vercel.json"), "utf8"));
    const crawlers = new RegExp(vercel.rewrites[0].has[0].value.replace("(?i)", ""), "i");
    expect(vercel.rewrites[0]).toMatchObject({ source: "/", destination: "/index.html" });
    expect(vercel.redirects[0].missing[0].value).toBe(vercel.rewrites[0].has[0].value);
    for (const agent of ["Twitterbot/1.0", "facebookexternalhit/1.1", "LinkedInBot/1.0", "Slackbot-LinkExpanding 1.0", "Discordbot/2.0"]) expect(agent).toMatch(crawlers);
    expect("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36").not.toMatch(crawlers);
  });
});

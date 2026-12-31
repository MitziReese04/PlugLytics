const fs = require("fs");
const path = require("path");
const request = require("supertest");
const app = require("../src/app");

const PUBLIC = path.join(__dirname, "../public");
const testerFiles = () => fs.readdirSync(PUBLIC).filter((name) => name === "pay.html" || name.startsWith("tester"));

describe("tester page", () => {
  let html;
  beforeAll(async () => {
    const response = await request(app).get("/public/pay.html");
    expect(response.status).toBe(200);
    html = response.text;
  });

  test("warns testers to never share a recovery phrase or secret key", () => {
    expect(html).toContain("Never share your recovery phrase or secret key with anyone.");
  });

  test("says clearly that the money is not real", () => {
    expect(html).toContain("This is free test money, not real money.");
  });

  test("has numbered steps, starting with the wallet and both of its names", () => {
    expect(html).toMatch(/<ol class="tester-steps"/);
    expect(html.indexOf('id="stepInstall"')).toBeGreaterThan(-1);
    expect(html).toContain("In Firefox, it is still called Freighter.");
  });

  test("explains how to switch to Test Net before connecting", () => {
    const help = html.indexOf("Switch to Test Net before you connect");
    expect(help).toBeGreaterThan(-1);
    expect(help).toBeGreaterThan(html.indexOf("chromewebstore.google.com"));
    expect(help).toBeLessThan(html.indexOf('id="connectButton"'));
    for (const word of ["puzzle icon", "globe icon", "Main Net"]) expect(html).toContain(word);
  });

  test("warns testers not to buy real XLM in the wallet", () => {
    expect(html).toContain('Do not click "Add XLM" in your wallet.');
    expect(html).toContain('Use only the "Get free test XLM" button on this page.');
  });

  test("the results box does not call everyone a tester, and has a list of the newest payments", () => {
    const box = html.slice(html.indexOf('id="results"'), html.indexOf("</section>", html.indexOf('id="results"')));
    for (const text of ["Wallets paid", "Successful payments", "All test payments made with our contract pages.", 'id="resultList"']) expect(box).toContain(text);
    expect(box).not.toMatch(/testers|team/i);
  });

  test("the list of payments starts short, with a Show more button in our own style", () => {
    const button = /<button[^>]* id="resultMore"[^>]*>Show more<\/button>/.exec(html);
    expect(button[0]).toMatch(/class="tester-button light small"/);
    expect(button[0]).toMatch(/aria-controls="resultList" aria-expanded="false"/);
  });

  test("a phone gets a short welcome with one button, and no way to the dashboard", () => {
    const start = html.indexOf('id="phoneMessage" hidden');
    const message = html.slice(start, html.indexOf("</section>", start));
    const text = message.replace(/<[^>]+>/g, "");
    expect(text).toContain("Make a free wallet, pay with free test money, and answer a short form. It takes about 10 minutes, and it is not real money.");
    expect(message).toMatch(/id="privateLinkNote" hidden>.*On a phone you get a sample invoice instead\./);
    expect(message.match(/<button/g)).toHaveLength(1);
    expect(message).toContain(">Start the test payment</button>");
    expect(message).not.toMatch(/dashboard|<a /i);
    expect(html).toMatch(/tester-phone\.js.*\s+.*tester-start\.js/);
  });

  test("the short link keeps the invoice ID", async () => {
    const response = await request(app).get("/pay?invoice=PL-7K3M9QXA");
    expect(response.status).toBe(302);
    expect(response.headers.location).toBe("/public/pay.html?invoice=PL-7K3M9QXA");
    expect((await request(app).get("/pay")).headers.location).toBe("/public/pay.html");
    expect((await request(app).get("/pay?invoice=//evil.example&invoice=x")).headers.location).toBe("/public/pay.html");
  });

  test("outside scripts have an exact version and an integrity hash", () => {
    for (const tag of html.match(/<script[^>]*src="https:[^>]*>/g) || []) {
      expect(tag).toMatch(/@\d+\.\d+\.\d+\//);
      expect(tag).toMatch(/integrity="sha384-[^"]+" crossorigin="anonymous"/);
    }
  });

  test("no page file contains a secret key", () => {
    for (const name of testerFiles()) {
      expect(fs.readFileSync(path.join(PUBLIC, name), "utf8")).not.toMatch(/\bS[A-Z2-7]{55}\b/);
    }
  });
});

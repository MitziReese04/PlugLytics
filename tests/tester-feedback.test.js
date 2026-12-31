const fs = require("fs");
const path = require("path");

const read = (name) => fs.readFileSync(path.join(__dirname, "../public", name), "utf8");
const FORM = "https://forms.gle/kfyND5cQxQc4zpJ29";

describe("feedback and Albedo, everywhere", () => {
  const pages = ["pay.html", "phone-pay.html", "dashboard.html"];

  test("all pages use the same feedback form, and open it safely in a new tab", () => {
    for (const page of pages) {
      const links = read(page).match(/<a [^>]*forms\.gle[^>]*>/g);
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) expect(link).toMatch(new RegExp(`href="${FORM}" target="_blank" rel="noopener noreferrer"`));
    }
  });

  test.each([["pay.html", 'id="stepSuccess"', "</li>"], ["phone-pay.html", 'id="stepSuccess"', "</section>"], ["dashboard.html", 'id="contractPayFeedback"', "</a>"]])("%s: feedback is the only main button, right after the copy button", (page, from, to) => {
    const html = read(page);
    const box = html.slice(html.indexOf(from), html.indexOf(to, html.indexOf(from)) + to.length);
    expect(box).toContain("We need your answers to improve PlugLytics.");
    const buttons = box.match(/<(button|a) [^>]*(tester-button|outline-button|primary-link)[^>]*>/g);
    expect(buttons[0]).toMatch(/id="(copyWalletButton|contractPayCopyWallet)"/);
    expect(buttons[1]).toContain(FORM);
    expect(buttons.filter((button) => !/light|outline-button/.test(button))).toEqual([buttons[1]]);
  });

  test("Albedo: nothing to download, what opens it, and a link to look first", () => {
    for (const [page, from] of [["pay.html", 'id="albedoPhoneInstall"'], ["pay.html", 'id="albedoLaptopInstall"'], ["phone-pay.html", 'id="stepConnect"']]) {
      const html = read(page);
      const part = html.slice(html.indexOf(from), html.indexOf("albedo.link)</a>", html.indexOf(from)));
      expect(part).toMatch(/there is nothing to download/i);
      expect(part).toMatch(/The <strong>Connect with Albedo<\/strong> button (in step 2 )?opens it\./);
      expect(part).toContain('href="https://albedo.link" target="_blank" rel="noopener noreferrer"');
      expect(part.length).toBeLessThan(900);
    }
  });
});

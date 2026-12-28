const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { pageOnly, beforeSend } = require("../public/analytics");

const code = fs.readFileSync(path.join(__dirname, "../public/analytics.js"), "utf8");

// Runs the file like a browser would, on the given website address.
function openOn(hostname) {
  const added = [];
  const window = { location: { hostname }, document: { createElement: () => ({}), head: { appendChild: (item) => added.push(item) } } };
  vm.runInNewContext(code, { window, URL });
  return { window, added };
}

describe("analytics privacy", () => {
  test("invoice IDs, search words and other link details are removed", () => {
    expect(pageOnly("https://www.pluglytics.xyz/public/pay.html?invoice=PL-7K3M9QXA#steps")).toBe("https://www.pluglytics.xyz/public/pay.html");
    expect(pageOnly("https://www.pluglytics.xyz/public/#lti_token=secret")).toBe("https://www.pluglytics.xyz/public/");
  });

  test("only the page address is sent, and nothing extra", () => {
    const event = { type: "pageview", url: "https://www.pluglytics.xyz/public/pay.html?invoice=PL-7K3M9QXA", payload: { wallet: "GABC" } };
    expect(beforeSend(event)).toEqual({ type: "pageview", url: "https://www.pluglytics.xyz/public/pay.html" });
  });

  test("custom events are never sent, and a broken address sends nothing", () => {
    expect(beforeSend({ type: "event", url: "https://www.pluglytics.xyz/", payload: { name: "x" } })).toBeNull();
    expect(beforeSend({ type: "pageview", url: "not an address" })).toBeNull();
    expect(beforeSend(undefined)).toBeNull();
  });
});

describe("loading analytics", () => {
  test("loads from our own website, with the privacy filter set first", () => {
    const { window, added } = openOn("www.pluglytics.xyz");
    expect(added).toEqual([{ defer: true, src: "/_vercel/insights/script.js" }]);
    expect(window.vaq[0][0]).toBe("beforeSend");
    expect(window.vaq[0][1]({ type: "pageview", url: "https://www.pluglytics.xyz/a?b=c" }).url).toBe("https://www.pluglytics.xyz/a");
  });

  test("does nothing on your own computer or another website", () => {
    for (const host of ["localhost", "127.0.0.1", "pluglytics.xyz.evil.example"]) {
      const { window, added } = openOn(host);
      expect(added).toEqual([]);
      expect(window.va).toBeUndefined();
    }
  });
});

describe("pages with analytics", () => {
  const page = (name) => fs.readFileSync(path.join(__dirname, "../public", name), "utf8");

  test("the public pages load it", () => {
    for (const name of ["index.html", "curriculum.html", "pay.html"]) expect(page(name)).toContain('src="./analytics.js');
  });

  test("the dashboard, where student data is shown, does not", () => {
    expect(page("dashboard.html")).not.toContain("analytics.js");
  });
});

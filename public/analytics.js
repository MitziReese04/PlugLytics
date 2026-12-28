// Vercel Web Analytics: counts page views on the public pages of the live website.
// It uses no cookies. We never send names, wallet addresses or invoice IDs.
// Official docs: https://vercel.com/docs/analytics
(function (root) {
  const LIVE_HOSTS = ["www.pluglytics.xyz", "pluglytics.xyz"];

  // Keeps only the site and the page: ".../pay.html?invoice=PL-7K3M9QXA#steps" -> ".../pay.html".
  function pageOnly(address) {
    const { origin, pathname } = new URL(address);
    return origin + pathname;
  }

  // Runs before anything is sent. Only plain page views go out, and nothing if cleaning fails.
  function beforeSend(event) {
    if (!event || event.type !== "pageview") return null;
    try {
      return { type: "pageview", url: pageOnly(event.url) };
    } catch {
      return null;
    }
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { pageOnly, beforeSend, LIVE_HOSTS };
    return;
  }

  if (!LIVE_HOSTS.includes(root.location.hostname)) return; // Not on your own computer.
  root.va = root.va || function va(...params) {
    (root.vaq = root.vaq || []).push(params);
  };
  root.va("beforeSend", beforeSend);
  const script = root.document.createElement("script");
  script.defer = true;
  script.src = "/_vercel/insights/script.js"; // Vercel adds this address when Web Analytics is on.
  root.document.head.appendChild(script);
})(typeof window !== "undefined" ? window : globalThis);

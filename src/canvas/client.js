// Read-only Canvas REST API client: GET requests only, one at a time.
const MAX_TRIES = 5;

function canvasSettings(env = process.env) {
  return {
    baseUrl: String(env.CANVAS_BASE_URL || "").trim(),
    token: String(env.CANVAS_API_TOKEN || "").trim(),
    courseIds: String(env.CANVAS_COURSE_IDS || "").split(/[\s,]+/).filter(Boolean),
  };
}

function nextLink(header) {
  const part = String(header || "").split(/,\s*(?=<)/).find((link) => /;\s*rel="?next"?/i.test(link));
  return part ? part.match(/<([^>]+)>/)?.[1] || null : null;
}

function canvasClient({ baseUrl, token }, { fetchImpl = fetch, wait = (ms) => new Promise((done) => setTimeout(done, ms)) } = {}) {
  if (!baseUrl || !token) throw new Error("Set CANVAS_BASE_URL and CANVAS_API_TOKEN first (see .env.example).");
  const base = new URL(baseUrl);
  if (base.protocol !== "https:") throw new Error("CANVAS_BASE_URL must use https");

  async function request(url) {
    // The token must never be sent to another site, even if a page link points there.
    if (url.origin !== base.origin) throw new Error("Canvas returned a link to another site");
    for (let attempt = 1; ; attempt++) {
      const response = await fetchImpl(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      });
      if (response.ok) return response;
      const limited = response.status === 429
        || (response.status === 403 && /rate limit/i.test(await response.text()));
      if (attempt < MAX_TRIES && (limited || response.status >= 500)) {
        await wait(1000 * 2 ** attempt);
        continue;
      }
      const error = new Error(`Canvas answered HTTP ${response.status} for ${url.pathname}`);
      error.status = response.status;
      throw error;
    }
  }

  const get = async (path) => (await request(new URL(`/api/v1${path}`, base))).json();
  // Follows every "next" link until the list is complete.
  const list = async (path) => {
    const rows = [];
    let url = new URL(`/api/v1${path}`, base);
    while (url) {
      const response = await request(url);
      rows.push(...await response.json());
      const next = nextLink(response.headers.get("link"));
      url = next ? new URL(next, base) : null;
    }
    return rows;
  };
  return { origin: base.origin, get, list };
}

module.exports = { canvasClient, canvasSettings, nextLink };

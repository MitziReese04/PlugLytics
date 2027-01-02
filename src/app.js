const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const authRoutes = require("./routes/auth");
const healthRoutes = require("./routes/health");
const studentRoutes = require("./routes/student");
const instructorRoutes = require("./routes/instructor");
const adminRoutes = require("./routes/admin");
const widgetsRoutes = require("./routes/widgets");
const dashboardRoutes = require("./routes/dashboard");
const paymentRoutes = require("./routes/payments");
const invoiceRoutes = require("./routes/invoices");
const contractInvoiceRoutes = require("./routes/contractInvoices");
const contractPaymentRoutes = require("./routes/contractPayments");
const contractReportRoutes = require("./routes/contractReports");
const apiKeyRoutes = require("./routes/apiKeys");
const { router: webhookRoutes } = require("./routes/webhooks");
const { router: refundRoutes } = require("./routes/refunds");
const { router: settlementRoutes } = require("./routes/settlements");
const { router: ltiRoutes } = require("./routes/lti");
const { apiKeyGate } = require("./middleware/apiKey");
const path = require("path");
const { sendError } = require("./utils/envelope");
const { logError } = require("./utils/logError");
const swaggerUi = require("swagger-ui-express");
const openApi = require("./openapi");
const config = require("./config");
const testerConfig = require("../public/tester-config");
const { walletConnectProjectId } = require("./contract/config");
const { demoPages, demoIsReadOnly, demoDocsStyle } = require("./demoDatabase");

const app = express();
const contentSecurityPolicy = helmet.contentSecurityPolicy.getDefaultDirectives();
contentSecurityPolicy["script-src"] = ["'self'", "https://cdn.jsdelivr.net"];
// By default only PlugLytics itself may frame its pages. FRAME_ANCESTORS adds sites
// such as Canvas, so the dashboard can open inside a Canvas course (LTI launch).
contentSecurityPolicy["frame-ancestors"] = ["'self'", ...config.frameAncestors];

app.disable("x-powered-by");
if (config.trustProxy > 0) app.set("trust proxy", config.trustProxy);
app.use(helmet({
  contentSecurityPolicy: { directives: contentSecurityPolicy },
  // X-Frame-Options cannot list other sites, so it is dropped when frame-ancestors allows them.
  frameguard: config.frameAncestors.length > 0 ? false : { action: "sameorigin" },
}));
// Only the tester page, the student guide and the phone page may contact Stellar Testnet. Every other page keeps the rules above.
// The student guide is the same page, opened from the dashboard to pay an own invoice.
const STUDENT_GUIDE = "/public/student-pay.html";
const PHONE_PAGE = "/public/phone-pay.html"; // Behind the short QR code.
app.use(["/public/pay.html", STUDENT_GUIDE, PHONE_PAGE], helmet.contentSecurityPolicy({
  directives: {
    ...contentSecurityPolicy,
    "connect-src": ["'self'", testerConfig.rpcUrl, testerConfig.horizonUrl, testerConfig.friendbotUrl],
  },
}));
// The dashboard may contact only the service that gives free test XLM, and WalletConnect's relay
// when that is turned on. Albedo needs no address here, because it opens in its own window.
app.use("/public/dashboard.html", helmet.contentSecurityPolicy({
  directives: {
    ...contentSecurityPolicy,
    "connect-src": ["'self'", testerConfig.friendbotUrl, ...(walletConnectProjectId() ? ["wss://relay.walletconnect.org", "wss://relay.walletconnect.com"] : [])],
  },
}));
// Albedo's window must be able to answer the dashboard, the student guide and the phone page. The normal rule (same-origin) cuts that
// link, and Albedo then stays blank. This is the strictest value that works: other websites still
// cannot keep a link to these pages. Every other page, also /pay, keeps same-origin.
app.use(["/public/dashboard.html", STUDENT_GUIDE, PHONE_PAGE], helmet.crossOriginOpenerPolicy({ policy: "same-origin-allow-popups" }));
app.use(express.json({ limit: "1mb" }));
app.use(
  rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  })
);

app.use(demoPages);
app.use("/docs", swaggerUi.serve, (req, res, next) => swaggerUi.setup(openApi, { customCss: demoDocsStyle() })(req, res, next));
app.get(STUDENT_GUIDE, (req, res) => res.sendFile(path.join(__dirname, "../public/pay.html"), { etag: false, lastModified: false, cacheControl: false, headers: { "Cache-Control": "no-store" } }));
app.use("/public", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
}, express.static(path.join(__dirname, "../public"), { etag: false, maxAge: 0 }));
// Link preview crawlers (X, Facebook, LinkedIn, Slack, Discord...) get the homepage and its preview tags
// right at /, because some of them give up on redirects. vercel.json skips its redirect for the same list.
const LINK_PREVIEW_CRAWLERS = /(twitterbot|facebookexternalhit|facebot|linkedinbot|slackbot|discordbot|telegrambot|whatsapp|embedly|pinterest|redditbot|skypeuripreview|iframely)/i;
app.get("/", (req, res) => {
  if (LINK_PREVIEW_CRAWLERS.test(req.get("user-agent") || "")) return res.sendFile(path.join(__dirname, "../public/index.html"), { headers: { "Cache-Control": "no-store" } });
  return res.redirect("/public/");
});
app.get("/dashboard", (req, res) => res.redirect("/public/dashboard.html"));
// Short link for testers: /pay?invoice=PL-7K3M9QXA
app.get("/pay", (req, res) => {
  const { invoice } = req.query;
  res.redirect(`/public/pay.html${typeof invoice === "string" ? `?invoice=${encodeURIComponent(invoice)}` : ""}`);
});
// The short QR code: /qr?invoice=PL-7K3M9QXA
app.get("/qr", (req, res) => {
  const { invoice } = req.query;
  res.redirect(`${PHONE_PAGE}${typeof invoice === "string" ? `?invoice=${encodeURIComponent(invoice)}` : ""}`);
});
app.get("/proposal", (req, res) => res.download(path.join(__dirname, "../PROPOSAL.md")));
// Canvas LTI 1.3 launch (see docs/pilot/canvas-lti-install.md).
app.use("/lti", ltiRoutes);

// Customer API keys: checked before any route, and only allowed on read-only endpoints.
app.use("/api/v1", apiKeyGate);
app.use("/api/v1", demoIsReadOnly);
app.use("/api/v1/health", healthRoutes);
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/student", studentRoutes);
app.use("/api/v1/instructor", instructorRoutes);
app.use("/api/v1/admin", adminRoutes);
app.use("/api/v1/widgets", widgetsRoutes);
app.use("/api/v1/me", dashboardRoutes);
app.use("/api/v1/payments", paymentRoutes);
app.use("/api/v1/invoices", invoiceRoutes);
app.use("/api/v1/contract-invoices", contractInvoiceRoutes);
app.use("/api/v1/contract-payments", contractPaymentRoutes);
app.use("/api/v1/contract-reports", contractReportRoutes);
app.use("/api/v1/api-keys", apiKeyRoutes);
app.use("/api/v1/webhooks", webhookRoutes);
app.use("/api/v1/refunds", refundRoutes);
app.use("/api/v1/settlements", settlementRoutes);

app.use((req, res) => {
  return sendError(res, 404, "NOT_FOUND", "The requested endpoint does not exist");
});

app.use((error, req, res, next) => {
  if (error instanceof SyntaxError && "body" in error) {
    return sendError(res, 400, "INVALID_JSON", "The request body is not valid JSON");
  }
  logError(`${req.method} ${req.path}`, error);
  return sendError(res, 500, "INTERNAL_ERROR", "An unexpected server error occurred");
});

module.exports = app;

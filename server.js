const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();
const { pool, initDB } = require('./config/db');
const apiRoutes = require('./routes/apiRoutes');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

initDB();

app.get('/guard.js', async (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.setHeader('Access-Control-Allow-Origin', '*');
  const key = req.query.key || '';
  let livePatch = '';
  try {
    if (key) {
      const site = await pool.query('SELECT live_patch_code FROM sites WHERE guard_key = $1', [key]);
      if (site.rows.length > 0) livePatch = site.rows[0].live_patch_code || '';
    }
  } catch (e) { console.error("Patch fetch error:", e.message); }

  res.send(`
    (function() {
      const scriptEl = document.currentScript;
      const GUARD_KEY = "${key}" || (scriptEl ? scriptEl.getAttribute("data-key") : "");
      const SERVER = "https://toliyoguard.com";

      function getSmartType(defaultType, msg, file) {
        const text = (String(msg) + " " + String(file)).toLowerCase();
        if (window.wp || text.includes("wp-content") || text.includes("woocommerce")) return "WORDPRESS_" + defaultType;
        if (window.Shopify || text.includes("shopify")) return "SHOPIFY_" + defaultType;
        if (text.includes("react") || text.includes("next") || document.getElementById("__next") || document.getElementById("root")) return "REACT_NEXT_" + defaultType;
        if (text.includes("firebase") || text.includes("supabase") || text.includes("firestore") || text.includes("mongodb") || text.includes("sql")) return "DATABASE_" + defaultType;
        if (text.includes("razorpay") || text.includes("stripe") || text.includes("cashfree") || text.includes("payment")) return "PAYMENT_API_" + defaultType;
        return defaultType;
      }

      function reportCrash(type, msg, extra) {
        if (!GUARD_KEY) return;
        const smartType = getSmartType(type, msg, (extra && extra.file) || "");
        fetch(SERVER + "/api/ingest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guard_key: GUARD_KEY,
            error_type: smartType,
            message: String(msg),
            page_url: window.location.href,
            snapshot: extra || {}
          })
        }).catch(() => {});
      }

      // 1. HTML, JS, WordPress, Shopify & React Errors
      window.addEventListener("error", function(e) {
        reportCrash("JS_RUNTIME_CRASH", e.message, { file: e.filename, line: e.lineno });
      });

      // 2. Firebase, Supabase, All Databases & Async Promise Errors
      window.addEventListener("unhandledrejection", function(e) {
        const reasonMsg = e.reason ? (e.reason.message || String(e.reason)) : "Unhandled Promise Rejection";
        reportCrash("DB_ASYNC_FAILURE", reasonMsg, {});
      });

      // 3. Payment Gateways (Razorpay/Stripe) & REST API Network Errors
      const origFetch = window.fetch;
      window.fetch = async function(...args) {
        const reqUrl = args[0] ? args[0].toString() : "";
        try {
          const response = await origFetch.apply(this, args);
          if (!response.ok && !reqUrl.includes("/api/ingest")) {
            reportCrash("API_HTTP_" + response.status, "Request failed: " + reqUrl, { file: reqUrl, line: response.status });
          }
          return response;
        } catch (err) {
          if (!reqUrl.includes("/api/ingest")) {
            reportCrash("NETWORK_API_CRASH", err.message || "Fetch Failed", { file: reqUrl, line: 0 });
          }
          throw err;
        }
      };

      console.log("🛡️ TOLIYO GUARD Active | Key:", GUARD_KEY);
      try { ${livePatch} } catch (patchErr) { reportCrash("HOT_PATCH_ERROR", patchErr.message, {}); }
    })();
  `);
});

app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.get('/history', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'history.html'));
});

app.use('/api', apiRoutes);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🛡️ TOLIYO GUARD Server running on port ${PORT}`));


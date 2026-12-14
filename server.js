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
  const SERVER = req.protocol + '://' + req.get('host');
  res.send(`
    (function() {
      const GUARD_KEY = "${key}";
      const SERVER = "${SERVER}";
      function reportCrash(type, msg, extra) {
        if (!GUARD_KEY) return;
        fetch(SERVER + "/api/ingest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guard_key: GUARD_KEY, error_type: type, message: String(msg), page_url: window.location.href, device_info: navigator.userAgent, snapshot: extra || {} })
        }).catch(() => {});
      }
      window.addEventListener("error", function(e) { reportCrash("JS_RUNTIME_CRASH", e.message, { file: e.filename, line: e.lineno }); });
      window.addEventListener("unhandledrejection", function(e) { reportCrash("PROMISE_API_FAILURE", e.reason ? (e.reason.message || e.reason) : "Unhandled Promise"); });
      console.log("🛡️ TOLIYO Self-Healing Guard Active");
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

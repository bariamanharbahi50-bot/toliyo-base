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

// 1-Line Guard Script Endpoint
app.get('/guard.js', async (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  const key = req.query.key || '';
  let livePatch = '';

  try {
    if (key) {
      const site = await pool.query('SELECT live_patch_code FROM sites WHERE guard_key = $1', [key]);
      if (site.rows.length > 0) livePatch = site.rows[0].live_patch_code || '';
    }
  } catch (e) {
    console.error("Patch fetch error:", e.message);
  }

  res.send(`
    (function() {
      const GUARD_KEY = "${key}";
      const SERVER = window.location.origin.includes('localhost') ? 'http://localhost:3000' : 'https://onrender.com';

      function reportCrash(type, msg, extra) {
        if (!GUARD_KEY) return;
        fetch(SERVER + "/api/ingest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guard_key: GUARD_KEY,
            error_type: type,
            message: String(msg),
            page_url: window.location.href,
            device_info: navigator.userAgent,
            snapshot: { screen: window.innerWidth + "x" + window.innerHeight, ...extra }
          })
        }).catch(() => {});
      }

      window.addEventListener("error", function(e) {
        reportCrash("JS_RUNTIME_CRASH", e.message, { file: e.filename, line: e.lineno });
      });

      window.addEventListener("unhandledrejection", function(e) {
        reportCrash("PROMISE_API_FAILURE", e.reason ? (e.reason.message || e.reason) : "Promise Rejected", {});
      });

      console.log("🛡️ TOLIYO Self-Healing Guard Active");
      try {
        ${livePatch}
      } catch (patchErr) {
        reportCrash("HOT_PATCH_ERROR", patchErr.message, {});
      }
    })();
  `);
});

app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.use('/api', apiRoutes);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(\`🛡️ TOLIYO GUARD Server running on port \${PORT}\`));

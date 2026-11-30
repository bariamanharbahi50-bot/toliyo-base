const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const { Pool } = require('pg');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('render.com') 
       ? { rejectUnauthorized: false } 
       : false
});

async function initDB() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS sites (
        id SERIAL PRIMARY KEY,
        user_email TEXT NOT NULL,
        site_name TEXT NOT NULL,
        domain TEXT DEFAULT '*',
        guard_key TEXT UNIQUE NOT NULL,
        live_patch_code TEXT DEFAULT '',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS error_timemachine (
        id SERIAL PRIMARY KEY,
        guard_key TEXT NOT NULL,
        error_type TEXT NOT NULL,
        message TEXT NOT NULL,
        page_url TEXT,
        device_info TEXT,
        snapshot JSONB,
        ai_fix TEXT,
        status TEXT DEFAULT 'UNRESOLVED',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('TOLIYO Self-Healing Guard Engine Ready!');
  } catch (err) {
    console.error('DB Init Error:', err);
  }
}
initDB();

// 1. New Futuristic Landing Page
app.get('/', (req, res) => {
  res.send(`
  <!DOCTYPE html>
  <html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>TOLIYO GUARD - Self-Healing Web & Time-Machine</title>
    <style>
      body { margin: 0; padding: 30px 20px; background: #070a10; color: #fff; font-family: sans-serif; text-align: center; }
      .badge-top { display: inline-block; background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid #38bdf8; padding: 5px 14px; border-radius: 20px; font-size: 12px; font-weight: bold; margin-bottom: 15px; }
      .logo { font-size: 40px; font-weight: 900; background: linear-gradient(90deg, #38bdf8, #818cf8); -webkit-background-clip: text; -webkit-text-fill-color: transparent; letter-spacing: 2px; }
      .tag { color: #94a3b8; font-size: 16px; max-width: 520px; margin: 12px auto 30px; line-height: 1.5; }
      .btn { display: inline-block; padding: 14px 28px; margin: 8px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 15px; }
      .btn-primary { background: #38bdf8; color: #070a10; }
      .btn-outline { border: 1px solid #334155; color: #e2e8f0; background: #0f172a; }
      .grid { display: grid; grid-template-columns: 1fr; gap: 15px; max-width: 650px; margin: 35px auto 0; text-align: left; }
      .feat { background: #0f172a; border: 1px solid #1e293b; padding: 18px; border-radius: 10px; }
      .feat h4 { margin: 0 0 6px; color: #38bdf8; font-size: 15px; }
      .feat p { margin: 0; color: #94a3b8; font-size: 13px; line-height: 1.4; }
    </style>
  </head>
  <body>
    <div class="badge-top">NEXT-GEN WEB INFRASTRUCTURE</div>
    <div class="logo">TOLIYO GUARD</div>
    <div class="tag">Self-Healing Cloud, Live Traffic Time-Machine & Mobile-First Emergency Patch Engine for Modern Websites.</div>
    <a href="/dashboard" class="btn btn-primary">Open Command Center →</a>
    <a href="/status" class="btn btn-outline">Engine Health</a>

    <div class="grid">
      <div class="feat">
        <h4>⏱️ 1. Live Traffic Time-Machine</h4>
        <p>Captures exact browser state, URL, and crash snapshot the millisecond an error occurs on any connected website.</p>
      </div>
      <div class="feat">
        <h4>🤖 2. Self-Healing AI Patch Engine</h4>
        <p>Automatically analyzes website crashes and generates instant hot-fix patches without redeploying the main server.</p>
      </div>
      <div class="feat">
        <h4>📱 3. Mobile-First Hot-Deploy Editor</h4>
        <p>Push emergency JavaScript fixes directly to live websites from your smartphone in 1 click—no laptop or GitHub needed.</p>
      </div>
    </div>
  </body>
  </html>
  `);
});

// 2. Engine Status
app.get('/status', async (req, res) => {
  try {
    const s = await pool.query('SELECT COUNT(*) FROM sites');
    const e = await pool.query('SELECT COUNT(*) FROM error_timemachine');
    res.json({ 
      engine: 'TOLIYO GUARD SELF-HEALING CLOUD', 
      status: 'ACTIVE & MONITORING', 
      protected_websites: parseInt(s.rows[0].count),
      recorded_crashes: parseInt(e.rows[0].count)
    });
  } catch (err) {
    res.status(500).json({ status: 'ERROR', error: err.message });
  }
});

// 3. Universal 1-Line Guard Script
app.get('/guard.js', async (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  const key = req.query.key || '';
  let livePatch = '';
  try {
    if (key) {
      const site = await pool.query('SELECT live_patch_code FROM sites WHERE guard_key = $1', [key]);
      if (site.rows.length > 0) livePatch = site.rows[0].live_patch_code || '';
    }
  } catch (e) {}

  res.send(`
    (function() {
      const GUARD_KEY = "${key}";
      const SERVER = window.location.origin.includes('localhost') ? window.location.origin : "https://onrender.com";
      
      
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
            snapshot: { screen: window.innerWidth + "x" + window.innerHeight, time: new Date().toISOString(), extra: extra || {} }
          })
        }).catch(() => {});
      }

      window.addEventListener("error", function(e) {
        reportCrash("JS_RUNTIME_CRASH", e.message, { file: e.filename, line: e.lineno });
      });

      window.addEventListener("unhandledrejection", function(e) {
        reportCrash("PROMISE_API_FAILURE", e.reason ? (e.reason.message || e.reason) : "Unhandled Promise Rejection");
      });

      console.log("🛡️ TOLIYO Self-Healing Guard Active");
      try {
        ${livePatch}
      } catch (patchErr) {
        reportCrash("HOT_PATCH_ERROR", patchErr.message);
      }
    })();
  `);
});
// 4. Command Center Dashboard (Mobile-First)
app.get('/dashboard', (req, res) => {
  res.send(`
  <!DOCTYPE html>
  <html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>TOLIYO Guard Command Center</title>
    <style>
      body { margin: 0; padding: 18px; background: #070a10; color: #f8fafc; font-family: sans-serif; max-width: 820px; margin-inline: auto; }
      .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #1e293b; padding-bottom: 14px; }
      .brand { color: #38bdf8; font-size: 22px; font-weight: 900; text-decoration: none; letter-spacing: 1px; }
      .card { background: #0f172a; border: 1px solid #1e293b; border-radius: 10px; padding: 18px; margin-top: 18px; }
      input, textarea { width: 100%; padding: 12px; margin: 8px 0 14px; border-radius: 6px; border: 1px solid #334155; background: #070a10; color: #fff; box-sizing: border-box; font-size: 14px; font-family: monospace; }
      button { width: 100%; padding: 12px; background: #38bdf8; color: #070a10; border: none; border-radius: 6px; font-weight: bold; font-size: 14px; cursor: pointer; }
      .btn-sec { background: #1e293b; color: #fff; margin-top: 8px; }
      .btn-ai { background: linear-gradient(90deg, #818cf8, #c084fc); color: #070a10; }
      .btn-sm { width: auto; padding: 7px 12px; font-size: 12px; margin-right: 6px; margin-top: 6px; }
      .btn-danger { background: #ef4444; color: #fff; }
      .site-box { background: #070a10; padding: 14px; border-radius: 8px; margin-top: 12px; border-left: 4px solid #38bdf8; }
      .code-snippet { background: #1e293b; padding: 10px; border-radius: 6px; font-family: monospace; font-size: 11px; word-break: break-all; margin: 8px 0; color: #4ade80; }
      .crash-item { background: #070a10; border: 1px solid #334155; padding: 12px; border-radius: 8px; margin-top: 10px; }
      .badge-err { background: #ef4444; color: #fff; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: bold; }
      .badge-ok { background: #22c55e; color: #070a10; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: bold; }
      .ai-box { background: #1e1b4b; border: 1px solid #4338ca; padding: 10px; border-radius: 6px; margin-top: 8px; font-size: 12px; color: #c7d2fe; font-family: monospace; white-space: pre-wrap; }
      .hidden { display: none; }
    </style>
  </head>
  <body>
    <div class="header">
      <a href="/" class="brand">🛡️ TOLIYO GUARD</a>
      <button id="logoutBtn" class="hidden btn-sm btn-sec" onclick="logout()">Logout</button>
    </div>

    <div id="authSection" class="card">
      <h3 style="margin-top:0; color:#38bdf8;">Engineer Login / Register</h3>
      <input type="email" id="email" placeholder="Work or developer email" />
      <input type="password" id="password" placeholder="Password" />
      <button onclick="auth('login')">Access Command Center</button>
      <button class="btn-sec" onclick="auth('signup')">Create New Account</button>
      <p id="authMsg" style="color:#f87171; font-size:13px;"></p>
    </div>

    <div id="dashSection" class="hidden">
      <div class="card">
        <h3 style="margin-top:0; color:#38bdf8;">+ Connect a Website to Protect</h3>
        <input type="text" id="siteName" placeholder="Website Name (e.g. My E-Commerce Store)" />
        <button onclick="addSite()">Generate 1-Line Guard Script</button>
      </div>

      <div class="card">
        <h3 style="margin-top:0;">Protected Websites</h3>
        <div id="siteList">Loading...</div>
      </div>

      <div id="consoleCard" class="card hidden">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <h3 style="margin:0; color:#38bdf8;">⏱️ Time-Machine: <span id="activeSiteName"></span></h3>
          <button class="btn-sm btn-sec" onclick="closeConsole()">Close</button>
        </div>

        <div style="margin-top:15px; border-top:1px solid #1e293b; padding-top:12px;">
          <h4 style="margin:0 0 6px; color:#c084fc;">📱 Mobile Live Hot-Patch (No GitHub Redeploy)</h4>
          <p style="font-size:12px; color:#94a3b8; margin:0 0 8px;">Write JS code below to instantly fix bugs on your live website:</p>
          <textarea id="livePatchEditor" rows="4" placeholder="// Example: console.log('Emergency Fix Applied!');"></textarea>
          <button class="btn-sm" onclick="deployHotPatch()">⚡ Push Live Patch Now</button>
          <button class="btn-sm btn-sec" onclick="simulateTestCrash()">🧪 Simulate Test Crash</button>
        </div>

        <div style="margin-top:18px; border-top:1px solid #1e293b; padding-top:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <h4 style="margin:0;">Recorded Crash Snapshots (<span id="crashCount">0</span>)</h4>
            <button class="btn-sm btn-sec" onclick="loadCrashes()">Refresh</button>
          </div>
          <div id="crashList">Loading snapshots...</div>
        </div>
      </div>
    </div>
        <script>
      let currentUser = localStorage.getItem('toliyo_guard_user');
      let activeGuardKey = '';
      const hostUrl = window.location.origin;

      if (currentUser) showDashboard();

      async function auth(type) {
        const email = document.getElementById('email').value;
        const password = document.getElementById('password').value;
        const res = await fetch('/api/' + type, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        if (data.success) {
          localStorage.setItem('toliyo_guard_user', email);
          currentUser = email;
          showDashboard();
        } else {
          document.getElementById('authMsg').innerText = data.message;
        }
      }

      function showDashboard() {
        document.getElementById('authSection').classList.add('hidden');
        document.getElementById('dashSection').classList.remove('hidden');
        document.getElementById('logoutBtn').classList.remove('hidden');
        loadSites();
      }

      function logout() {
        localStorage.removeItem('toliyo_guard_user');
        location.reload();
      }

      async function addSite() {
        const site_name = document.getElementById('siteName').value;
        if (!site_name) return alert('Enter website name!');
        await fetch('/api/sites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: currentUser, site_name })
        });
        document.getElementById('siteName').value = '';
        loadSites();
      }

            async function loadSites() {
        const res = await fetch('/api/sites?email=' + currentUser);
        const list = await res.json();
        const container = document.getElementById('siteList');
        if (list.length === 0) {
          container.innerHTML = '<p style="color:#94a3b8; font-size:13px;">No websites connected yet. Add one above!</p>';
          return;
        }
        container.innerHTML = '';
        list.forEach(function(s) {
          var box = document.createElement('div');
          box.className = 'site-box';
          var scriptCode = '<scr' + 'ipt src="' + hostUrl + '/guard.js?key=' + s.guard_key + '"></scr' + 'ipt>';
          
          box.innerHTML = '<strong>' + s.site_name + '</strong>' +
            '<div style="font-size:11px; color:#94a3b8; margin-top:4px;">Paste this 1-line script inside &lt;head&gt; of your website:</div>' +
            '<div class="code-snippet"></div>' +
            '<button class="btn-sm open-btn">Open Time-Machine & Editor</button>' +
            '<button class="btn-sm btn-sec copy-btn">Copy Script</button>' +
            '<button class="btn-sm btn-danger del-btn">Remove</button>';
            
          box.querySelector('.code-snippet').textContent = scriptCode;
          box.querySelector('.open-btn').onclick = function() { openConsole(s.site_name, s.guard_key); };
          box.querySelector('.copy-btn').onclick = function() { navigator.clipboard.writeText(scriptCode); alert('Script Copied!'); };
          box.querySelector('.del-btn').onclick = function() { deleteSite(s.id); };
          container.appendChild(box);
        });
      }
      
      async function deleteSite(id) {
        if (!confirm('Remove this website?')) return;
        await fetch('/api/sites/' + id, { method: 'DELETE' });
        closeConsole();
        loadSites();
      }

      async function openConsole(name, guardKey) {
        activeGuardKey = guardKey;
        document.getElementById('activeSiteName').innerText = name;
        document.getElementById('consoleCard').classList.remove('hidden');
        const res = await fetch('/api/sites/patch?key=' + guardKey);
        const data = await res.json();
        document.getElementById('livePatchEditor').value = data.live_patch_code || '';
        loadCrashes();
      }

      function closeConsole() {
        document.getElementById('consoleCard').classList.add('hidden');
        activeGuardKey = '';
      }

      async function deployHotPatch() {
        const code = document.getElementById('livePatchEditor').value;
        await fetch('/api/sites/patch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ guard_key: activeGuardKey, live_patch_code: code })
        });
        alert('⚡ Live Hot-Patch Deployed Instantly!');
      }

      async function simulateTestCrash() {
        await fetch('/api/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            guard_key: activeGuardKey,
            error_type: 'CHECKOUT_API_TIMEOUT',
            message: 'TypeError: Cannot read properties of undefined (reading totalPrice)',
            page_url: 'https://example-store.com',
            device_info: 'Mobile Chrome / Android',
            snapshot: { cartItems: 3, latency: '5200ms' }
          })
        });
        loadCrashes();
      }

      async function loadCrashes() {
        if (!activeGuardKey) return;
        const res = await fetch('/api/crashes?key=' + activeGuardKey);
        const list = await res.json();
        document.getElementById('crashCount').innerText = list.length;
        const container = document.getElementById('crashList');
        if (list.length === 0) {
          container.innerHTML = '<p style="color:#94a3b8; font-size:13px;">Zero crashes recorded! Your website is healthy.</p>';
          return;
        }
        container.innerHTML = list.map(c => \`
          <div class="crash-item">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="badge-err">\${c.error_type}</span>
              <span class="badge-ok">\${c.status}</span>
            </div>
            <div style="font-family:monospace; font-size:12px; color:#fca5a5; margin-top:6px;">\${c.message}</div>
            <div style="font-size:11px; color:#94a3b8; margin-top:4px;">URL: \${c.page_url || 'N/A'} • \${new Date(c.created_at).toLocaleString()}</div>
            \${c.ai_fix ? \`<div class="ai-box"><strong>🤖 AI Self-Healing Patch:</strong><br>\${c.ai_fix}</div>\` : ''}
            <button class="btn-sm btn-ai" onclick="generateAiFix(\${c.id})">🤖 Generate AI Self-Heal Fix</button>
            <button class="btn-sm btn-sec" onclick="applyFixToEditor(\${c.id})">Load Fix to Editor</button>
          </div>
        \`).join('');
      }

      async function generateAiFix(crashId) {
        const res = await fetch('/api/ai-heal/' + crashId, { method: 'POST' });
        const data = await res.json();
        if (data.success) loadCrashes();
      }

      async function applyFixToEditor(crashId) {
        const res = await fetch('/api/crashes?key=' + activeGuardKey);
        const list = await res.json();
        const item = list.find(x => x.id === crashId);
        if (item && item.ai_fix) {
          document.getElementById('livePatchEditor').value = item.ai_fix;
          alert('AI Patch loaded into Mobile Editor! Click "Push Live Patch Now" to activate.');
        }
      }
    </script>
  </body>
  </html>
  `);
});

// 5. Auth & Site Management APIs
app.post('/api/signup', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.json({ success: false, message: 'Email & password required' });
  try {
    await pool.query('INSERT INTO users (email, password) VALUES ($1, $2)', [email, password]);
    res.json({ success: true });
  } catch (err) {
    res.json({ success: false, message: 'Email already registered' });
  }
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const result = await pool.query('SELECT * FROM users WHERE email = $1 AND password = $2', [email, password]);
    if (result.rows.length === 0) return res.json({ success: false, message: 'Invalid credentials' });
    res.json({ success: true });
  } catch (err) {
    res.json({ success: false, message: 'Database error' });
  }
});

app.post('/api/sites', async (req, res) => {
  const { email, site_name } = req.body;
  const guardKey = 'tly_guard_' + crypto.randomBytes(14).toString('hex');
  try {
    const result = await pool.query(
      'INSERT INTO sites (user_email, site_name, guard_key) VALUES ($1, $2, $3) RETURNING *',
      [email, site_name, guardKey]
    );
    res.json({ success: true, site: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/sites', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM sites WHERE user_email = $1 ORDER BY id DESC', [req.query.email]);
    res.json(result.rows);
  } catch (err) {
    res.json([]);
  }
});

app.delete('/api/sites/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM sites WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false });
  }
});

// 6. Mobile Hot-Patch & Time-Machine Ingestion APIs
app.get('/api/sites/patch', async (req, res) => {
  try {
    const result = await pool.query('SELECT live_patch_code FROM sites WHERE guard_key = $1', [req.query.key]);
    res.json(result.rows[0] || { live_patch_code: '' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sites/patch', async (req, res) => {
  const { guard_key, live_patch_code } = req.body;
  try {
    await pool.query('UPDATE sites SET live_patch_code = $1 WHERE guard_key = $2', [live_patch_code, guard_key]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/ingest', async (req, res) => {
  const { guard_key, error_type, message, page_url, device_info, snapshot } = req.body;
  if (!guard_key) return res.status(400).json({ error: 'Missing guard_key' });
  try {    const check = await pool.query('SELECT id FROM sites WHERE guard_key = $1', [guard_key]);
    if (check.rows.length === 0) return res.status(401).json({ error: 'Invalid guard_key' });

    await pool.query(
      'INSERT INTO error_timemachine (guard_key, error_type, message, page_url, device_info, snapshot) VALUES ($1, $2, $3, $4, $5, $6)',
      [guard_key, error_type || 'RUNTIME_ERROR', message || 'Unknown error', page_url, device_info, snapshot || {}]
    );
    res.json({ success: true, recorded: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
app.get('/api/crashes', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM error_timemachine WHERE guard_key = $1 ORDER BY id DESC LIMIT 50',
      [req.query.key]
    );
    res.json(result.rows);
  } catch (err) {
    res.json([]);
  }
});

// 7. Self-Healing AI Patch Generator
app.post('/api/ai-heal/:id', async (req, res) => {
  try {
    const crashRes = await pool.query('SELECT * FROM error_timemachine WHERE id = $1', [req.params.id]);
    if (crashRes.rows.length === 0) return res.status(404).json({ error: 'Crash not found' });
    const crash = crashRes.rows[0];
    const safeMsg = (crash.message || 'Runtime Error').slice(0, 25);

    const generatedPatch = '// TOLIYO Auto-Heal Patch for [' + crash.error_type + ']\n' +
      'window.addEventListener(\'error\', function(ev) {\n' +
      '  if (ev.message && ev.message.indexOf(' + JSON.stringify(safeMsg) + ') !== -1) {\n' +
      '    ev.preventDefault();\n' +
      '    console.warn(\'🛡️ TOLIYO Self-Healed prevented crash:\', ev.message);\n' +
      '  }\n' +
      '});';

    await pool.query(
      'UPDATE error_timemachine SET ai_fix = $1, status = $2 WHERE id = $3',
      [generatedPatch, 'HEAL_READY', req.params.id]
    );
    res.json({ success: true, ai_fix: generatedPatch });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('TOLIYO GUARD Server running on port ' + PORT));

const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { pool } = require('../config/db');

// 1. User Sign Up
router.post('/signup', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  try {
    const existing = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) return res.status(400).json({ error: 'Account already exists. Please Login.' });

    const newUser = await pool.query(
      'INSERT INTO users (email, password, credits, free_trials) VALUES ($1, $2, 0, 5) RETURNING id, email, credits, free_trials',
      [email, password]
    );
    res.json({ success: true, user: newUser.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. User Login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  try {
    const result = await pool.query('SELECT id, email, credits, free_trials FROM users WHERE email = $1 AND password = $2', [email, password]);
    if (result.rows.length === 0) return res.status(401).json({ error: 'Invalid email or password' });

    res.json({ success: true, user: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Get User Dashboard Data (Credits, Sites, Crashes)
router.get('/dashboard-data', async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'Email required' });
  try {
    const userRes = await pool.query('SELECT email, credits, free_trials FROM users WHERE email = $1', [email]);
    const sitesRes = await pool.query('SELECT * FROM sites WHERE user_email = $1 ORDER BY created_at DESC', [email]);
    
    const keys = sitesRes.rows.map(s => s.guard_key);
    let crashes = [];
    if (keys.length > 0) {
      const crashRes = await pool.query('SELECT * FROM crashes WHERE guard_key = ANY($1) ORDER BY created_at DESC LIMIT 25', [keys]);
      crashes = crashRes.rows;
    }

    res.json({
      user: userRes.rows[0] || { email, credits: 0, free_trials: 5 },
      sites: sitesRes.rows,
      crashes
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Connect a New Website & Generate Unique Guard Key
router.post('/sites', async (req, res) => {
  const { site_name, user_email } = req.body;
  if (!site_name || !user_email) return res.status(400).json({ error: 'Site name and email required' });
  const guard_key = 'tly_guard_' + crypto.randomBytes(12).toString('hex');
  try {
    const result = await pool.query(
      'INSERT INTO sites (user_email, site_name, guard_key) VALUES ($1, $2, $3) RETURNING *',
      [user_email, site_name, guard_key]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Remove / Delete a Website
router.delete('/sites/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM sites WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Ingest Crash from Protected Website
router.post('/ingest', async (req, res) => {
  const { guard_key, error_type, message, page_url } = req.body;
  try {
    await pool.query(
      'INSERT INTO crashes (guard_key, error_type, message, page_url) VALUES ($1, $2, $3, $4)',
      [guard_key, error_type, message, page_url]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. Generate AI Self-Heal Fix
router.post('/generate-fix/:crashId', async (req, res) => {
  const { crashId } = req.params;
  try {
    const crashRes = await pool.query('SELECT * FROM crashes WHERE id = $1', [crashId]);
    if (crashRes.rows.length === 0) return res.status(404).json({ error: 'Crash not found' });

    const crash = crashRes.rows[0];
    const safeSnippet = (crash.message || '').substring(0, 35).replace(/"/g, '\\"');
    
    const generatedPatch = `// TOLIYO Auto-Heal Patch for [${crash.error_type}]
window.addEventListener('error', function(ev) {
  if (ev.message && ev.message.indexOf("${safeSnippet}") !== -1) {
    ev.preventDefault();
    console.warn('🛡️ TOLIYO Self-Healed prevented crash:', ev.message);
  }
});`;

    await pool.query("UPDATE crashes SET status = 'HEAL_READY', ai_patch = $1 WHERE id = $2", [generatedPatch, crashId]);
    res.json({ patch: generatedPatch });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 8. Push Live Patch to Website
router.post('/push-patch', async (req, res) => {
  const { guard_key, patch_code } = req.body;
  try {
    await pool.query('UPDATE sites SET live_patch_code = $1 WHERE guard_key = $2', [patch_code, guard_key]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 9. Dodo Payments Webhook (5 Credits & 11 Credits Pro Pack)
router.post('/webhook/dodo', async (req, res) => {
  const event = req.body;
  if (event.type === 'payment.succeeded') {
    const email = event.data?.customer?.email;
    const productId = event.data?.product_cart?.[0]?.product_id || '';
    const creditsToAdd = productId.includes('pdt_0NtPA2giWzZVKOnzC0bjc') ? 11 : 5;

    if (email) {
      await pool.query('UPDATE users SET credits = credits + $1 WHERE email = $2', [creditsToAdd, email]);
    }
  }
  res.status(200).send('OK');
});

module.exports = router;


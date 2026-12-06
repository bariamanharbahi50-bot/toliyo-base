const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { pool } = require('../config/db');

// 1. Ingest Crash from Client Website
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

// 2. Connect a New Website & Generate Key
router.post('/sites', async (req, res) => {
  const { site_name, user_email } = req.body;
  const guard_key = 'tly_guard_' + crypto.randomBytes(12).toString('hex');
  try {
    const result = await pool.query(
      'INSERT INTO sites (user_email, site_name, guard_key) VALUES ($1, $2, $3) RETURNING *',
      [user_email || 'demo@toliyo.com', site_name, guard_key]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Get All Sites & Crashes
router.get('/dashboard-data', async (req, res) => {
  try {
    const sites = await pool.query('SELECT * FROM sites ORDER BY created_at DESC');
    const crashes = await pool.query('SELECT * FROM crashes ORDER BY created_at DESC LIMIT 20');
    res.json({ sites: sites.rows, crashes: crashes.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Generate AI Self-Heal Fix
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

    await pool.query(
      "UPDATE crashes SET status = 'HEAL_READY', ai_patch = $1 WHERE id = $2",
      [generatedPatch, crashId]
    );
    res.json({ patch: generatedPatch });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Push Live Patch to Website
router.post('/push-patch', async (req, res) => {
  const { guard_key, patch_code } = req.body;
  try {
    await pool.query('UPDATE sites SET live_patch_code = $1 WHERE guard_key = $2', [patch_code, guard_key]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Dodo Payments Webhook (Add Credits after Payment)
router.post('/webhook/dodo', async (req, res) => {
  const event = req.body;
  if (event.type === 'payment.succeeded') {
    const email = event.data?.customer?.email;
    if (email) {
      await pool.query('UPDATE users SET credits = credits + 5 WHERE email = $1', [email]);
    }
  }
  res.status(200).send('OK');
});

module.exports = router;

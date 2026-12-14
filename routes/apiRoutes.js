const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { pool } = require('../config/db');

// डेटाबेस में Auto-Heal और Patch History के लिए जरूरी कॉलम और टेबल बनाना
async function ensureSchema() {
  try {
    await pool.query(`ALTER TABLE sites ADD COLUMN IF NOT EXISTS auto_heal BOOLEAN DEFAULT FALSE`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS patch_history (
        id SERIAL PRIMARY KEY,
        guard_key TEXT NOT NULL,
        patch_code TEXT NOT NULL,
        source TEXT DEFAULT 'Manual',
        is_active BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
  } catch (e) {
    console.error('Schema check error:', e.message);
  }
}

async function checkAndResetTrials(email) {
  try {
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_trial_reset TIMESTAMP DEFAULT NOW()`);
    const res = await pool.query(
      `UPDATE users SET free_trials = 5, last_trial_reset = NOW() WHERE email = $1 AND (last_trial_reset IS NULL OR last_trial_reset <= NOW() - INTERVAL '24 hours') RETURNING *`,
      [email]
    );
    return res.rows[0];
  } catch (e) { console.error('Trial reset check error:', e.message); }
}

// पैच जनरेट करने का हेल्पर फंक्शन (Manual AI Heal और Auto-Heal दोनों के लिए)
function buildPatchCode(message, errorLocation) {
  const safeSnippet = (message || '').substring(0, 35).replace(/"/g, '\\"');
  const loc = errorLocation || 'Unknown Location';
  return `// 1. LIVE BROWSER HOT-PATCH
// Location: ${loc}
window.addEventListener('error', function(ev) {
  if (ev.message && ev.message.indexOf("${safeSnippet}") !== -1) {
    ev.preventDefault();
    console.warn('🛡️ TOLIYO Self-Healed prevented crash at ${loc}:', ev.message);
  }
});

/* 2. PERMANENT SOURCE FIX
-> स्थान: ${loc}
-> समस्या: ${message}
-> समाधान: इस लाइन पर वेरिएबल को अपडेट करने से पहले null/undefined चेक (जैसे: obj?.property || 0) लगाएं।
*/`;
}

router.post('/signup', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  try {
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_trial_reset TIMESTAMP DEFAULT NOW()`);
    const existing = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) return res.status(400).json({ error: 'Account already exists. Please login.' });
    const newUser = await pool.query(
      'INSERT INTO users (email, password, credits, free_trials, last_trial_reset) VALUES ($1, $2, 0, 5, NOW()) RETURNING id, email, credits, free_trials',
      [email, password]
    );
    res.json({ success: true, user: newUser.rows[0] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  try {
    await checkAndResetTrials(email);
    const result = await pool.query('SELECT id, email, credits, free_trials FROM users WHERE email = $1 AND password = $2', [email, password]);
    if (result.rows.length === 0) return res.status(401).json({ error: 'Invalid email or password' });
    res.json({ success: true, user: result.rows[0] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/dashboard-data', async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'Email required' });
  try {
    await ensureSchema();
    await checkAndResetTrials(email);
    await pool.query(`ALTER TABLE crashes ADD COLUMN IF NOT EXISTS error_location TEXT`);
    const userRes = await pool.query('SELECT id, email, credits, free_trials FROM users WHERE email = $1', [email]);
    const sitesRes = await pool.query('SELECT * FROM sites WHERE user_email = $1 ORDER BY created_at DESC', [email]);
    const keys = sitesRes.rows.map(s => s.guard_key);
    let crashes = [];
    if (keys.length > 0) {
      const crashesRes = await pool.query('SELECT * FROM crashes WHERE guard_key = ANY($1) ORDER BY created_at DESC LIMIT 25', [keys]);
      crashes = crashesRes.rows;
    }
    res.json({ user: userRes.rows[0] || { email, credits: 0, free_trials: 5 }, sites: sitesRes.rows, crashes });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/sites', async (req, res) => {
  const { site_name, user_email } = req.body;
  if (!site_name || !user_email) return res.status(400).json({ error: 'Site name and email required' });
  const guard_key = 'tly_guard_' + crypto.randomBytes(12).toString('hex');
  try {
    await ensureSchema();
    const result = await pool.query('INSERT INTO sites (user_email, site_name, guard_key, auto_heal) VALUES ($1, $2, $3, FALSE) RETURNING *', [user_email, site_name, guard_key]);
    res.json({ success: true, site: result.rows[0] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Auto-Heal ON/OFF टॉगल करने का नया API
router.post('/toggle-auto-heal', async (req, res) => {
  const { site_id, auto_heal } = req.body;
  try {
    await ensureSchema();
    await pool.query('UPDATE sites SET auto_heal = $1 WHERE id = $2', [auto_heal, site_id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/sites/:id', async (req, res) => {
  const { id } = req.params;
  try { await pool.query('DELETE FROM sites WHERE id = $1', [id]); res.json({ success: true }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/ingest', async (req, res) => {
  const { guard_key, error_type, message, page_url, snapshot } = req.body;
  try {
    await ensureSchema();
    await pool.query(`ALTER TABLE crashes ADD COLUMN IF NOT EXISTS error_location TEXT`);
    const siteRes = await pool.query('SELECT user_email, auto_heal FROM sites WHERE guard_key = $1', [guard_key]);
    if (siteRes.rows.length === 0) return res.status(404).json({ error: 'Invalid guard key' });
    const email = siteRes.rows[0].user_email;
    const isAutoHeal = siteRes.rows[0].auto_heal;

    await checkAndResetTrials(email);
    const userRes = await pool.query('SELECT free_trials, credits FROM users WHERE email = $1', [email]);
    const user = userRes.rows[0];
    if (user.free_trials > 0) {
      await pool.query('UPDATE users SET free_trials = free_trials - 1 WHERE email = $1', [email]);
    } else if (user.credits > 0) {
      await pool.query('UPDATE users SET credits = credits - 1 WHERE email = $1', [email]);
    } else {
      return res.status(403).json({ error: 'No free trials or credits left' });
    }

    const fileLoc = snapshot?.file ? snapshot.file.split('/').pop() : 'inline-script / index';
    const lineLoc = snapshot?.line ? `Line ${snapshot.line}` : 'Unknown Line';
    const errorLocation = `${fileLoc} (${lineLoc})`;

    // अगर Auto-Heal ON है, तो अपने आप पैच बनाएं और लाइव करें!
    let autoGeneratedPatch = null;
    let status = 'OPEN';
    if (isAutoHeal) {
      autoGeneratedPatch = buildPatchCode(message, errorLocation);
      status = 'AUTO_HEALED';
      await pool.query('UPDATE sites SET live_patch = $1 WHERE guard_key = $2', [autoGeneratedPatch, guard_key]);
      await pool.query('UPDATE patch_history SET is_active = FALSE WHERE guard_key = $1', [guard_key]);
      await pool.query(
        'INSERT INTO patch_history (guard_key, patch_code, source, is_active) VALUES ($1, $2, $3, TRUE)',
        [guard_key, autoGeneratedPatch, 'Auto-Heal']
      );
    }

    await pool.query(
      'INSERT INTO crashes (guard_key, error_type, message, page_url, error_location, status, ai_patch) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [guard_key, error_type, message, page_url, errorLocation, status, autoGeneratedPatch]
    );
    res.json({ success: true, auto_healed: isAutoHeal });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/crashes/:id', async (req, res) => {
  const { id } = req.params;
  try { await pool.query('DELETE FROM crashes WHERE id = $1', [id]); res.json({ success: true }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/generate-fix/:crashId', async (req, res) => {
  const { crashId } = req.params;
  try {
    const crashRes = await pool.query('SELECT * FROM crashes WHERE id = $1', [crashId]);
    if (crashRes.rows.length === 0) return res.status(404).json({ error: 'Crash not found' });
    const crash = crashRes.rows[0];
    const generatedPatch = buildPatchCode(crash.message, crash.error_location);

    await pool.query('UPDATE crashes SET status = $1, ai_patch = $2 WHERE id = $3', ['HEAL_READY', generatedPatch, crashId]);
    res.json({ patch: generatedPatch });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/push-patch', async (req, res) => {
  const { guard_key, patch_code } = req.body;
  try {
    await ensureSchema();
    await pool.query('UPDATE sites SET live_patch = $1 WHERE guard_key = $2', [patch_code, guard_key]);
    // हिस्ट्री में सेव करें
    await pool.query('UPDATE patch_history SET is_active = FALSE WHERE guard_key = $1', [guard_key]);
    await pool.query(
      'INSERT INTO patch_history (guard_key, patch_code, source, is_active) VALUES ($1, $2, $3, TRUE)',
      [guard_key, patch_code, 'Manual Push']
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Patch History देखने का नया API
router.get('/patch-history', async (req, res) => {
  const { guard_key } = req.query;
  if (!guard_key) return res.status(400).json({ error: 'Guard key required' });
  try {
    await ensureSchema();
    const historyRes = await pool.query(
      'SELECT * FROM patch_history WHERE guard_key = $1 ORDER BY created_at DESC LIMIT 30',
      [guard_key]
    );
    

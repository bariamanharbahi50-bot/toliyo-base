const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const pool = require('../config/db');

async function ensureSchema() {
  try {
    await pool.query('ALTER TABLE sites ADD COLUMN IF NOT EXISTS auto_heal BOOLEAN DEFAULT FALSE');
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
    await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS last_trial_reset TIMESTAMP DEFAULT NOW()');
    await pool.query(
      "UPDATE users SET free_trials = 5, last_trial_reset = NOW() WHERE LOWER(email) = LOWER($1) AND (last_trial_reset IS NULL OR last_trial_reset < NOW() - INTERVAL '24 hours')",
      [email]
    );
  } catch (e) {
    console.error('Trial reset check error:', e.message);
  }
}

function buildAutoHealPatch(message, errorLocation) {
  const safeMsg = (message || 'Runtime Error').replace(/"/g, '\\"');
  const safeLoc = errorLocation || 'Unknown location';
  return `// TOLIYO GUARD - Auto-Heal Shield
(function() {
  window.addEventListener('error', function(e) {
    if (e.message && e.message.includes("${safeMsg.slice(0, 40)}")) {
      e.preventDefault();
      console.warn('[TOLIYO Shield] Prevented crash at ${safeLoc}:', e.message);
    }
  });
})();`;
}

router.post('/signup', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  try {
    const cleanEmail = email.trim();
    const existing = await pool.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [cleanEmail]);
    if (existing.rows.length > 0) return res.status(400).json({ error: 'Account already exists. Please login.' });
    const newUser = await pool.query(
      'INSERT INTO users (email, password, credits, free_trials, last_trial_reset) VALUES ($1, $2, 0, 5, NOW()) RETURNING id, email, credits, free_trials',
      [cleanEmail, password]
    );
    res.json({ success: true, user: newUser.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  try {
    const cleanEmail = email.trim();
    await checkAndResetTrials(cleanEmail);
    const result = await pool.query(
      'SELECT id, email, credits, free_trials FROM users WHERE LOWER(email) = LOWER($1) AND password = $2',
      [cleanEmail, password]
    );
    if (result.rows.length === 0) return res.status(401).json({ error: 'Invalid email or password' });
    res.json({ success: true, user: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/dashboard-data', async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'Email required' });
  try {
    await ensureSchema();
    const cleanEmail = email.trim();
    await checkAndResetTrials(cleanEmail);
    await pool.query('ALTER TABLE crashes ADD COLUMN IF NOT EXISTS error_location TEXT');
    const userRes = await pool.query('SELECT email, credits, free_trials FROM users WHERE LOWER(email) = LOWER($1)', [cleanEmail]);
    const sitesRes = await pool.query('SELECT * FROM sites WHERE LOWER(user_email) = LOWER($1) ORDER BY id DESC', [cleanEmail]);
    const keys = sitesRes.rows.map(s => s.guard_key);
    let crashes = [];
    if (keys.length > 0) {
      const crashRes = await pool.query('SELECT * FROM crashes WHERE guard_key = ANY($1) ORDER BY created_at DESC LIMIT 30', [keys]);
      crashes = crashRes.rows;
    }
    res.json({
      user: userRes.rows[0] || { credits: 0, free_trials: 5 },
      sites: sitesRes.rows,
      crashes: crashes
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/add-site', async (req, res) => {
  const { site_name, email } = req.body;
  if (!site_name || !email) return res.status(400).json({ error: 'Site name and email required' });
  try {
    await ensureSchema();
    const guard_key = 'tg_' + crypto.randomBytes(12).toString('hex');
    const result = await pool.query(
      'INSERT INTO sites (user_email, site_name, guard_key, auto_heal) VALUES ($1, $2, $3, FALSE) RETURNING *',
      [email.trim(), site_name.trim(), guard_key]
    );
    res.json({ success: true, site: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/toggle-auto-heal', async (req, res) => {
  const { site_id, auto_heal } = req.body;
  try {
    await ensureSchema();
    await pool.query('UPDATE sites SET auto_heal = $1 WHERE id = $2', [Boolean(auto_heal), site_id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/sites/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM sites WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/ingest', async (req, res) => {
  const { guard_key, error_type, message, page_url, snapshot } = req.body;
  try {
    await ensureSchema();
    await pool.query('ALTER TABLE crashes ADD COLUMN IF NOT EXISTS error_location TEXT');
    const siteRes = await pool.query('SELECT * FROM sites WHERE guard_key = $1', [guard_key]);
    if (siteRes.rows.length === 0) return res.status(404).json({ error: 'Invalid guard key' });

    const site = siteRes.rows[0];
    const email = site.user_email;

    await checkAndResetTrials(email);
    const userRes = await pool.query('SELECT free_trials, credits FROM users WHERE LOWER(email) = LOWER($1)', [email]);
    const user = userRes.rows[0];
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (user.free_trials > 0) {
      await pool.query('UPDATE users SET free_trials = free_trials - 1 WHERE LOWER(email) = LOWER($1)', [email]);
    } else if (user.credits > 0) {
      await pool.query('UPDATE users SET credits = credits - 1 WHERE LOWER(email) = LOWER($1)', [email]);
    } else {
      return res.status(402).json({ error: 'No free trials or credits left' });
    }

    const fileName = snapshot?.file || snapshot?.filename || 'Inline script / index';
    const lineNum = snapshot?.line ? `Line ${snapshot.line}` : 'Unknown line';
    const errorLocation = `${fileName} (${lineNum})`;

    let autoGeneratedPatch = null;
    let status = 'OPEN';
    if (site.auto_heal) {
      autoGeneratedPatch = buildAutoHealPatch(message, errorLocation);
      status = 'AUTO_HEALED';
      await pool.query('UPDATE sites SET live_patch_code = $1 WHERE guard_key = $2', [autoGeneratedPatch, guard_key]);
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

    res.json({ success: true, auto_healed: Boolean(site.auto_heal) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/crashes/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM crashes WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/generate-fix/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const crashRes = await pool.query('SELECT * FROM crashes WHERE id = $1', [id]);
    if (crashRes.rows.length === 0) return res.status(404).json({ error: 'Crash not found' });
    const crash = crashRes.rows[0];
    const generatedPatch = buildAutoHealPatch(crash.message, crash.error_location);

    await pool.query("UPDATE crashes SET status = 'HEAL_READY', ai_patch = $1 WHERE id = $2", [generatedPatch, id]);
    res.json({ success: true, patch: generatedPatch });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/push-patch', async (req, res) => {
  const { guard_key, patch_code } = req.body;
  try {
    await ensureSchema();
    await pool.query('UPDATE sites SET live_patch_code = $1 WHERE guard_key = $2', [patch_code, guard_key]);
    await pool.query('UPDATE patch_history SET is_active = FALSE WHERE guard_key = $1', [guard_key]);
    await pool.query(
      'INSERT INTO patch_history (guard_key, patch_code, source, is_active) VALUES ($1, $2, $3, TRUE)',
      [guard_key, patch_code, 'Manual Push']
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/patch-history', async (req, res) => {
  const { guard_key } = req.query;
  if (!guard_key) return res.status(400).json({ error: 'guard_key required' });
  try {
    await ensureSchema();
    const historyRes = await pool.query(
      'SELECT * FROM patch_history WHERE guard_key = $1 ORDER BY created_at DESC LIMIT 30',
      [guard_key]
    );
    res.json({ history: historyRes.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/rollback-patch', async (req, res) => {
  const { patch_id, guard_key } = req.body;
                                        

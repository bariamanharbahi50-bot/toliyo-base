const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { pool } = require('../config/db');

async function ensureSchema() {
  await pool.query('ALTER TABLE sites ADD COLUMN IF NOT EXISTS auto_heal BOOLEAN DEFAULT FALSE');
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS last_trial_reset TIMESTAMP DEFAULT NOW()');
  await pool.query('ALTER TABLE crashes ADD COLUMN IF NOT EXISTS error_location TEXT');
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
}

async function checkTrials(email) {
  await pool.query(
    "UPDATE users SET free_trials = 1, last_trial_reset = NOW() WHERE LOWER(email) = LOWER($1) AND (last_trial_reset IS NULL OR last_trial_reset < NOW() - INTERVAL '24 hours')",
    [email]
  );
}

function makePatch(msg, loc) {
  const safeMsg = (msg || 'Runtime Error').replace(/"/g, '\\"').slice(0, 40);
  return `// TOLIYO GUARD Shield\nwindow.addEventListener('error', function(e) {\n  if (e.message && e.message.includes("${safeMsg}")) {\n    e.preventDefault();\n    console.warn('[TOLIYO Shield] Fixed at ${loc || 'script'}:', e.message);\n  }\n});`;
}

router.post('/signup', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  try {
    await ensureSchema();
    const clean = email.trim();
    const ex = await pool.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [clean]);
    if (ex.rows.length > 0) return res.status(400).json({ error: 'Account already exists. Please login.' });
    const u = await pool.query(
      'INSERT INTO users (email, password, credits, free_trials, last_trial_reset) VALUES ($1, $2, 0, 1, NOW()) RETURNING id, email, credits, free_trials',
      [clean, password]
    );
    res.json({ success: true, user: u.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  try {
    await ensureSchema();
    const clean = email.trim();
    await checkTrials(clean);
    const r = await pool.query(
      'SELECT id, email, credits, free_trials FROM users WHERE LOWER(email) = LOWER($1) AND password = $2',
      [clean, password]
    );
    if (r.rows.length === 0) return res.status(401).json({ error: 'Invalid email or password' });
    res.json({ success: true, user: r.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/dashboard-data', async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'Email required' });
  try {
    await ensureSchema();
    const clean = email.trim();
    await checkTrials(clean);
    const u = await pool.query('SELECT email, credits, free_trials FROM users WHERE LOWER(email) = LOWER($1)', [clean]);
    const s = await pool.query('SELECT * FROM sites WHERE LOWER(user_email) = LOWER($1) ORDER BY id DESC', [clean]);
    const keys = s.rows.map(x => x.guard_key);
    const c = keys.length > 0
      ? (await pool.query('SELECT * FROM crashes WHERE guard_key = ANY($1) ORDER BY created_at DESC LIMIT 30', [keys])).rows
      : [];
    res.json({ user: u.rows[0] || { credits: 0, free_trials: 1 }, sites: s.rows, crashes: c });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/add-site', async (req, res) => {
  const { site_name, email } = req.body;
  if (!site_name || !email) return res.status(400).json({ error: 'Missing fields' });
  try {
    await ensureSchema();
    const key = 'tg_' + crypto.randomBytes(12).toString('hex');
    const r = await pool.query(
      'INSERT INTO sites (user_email, site_name, guard_key, auto_heal) VALUES ($1, $2, $3, FALSE) RETURNING *',
      [email.trim(), site_name.trim(), key]
    );
    res.json({ success: true, site: r.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/toggle-auto-heal', async (req, res) => {
  try {
    await pool.query('UPDATE sites SET auto_heal = $1 WHERE id = $2', [Boolean(req.body.auto_heal), req.body.site_id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/sites/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM sites WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/ingest', async (req, res) => {
  const { guard_key, error_type, message, page_url, snapshot } = req.body;
  try {
    await ensureSchema();
    const sRes = await pool.query('SELECT * FROM sites WHERE guard_key = $1', [guard_key]);
    if (sRes.rows.length === 0) return res.status(404).json({ error: 'Invalid guard key' });
    const site = sRes.rows[0];
    await checkTrials(site.user_email);
    const uRes = await pool.query('SELECT free_trials, credits FROM users WHERE LOWER(email) = LOWER($1)', [site.user_email]);
    const user = uRes.rows[0];
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (user.free_trials > 0) {
      await pool.query('UPDATE users SET free_trials = free_trials - 1 WHERE LOWER(email) = LOWER($1)', [site.user_email]);
    } else if (user.credits > 0) {
      await pool.query('UPDATE users SET credits = credits - 1 WHERE LOWER(email) = LOWER($1)', [site.user_email]);
    } else {
      return res.status(402).json({ error: 'No credits left' });
    }

    const loc = `${snapshot?.file || 'index'} (Line ${snapshot?.line || '?'})`;
    const patch = site.auto_heal ? makePatch(message, loc) : null;
    if (site.auto_heal) {
      await pool.query('UPDATE sites SET live_patch_code = $1 WHERE guard_key = $2', [patch, guard_key]);
      await pool.query('UPDATE patch_history SET is_active = FALSE WHERE guard_key = $1', [guard_key]);
      await pool.query('INSERT INTO patch_history (guard_key, patch_code, source, is_active) VALUES ($1, $2, $3, TRUE)', [guard_key, patch, 'Auto-Heal']);
    }
    await pool.query(
      'INSERT INTO crashes (guard_key, error_type, message, page_url, error_location, status, ai_patch) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [guard_key, error_type, message, page_url, loc, site.auto_heal ? 'AUTO_HEALED' : 'OPEN', patch]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/crashes/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM crashes WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/generate-fix/:id', async (req, res) => {
  try {
    const c = (await pool.query('SELECT * FROM crashes WHERE id = $1', [req.params.id])).rows[0];
    if (!c) return res.status(404).json({ error: 'Not found' });
    const patch = makePatch(c.message, c.error_location);
    await pool.query("UPDATE crashes SET status = 'HEAL_READY', ai_patch = $1 WHERE id = $2", [patch, req.params.id]);
    res.json({ success: true, patch });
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
    await pool.query('INSERT INTO patch_history (guard_key, patch_code, source, is_active) VALUES ($1, $2, $3, TRUE)', [guard_key, patch_code, 'Manual']);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/patch-history', async (req, res) => {
  try {
    await ensureSchema();
    const r = await pool.query('SELECT * FROM patch_history WHERE guard_key = $1 ORDER BY created_at DESC LIMIT 30', [req.query.guard_key]);
    res.json({ history: r.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/rollback-patch', async (req, res) => {
  const { patch_id, guard_key } = req.body;
  try {
    const p = (await pool.query('SELECT patch_code FROM patch_history WHERE id = $1 AND guard_key = $2', [patch_id, guard_key])).rows[0];
    if (!p) return res.status(404).json({ error: 'Not found' });
    await pool.query('UPDATE sites SET live_patch_code = $1 WHERE guard_key = $2', [p.patch_code, guard_key]);
    await pool.query('UPDATE patch_history SET is_active = FALSE WHERE guard_key = $1', [guard_key]);
    await pool.query('UPDATE patch_history SET is_active = TRUE WHERE id = $1', [patch_id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.delete('/patch-history/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM patch_history WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/delete-account', async (req, res) => {
  const clean = (req.body.email || '').trim();
  try {
    const keys = (await pool.query('SELECT guard_key FROM sites WHERE LOWER(user_email) = LOWER($1)', [clean])).rows.map(x => x.guard_key);
    if (keys.length > 0) {
      await pool.query('DELETE FROM crashes WHERE guard_key = ANY($1)', [keys]);
      await pool.query('DELETE FROM patch_history WHERE guard_key = ANY($1)', [keys]);
    }
    await pool.query('DELETE FROM sites WHERE LOWER(user_email) = LOWER($1)', [clean]);
    await pool.query('DELETE FROM users WHERE LOWER(email) = LOWER($1)', [clean]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/webhook/dodo', async (req, res) => {
  try {
    const event = req.body;
    const type = event.type || event.event_type;
    const data = event.data || event;

    if (type === 'payment.succeeded' || data.status === 'succeeded') {
      const email = (data.metadata?.email || data.customer?.email || '').trim().toLowerCase();
      
      let productId = '';
      if (data.product_cart && data.product_cart.length > 0) {
        productId = data.product_cart[0].product_id;
      } else {
        productId = data.product_id || '';
      }

      let creditsToAdd = 0;
      if (productId === 'pdt_0NuZIQwD8DcJGD1Gzreds' || productId === 'pdt_0NuZIQkRMLXEHJ19QdXdn') {
  creditsToAdd = 11;
} else if (productId === 'pdt_0NuZIQepomD1OvSmtNwHE' || productId === 'pdt_0NuZIQqsDmbUVY8ohtyVV') {
  creditsToAdd = 5;
      }

      if (email && creditsToAdd > 0) {
        await ensureSchema();
        await pool.query(
          'UPDATE users SET credits = COALESCE(credits, 0) + $1 WHERE LOWER(email) = LOWER($2)',
          [creditsToAdd, email]
        );
      }
    }
    res.status(200).json({ received: true });
  } catch (err) {
    console.error('Webhook Error:', err);
    res.status(500).json({ error: err.message });
  }
});
router.post('/reset-password', async (req, res) => {
  const { email, newPassword } = req.body;
  if (!email || !newPassword) {
    return res.status(400).json({ error: 'Email and new password required' });
  }
  try {
    const clean = email.trim();
    const result = await pool.query(
      'UPDATE users SET password = $1 WHERE LOWER(email) = LOWER($2) RETURNING id, email',
      [newPassword, clean]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Account not found with this email' });
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;


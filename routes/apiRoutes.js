const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { pool } = require('../config/db');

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

router.post('/signup', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  try {
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_trial_reset TIMESTAMP DEFAULT NOW()`);
    const existing = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) return res.status(400).json({ error: 'Account already exists. Please Login.' });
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
    await checkAndResetTrials(email);
    await pool.query(`ALTER TABLE crashes ADD COLUMN IF NOT EXISTS error_location TEXT`);
    const userRes = await pool.query('SELECT email, credits, free_trials FROM users WHERE email = $1', [email]);
    const sitesRes = await pool.query('SELECT * FROM sites WHERE user_email = $1 ORDER BY created_at DESC', [email]);
    const keys = sitesRes.rows.map(s => s.guard_key);
    let crashes = [];
    if (keys.length > 0) {
      const crashRes = await pool.query('SELECT * FROM crashes WHERE guard_key = ANY($1) ORDER BY created_at DESC LIMIT 25', [keys]);
      crashes = crashRes.rows;
    }
    res.json({ user: userRes.rows[0] || { email, credits: 0, free_trials: 5 }, sites: sitesRes.rows, crashes });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/sites', async (req, res) => {
  const { site_name, user_email } = req.body;
  if (!site_name || !user_email) return res.status(400).json({ error: 'Site name and email required' });
  const guard_key = 'tly_guard_' + crypto.randomBytes(12).toString('hex');
  try {
    const result = await pool.query('INSERT INTO sites (user_email, site_name, guard_key) VALUES ($1, $2, $3) RETURNING *', [user_email, site_name, guard_key]);
    res.json(result.rows[0]);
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
    await pool.query(`ALTER TABLE crashes ADD COLUMN IF NOT EXISTS error_location TEXT`);
    const siteRes = await pool.query('SELECT user_email FROM sites WHERE guard_key = $1', [guard_key]);
    if (siteRes.rows.length === 0) return res.status(404).json({ error: 'Invalid guard key' });
    const email = siteRes.rows[0].user_email;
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
    await pool.query('INSERT INTO crashes (guard_key, error_type, message, page_url, error_location) VALUES ($1, $2, $3, $4, $5)', [guard_key, error_type, message, page_url, errorLocation]);
    res.json({ success: true });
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
    const safeSnippet = (crash.message || '').substring(0, 35).replace(/"/g, '\\"');
    const loc = crash.error_location || 'Unknown Location';
    const generatedPatch = `// 1. LIVE BROWSER HOT-PATCH
// Location: ${loc}
window.addEventListener('error', function(ev) {
  if (ev.message && ev.message.indexOf("${safeSnippet}") !== -1) {
    ev.preventDefault();
    console.warn('🛡️ TOLIYO Self-Healed prevented crash at ${loc}:', ev.message);
  }
});
/* 2. PERMANENT SOURCE FIX:
   -> स्थान: ${loc}
   -> समस्या: ${crash.message}
   -> समाधान: इस लाइन पर वेरिएबल को उपयोग करने से पहले null/undefined चेक (जैसे: obj?.property || 0) लगाएं।
*/`;
    await pool.query("UPDATE crashes SET status = 'HEAL_READY', ai_patch = $1 WHERE id = $2", [generatedPatch, crashId]);
    res.json({ patch: generatedPatch });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/push-patch', async (req, res) => {
  const { guard_key, patch_code } = req.body;
  try { await pool.query('UPDATE sites SET live_patch_code = $1 WHERE guard_key = $2', [patch_code, guard_key]); res.json({ success: true }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// 9. Dodo Payments Webhook - FIXED - 4 Products
router.post('/webhook/dodo', async (req, res) => {
  try {
    const event = req.body;
    console.log('Dodo Webhook:', JSON.stringify(event).substring(0, 500));
    if (event.type !== 'payment.succeeded') return res.status(200).send('OK - Not payment event');
    const email = event.data?.customer?.email || event.data?.customer_email;
    const productId = event.data?.product_cart?.[0]?.product_id || event.data?.product_id || '';
    let creditsToAdd = 0;
    if (productId === 'pdt_0NtXw1JMv6RWaC0wfKOoH') creditsToAdd = 5;
    else if (productId === 'pdt_0NttYq5FU1CHyTaBhf53Y') creditsToAdd = 5;
    else if (productId === 'pdt_0NtPA2giWzZVKOnzC0bjc') creditsToAdd = 11;
    else if (productId === 'pdt_0NttkbnDVvgZpwGsvSlTG') creditsToAdd = 11;
    if (email && creditsToAdd > 0) {
      await pool.query('UPDATE users SET credits = COALESCE(credits,0) + $1 WHERE email = $2', [creditsToAdd, email]);
      console.log(`✅ ${creditsToAdd} Credits added to ${email}`);
    }
    res.status(200).send('OK');
  } catch (e) {
    console.error('Webhook error:', e.message);
    res.status(200).send('OK');
  }
});
// 10. Delete User Account & All Associated Data
router.delete('/account', async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'Email required' });
  try {
    const sitesRes = await pool.query('SELECT guard_key FROM sites WHERE user_email = $1', [email]);
    const keys = sitesRes.rows.map(s => s.guard_key);
    if (keys.length > 0) {
      await pool.query('DELETE FROM crashes WHERE guard_key = ANY($1)', [keys]);
    }
    await pool.query('DELETE FROM sites WHERE user_email = $1', [email]);
    await pool.query('DELETE FROM users WHERE email = $1', [email]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

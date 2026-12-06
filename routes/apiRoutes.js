const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { pool } = require('../config/db');

// 1. Engine Status
router.get('/status', async (req, res) => {
  try {
    const s = await pool.query('SELECT COUNT(*) FROM sites');
    const c = await pool.query('SELECT COUNT(*) FROM error_timemachine');
    res.json({
      engine: 'TOLIYO GUARD SELF HEALING CLOUD',
      status: 'ACTIVE & MONITORING',
      protected_websites: parseInt(s.rows[0].count),
      recorded_crashes: parseInt(c.rows[0].count)
    });
  } catch (err) {
    res.status(500).json({ status: 'ERROR', error: err.message });
  }
});

// 2. Auth APIs
router.post('/signup', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.json({ success: false, message: 'Email & password required' });
  try {
    await pool.query('INSERT INTO users (email, password) VALUES ($1, $2)', [email, password]);
    res.json({ success: true });
  } catch (err) {
    res.json({ success: false, message: 'Email already registered' });
  }
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const result = await pool.query('SELECT * FROM users WHERE email = $1 AND password = $2', [email, password]);
    if (result.rows.length === 0) return res.json({ success: false, message: 'Invalid email or password' });
    res.json({ success: true });
  } catch (err) {
    res.json({ success: false, message: 'Database error' });
  }
});

// 3. Wallet & 24h Free Trial Status
router.get('/user/wallet', async (req, res) => {
  try {
    const { email } = req.query;
    await pool.query(
      'UPDATE users SET free_used_today = 0, last_reset_date = CURRENT_DATE WHERE email = $1 AND last_reset_date < CURRENT_DATE',
      [email]
    );
    const result = await pool.query('SELECT credits, free_used_today FROM users WHERE email = $1', [email]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'User not found' });

    const user = result.rows[0];
    const freeRemaining = Math.max(0, 5 - user.free_used_today);
    res.json({ credits: user.credits, free_remaining: freeRemaining });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Dodo Payments Auto-Webhook (Supports 5 & 11 Credits Packs)
router.post('/api/webhook/dodo', async (req, res) => {
  try {
    const event = req.body;
    if (event && (event.type === 'payment.succeeded' || event.event_type === 'payment.succeeded')) {
      const data = event.data || {};
      const customerEmail = data.customer?.email || data.metadata?.email;
      const amount = Number(data.total_amount || data.amount || 0);
      const productId = data.product_cart?.[0]?.product_id || data.product_id || '';

      // 11 Credits Pro Pack की पहचान (Product ID या $24 / ₹1099 अमाउंट से)
      let creditsToAdd = 5;
      if (productId === 'pdt_0NtPA2qiWzZ_0bjc' || amount >= 2000) {
        creditsToAdd = 11;
      }

      if (customerEmail) {
        await pool.query('UPDATE users SET credits = credits + $1 WHERE email = $2', [creditsToAdd, customerEmail]);
        console.log(`✅ Dodo Payment Verified: Added ${creditsToAdd} Credits to ${customerEmail}`);
      }
    }
    res.status(200).json({ received: true });
  } catch (err) {
    console.error('Webhook Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Manual / Demo Topup API
router.post('/user/add-credits', async (req, res) => {
  try {
    const { email, amount_credits } = req.body;
    await pool.query('UPDATE users SET credits = credits + $1 WHERE email = $2', [amount_credits, email]);
    res.json({ success: true, message: `${amount_credits} Credits added to wallet!` });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 5. Site Management APIs
router.post('/sites', async (req, res) => {
  const { email, site_name } = req.body;
  const guardKey = 'tly_guard_' + crypto.randomBytes(16).toString('hex');
  try {
    const result = await pool.query(
      'INSERT INTO sites (user_email, site_name, guard_key) VALUES ($1, $2, $3) RETURNING *',
      [email, site_name, guardKey]
    );
    res.json({ success: true, site: result.rows[0] });
  } catch (err) {
    res.json({ success: false, error: err.message });
  }
});

router.get('/sites', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM sites WHERE user_email = $1 ORDER BY id DESC', [req.query.email]);
    res.json(result.rows);
  } catch (err) {
    res.json([]);
  }
});

router.delete('/sites/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM sites WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false });
  }
});

// 6. Patch APIs
router.get('/sites/patch', async (req, res) => {
  try {
    const result = await pool.query('SELECT live_patch_code FROM sites WHERE guard_key = $1', [req.query.key]);
    res.json(result.rows[0] || { live_patch_code: '' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/sites/patch', async (req, res) => {
  const { guard_key, live_patch_code } = req.body;
  try {
    await pool.query('UPDATE sites SET live_patch_code = $1 WHERE guard_key = $2', [live_patch_code, guard_key]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. Crash Ingestion API
router.post('/ingest', async (req, res) => {
  const { guard_key, error_type, message, page_url, device_info, snapshot } = req.body;
  if (!guard_key) return res.status(400).json({ error: 'Missing guard_key' });

  try {
    const siteCheck = await pool.query('SELECT user_email FROM sites WHERE guard_key = $1', [guard_key]);
    if (siteCheck.rows.length === 0) return res.status(401).json({ error: 'Invalid guard_key' });

    const userEmail = siteCheck.rows[0].user_email;

    await pool.query(
      'UPDATE users SET free_used_today = 0, last_reset_date = CURRENT_DATE WHERE email = $1 AND last_reset_date < CURRENT_DATE',
      [userEmail]
    );

    const userRes = await pool.query('SELECT credits, free_used_today FROM users WHERE email = $1', [userEmail]);
    const user = userRes.rows[0];

    if (user.free_used_today < 5) {
      await pool.query('UPDATE users SET free_used_today = free_used_today + 1 WHERE email = $1', [userEmail]);
    } else if (user.credits >= 1) {
      await pool.query('UPDATE users SET credits = credits - 1 WHERE email = $1', [userEmail]);
    } else {
      return res.status(402).json({
        success: false,
        error: 'Daily 5 Free Trials used & 0 Credits left. Please buy 5 Credits ($12) or 11 Credits Pro Pack ($24).'
      });
    }

    await pool.query(
      'INSERT INTO error_timemachine (guard_key, error_type, message, page_url, device_info, snapshot) VALUES ($1, $2, $3, $4, $5, $6)',
      [guard_key, error_type || 'RUNTIME_ERROR', message || 'Unknown error', page_url, device_info, snapshot || {}]
    );
    res.json({ success: true, recorded: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 8. Get & Delete Crashes API
router.get('/crashes', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM error_timemachine WHERE guard_key = $1 ORDER BY id DESC', [req.query.key]);
    res.json(result.rows);
  } catch (err) {
    res.json([]);
  }
});

router.delete('/crashes/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM error_timemachine WHERE id = $1', [req.params.id]);
    res.json({ success: true, message: 'Crash snapshot deleted' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 9. Self-Healing AI Patch Generator
router.post('/ai-heal/:id', async (req, res) => {
  try {
    const crashRes = await pool.query('SELECT * FROM error_timemachine WHERE id = $1', [req.params.id]);
    if (crashRes.rows.length === 0) return res.status(404).json({ error: 'Crash not found' });
    const crash = crashRes.rows[0];
    const safeMsg = (crash.message || 'Runtime Error').slice(0, 25);

    const generatedPatch = `// TOLIYO Auto-Heal Patch for [${crash.error_type}]\nwindow.addEventListener('error', function(e) {\n  if (e.message && e.message.includes('${safeMsg}')) {\n    e.preventDefault();\n    console.warn('🛡️ TOLIYO GUARD: Error Intercepted & Self-Healed!');\n  }\n});`;

    await pool.query('UPDATE error_timemachine SET ai_fix = $1, status = $2 WHERE id = $3', [generatedPatch, 'HEAL_READY', crash.id]);
    res.json({ success: true, ai_fix: generatedPatch });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
        

const { Pool } = require('pg');
require('dotenv').config();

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
        credits INT DEFAULT 0,
        free_used_today INT DEFAULT 0,
        last_reset_date DATE DEFAULT CURRENT_DATE,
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
    await pool.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS credits INT DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS free_used_today INT DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_reset_date DATE DEFAULT CURRENT_DATE;
    `);
    console.log('TOLIYO Self-Healing Guard Engine & Billing DB Ready!');
  } catch (err) {
    console.error('DB Init Error:', err);
  }
}

module.exports = { pool, initDB };

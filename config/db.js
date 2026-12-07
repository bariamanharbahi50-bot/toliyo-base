const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const initDB = async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) DEFAULT '',
        credits INT DEFAULT 0,
        free_trials INT DEFAULT 5,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE users ADD COLUMN IF NOT EXISTS password VARCHAR(255) DEFAULT '';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS credits INT DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS free_trials INT DEFAULT 5;

      CREATE TABLE IF NOT EXISTS sites (
        id SERIAL PRIMARY KEY,
        user_email VARCHAR(255) NOT NULL,
        site_name VARCHAR(255) NOT NULL,
        guard_key VARCHAR(100) UNIQUE NOT NULL,
        live_patch_code TEXT DEFAULT '',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE sites ADD COLUMN IF NOT EXISTS user_email VARCHAR(255) DEFAULT '';
      ALTER TABLE sites ADD COLUMN IF NOT EXISTS live_patch_code TEXT DEFAULT '';

      CREATE TABLE IF NOT EXISTS crashes (
        id SERIAL PRIMARY KEY,
        guard_key VARCHAR(100) NOT NULL,
        error_type VARCHAR(100),
        message TEXT,
        page_url TEXT,
        status VARCHAR(50) DEFAULT 'UNRESOLVED',
        ai_patch TEXT DEFAULT '',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log("✅ TOLIYO GUARD Database Ready & Columns Updated");
  } catch (err) {
    console.error("❌ DB Init Error:", err.message);
  }
};

module.exports = { pool, initDB };

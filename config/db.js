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
        credits INT DEFAULT 5,
        free_trials INT DEFAULT 5,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS sites (
        id SERIAL PRIMARY KEY,
        user_email VARCHAR(255),
        site_name VARCHAR(255) NOT NULL,
        guard_key VARCHAR(100) UNIQUE NOT NULL,
        live_patch_code TEXT DEFAULT '',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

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
    console.log("✅ Database tables initialized");
  } catch (err) {
    console.error("❌ DB Init Error:", err.message);
  }
};

module.exports = { pool, initDB };

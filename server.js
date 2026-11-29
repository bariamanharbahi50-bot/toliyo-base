const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

// अस्थायी डेटाबेस (अगले कदम में हम इसे PostgreSQL से जोड़ेंगे)
const users = [];
const projects = [];
const appData = {}; // { apiKey: [ { id, ...data } ] }

// 1. होमपेज (TOLIYO लैंडिंग पेज + डैशबोर्ड लिंक)
app.get('/', (req, res) => {
  res.send(`
  <!DOCTYPE html>
  <html lang="hi">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>TOLIYO - Apna Base, Apna Host</title>
    <style>
      body { margin: 0; padding: 30px 20px; background: #0b0e14; color: #fff; font-family: sans-serif; text-align: center; }
      .logo { font-size: 42px; font-weight: bold; color: #f5b041; letter-spacing: 3px; margin-top: 10px; }
      .tag { color: #a0aab5; font-size: 16px; margin: 10px 0 30px; }
      .btn { display: inline-block; padding: 14px 28px; margin: 10px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px; }
      .btn-gold { background: #f5b041; color: #0b0e14; }
      .btn-outline { border: 1px solid #f5b041; color: #f5b041; }
      .footer { margin-top: 50px; font-size: 13px; color: #6c7a89; }
    </style>
  </head>
  <body>
    <div class="logo">TOLIYO</div>
    <div class="tag">Apna Base, Apna Host • Made in Gujarat, For All India</div>
    <a href="/dashboard" class="btn btn-gold">Developer Console / Login →</a>
    <a href="/status" class="btn btn-outline">Check Live Status</a>
    <div class="footer">Serverless Database & API Platform for Indian Developers</div>
  </body>
  </html>
  `);
});

// सर्वर स्टेटस चेक
app.get('/status', (req, res) => {
  res.json({ status: 'LIVE', platform: 'TOLIYO BaaS', users: users.length, projects: projects.length });
});

// 2. डेवलपर डैशबोर्ड (Login + Signup + API Key Generator UI)
app.get('/dashboard', (req, res) => {
  res.send(`
  <!DOCTYPE html>
  <html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>TOLIYO Console</title>
    <style>
      body { margin: 0; padding: 20px; background: #0b0e14; color: #fff; font-family: sans-serif; }
      .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #1f2937; padding-bottom: 15px; }
      .brand { color: #f5b041; font-size: 24px; font-weight: bold; text-decoration: none; }
      .card { background: #151b26; border: 1px solid #263042; border-radius: 10px; padding: 20px; margin-top: 20px; }
      input { width: 100%; padding: 12px; margin: 8px 0 15px; border-radius: 6px; border: 1px solid #374151; background: #0b0e14; color: #fff; box-sizing: border-box; font-size: 15px; }
      button { width: 100%; padding: 12px; background: #f5b041; color: #0b0e14; border: none; border-radius: 6px; font-weight: bold; font-size: 16px; cursor: pointer; }
      .btn-sec { background: #263042; color: #fff; margin-top: 10px; }
      .proj-item { background: #0b0e14; padding: 15px; border-radius: 8px; margin-top: 12px; border-left: 4px solid #f5b041; }
      .key-box { background: #1f2937; padding: 8px; border-radius: 4px; font-family: monospace; font-size: 13px; word-break: break-all; margin: 8px 0; color: #4ade80; }
      .hidden { display: none; }
    </style>
  </head>
  <body>
    <div class="header">
      <a href="/" class="brand">TOLIYO</a>
      <button id="logoutBtn" class="hidden" style="width:auto; padding:8px 14px; font-size:13px;" onclick="logout()">Logout</button>
    </div>

    <!-- Login / Signup Box -->
    <div id="authSection" class="card">
      <h3 style="margin-top:0; color:#f5b041;">Developer Login / Signup</h3>
      <input type="email" id="email" placeholder="Enter your email" />
      <input type="password" id="password" placeholder="Create or enter password" />
      <button onclick="auth('login')">Login</button>
      <button class="btn-sec" onclick="auth('signup')">Create New Account</button>
      <p id="authMsg" style="color:#f87171; font-size:14px;"></p>
    </div>

    <!-- Main Dashboard -->
    <div id="dashSection" class="hidden">
      <div class="card">
        <h3 style="margin-top:0; color:#f5b041;">+ Create New Project</h3>
        <input type="text" id="projName" placeholder="Project Name (e.g. Local Post App)" />
        <button onclick="createProject()">Generate API Key</button>
      </div>

      <div class="card">
        <h3 style="margin-top:0;">Your Active Projects</h3>
        <div id="projList">Loading...</div>
      </div>

      <div class="card">
        <h4 style="margin-top:0; color:#f5b041;">How to Connect Your App:</h4>
        <div class="key-box" style="color:#e5e7eb;">
          POST /api/v1/data<br>
          Header: x-api-key: YOUR_API_KEY<br>
          Body: {"title": "Hello Toliyo"}
        </div>
      </div>
    </div>

    <script>
      let currentUser = localStorage.getItem('toliyo_user');
      if (currentUser) showDashboard();

      async function auth(type) {
        const email = document.getElementById('email').value;
        const password = document.getElementById('password').value;
        const res = await fetch('/api/' + type, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        if (data.success) {
          localStorage.setItem('toliyo_user', email);
          currentUser = email;
          showDashboard();
        } else {
          document.getElementById('authMsg').innerText = data.message;
        }
      }

      function showDashboard() {
        document.getElementById('authSection').classList.add('hidden');
        document.getElementById('dashSection').classList.remove('hidden');
        document.getElementById('logoutBtn').classList.remove('hidden');
        loadProjects();
      }

      function logout() {
        localStorage.removeItem('toliyo_user');
        location.reload();
      }

      async function createProject() {
        const name = document.getElementById('projName').value;
        if (!name) return alert('Project name likhein!');
        await fetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: currentUser, name })
        });
        document.getElementById('projName').value = '';
        loadProjects();
      }

      async function loadProjects() {
        const res = await fetch('/api/projects?email=' + currentUser);
        const list = await res.json();
        const container = document.getElementById('projList');
        if (list.length === 0) {
          container.innerHTML = '<p style="color:#9ca3af;">Abhi koi project nahi hai. Upar se banayein!</p>';
          return;
        }
        container.innerHTML = list.map(p => \`
          <div class="proj-item">
            <strong>\${p.name}</strong>
            <div class="key-box">\${p.apiKey}</div>
            <button style="padding:6px 12px; font-size:13px; width:auto;" onclick="navigator.clipboard.writeText('\${p.apiKey}'); alert('API Key Copied!')">Copy Key</button>
          </div>
        \`).join('');
      }
    </script>
  </body>
  </html>
  `);
});

// 3. Backend Auth & Project APIs
app.post('/api/signup', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.json({ success: false, message: 'Email aur Password dono zaroori hain' });
  if (users.find(u => u.email === email)) return res.json({ success: false, message: 'Ye email pehle se registered hai' });
  users.push({ email, password });
  res.json({ success: true });
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  const user = users.find(u => u.email === email && u.password === password);
  if (!user) return res.json({ success: false, message: 'Galat email ya password' });
  res.json({ success: true });
});

app.post('/api/projects', (req, res) => {
  const { email, name } = req.body;
  const apiKey = 'tly_live_' + crypto.randomBytes(16).toString('hex');
  const project = { id: Date.now(), email, name, apiKey };
  projects.push(project);
  appData[apiKey] = [];
  res.json({ success: true, project });
});

app.get('/api/projects', (req, res) => {
  const userProjects = projects.filter(p => p.email === req.query.email);
  res.json(userProjects);
});

// 4. असली BaaS Data API (जिससे दूसरे डेवलपर्स की ऐप्स जुड़ेंगी)
app.post('/api/v1/data', (req, res) => {
  const apiKey = req.headers['x-api-key'];
  if (!apiKey || !appData[apiKey]) return res.status(401).json({ error: 'Invalid API Key' });
  const record = { id: Date.now(), ...req.body };
  appData[apiKey].push(record);
  res.json({ success: true, data: record });
});

app.get('/api/v1/data', (req, res) => {
  const apiKey = req.headers['x-api-key'];
  if (!apiKey || !appData[apiKey]) return res.status(401).json({ error: 'Invalid API Key' });
  res.json({ success: true, count: appData[apiKey].length, records: appData[apiKey] });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('TOLIYO Server running on port ' + PORT));
         

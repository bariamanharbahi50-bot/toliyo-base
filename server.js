const express = require('express');
const cors = require('cors');
const app = express();
app.use(cors());
app.use(express.json());

app.get('/', (req, res) => {
  res.send(`
  <html><head><meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
  body{margin:0;font-family:Arial;background:#0f0f0f;color:white;text-align:center}
  .box{padding:40px 20px}
  h1{font-size:50px;color:#ffcc00;margin:10px}
  p{color:#ccc;font-size:18px}
  .btn{display:block;background:#ffcc00;color:black;padding:15px;margin:15px;border-radius:12px;font-weight:bold;text-decoration:none;font-size:18px}
  .btn2{background:white}
  .card{background:#1e1e1e;padding:15px;margin:15px;border-radius:12px;text-align:left}
  </style></head>
  <body><div class="box">
  <div style="font-size:60px">🚀</div>
  <h1>TOLIYO</h1>
  <p>Apna Base, Apna Host<br>Abhishek Bhai Ka Apna Platform</p>
  <a class="btn" href="/api/status">🔥 Live Status Dekho</a>
  <a class="btn btn2" href="#">▶️ App Jaldi Aa Raha Hai</a>
  <div class="card">✅ <b>Fast Hosting</b><br>Apna Server, Apni Speed</div>
  <div class="card">✅ <b>100% Apna</b><br>Koi Dusre Ka Sahara Nahi</div>
  <div class="card">✅ <b>Made in Ahmedabad</b><br>Gujarat Se Pure India Ke Liye</div>
  <p style="font-size:13px;color:#888">© 2026 Toliyo - Made by Abhishek Bhai</p>
  </div></body></html>
  `);
});

app.get('/api/status', (req, res) => {
  res.json({ status: 'online', host: 'Toliyo Host', message: 'Abhishek Bhai ka Server Live Hai' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Running on ${PORT}`));

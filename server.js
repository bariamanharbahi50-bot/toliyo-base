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
  p{color:#ccc;font-size:18px;line-height:1.5}
  .btn{display:block;background:#ffcc00;color:black;padding:15px;margin:15px;border-radius:12px;font-weight:bold;text-decoration:none;font-size:18px}
  .btn2{background:white}
  .card{background:#1e1e1e;padding:15px;margin:15px;border-radius:12px;text-align:left}
  .lang{margin-top:20px}
  .lang button{padding:10px 20px;border-radius:20px;border:none;font-weight:bold;margin:5px}
  .active{background:#ffcc00}
  </style></head>
  <body><div class="box">
  <div style="font-size:60px">🚀</div>
  <h1>TOLIYO</h1>
  <div class="lang">
    <button id="b-en" class="active" onclick="show('en')">English</button>
    <button id="b-hi" onclick="show('hi')">हिंदी</button>
  </div>
  <div id="en">
    <p>Apna Base, Apna Host<br>M.A. Baria's Own Platform</p>
    <a class="btn" href="/api/status">🔥 Check Live Status</a>
    <a class="btn btn2" href="#">▶️ App Coming Soon</a>
    <div class="card">✅ <b>Fast Hosting</b><br>Apna Server, Apni Speed</div>
    <div class="card">✅ <b>100% Apna</b><br>No Need For Others</div>
    <div class="card">✅ <b>Made in Ahmedabad</b><br>From Gujarat, For All India</div>
  </div>
  <div id="hi" style="display:none">
    <p>अपना बेस, अपना होस्ट<br>M.A. बारिया का अपना प्लेटफॉर्म</p>
    <a class="btn" href="/api/status">🔥 लाइव स्टेटस देखो</a>
    <a class="btn btn2" href="#">▶️ ऐप जल्दी आ रहा है</a>
    <div class="card">✅ <b>फास्ट होस्टिंग</b><br>अपना सर्वर, अपनी स्पीड</div>
    <div class="card">✅ <b>100% अपना</b><br>किसी और का सहारा नहीं</div>
    <div class="card">✅ <b>अहमदाबाद में बना</b><br>गुजरात से पूरे इंडिया के लिए</div>
  </div>
  <p style="font-size:13px;color:#888">© 2026 Toliyo - Made by M.A. Baria</p>
  </div>
  <script>
  function show(l){
    document.getElementById('en').style.display = l=='en' ? 'block' : 'none';
    document.getElementById('hi').style.display = l=='hi' ? 'block' : 'none';
    document.getElementById('b-en').className = l=='en' ? 'active' : '';
    document.getElementById('b-hi').className = l=='hi' ? 'active' : '';
  }
  </script>
  </body></html>
  `);
});

app.get('/api/status', (req, res) => {
  res.json({ status: 'online', host: 'Toliyo Host', message: 'M.A. Baria ka Server Live Hai' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Running on ' + PORT));

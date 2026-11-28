const express = require('express');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json());

app.get('/', (req, res) => {
  res.send('Toliyo Host Chal Raha Hai 🚀 - Apna Base, Apna Host');
});

app.get('/api/status', (req, res) => {
  res.json({ 
    status: 'online',
    host: 'Toliyo Host',
    message: 'Abhishek Bhai ka Server Live Hai'
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Toliyo Host Running on ${PORT}`);
});

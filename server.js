const express = require('express');
const path = require('path');
const app = express();
const PORT = process.env.PORT || 8080;

// Desativar header de tecnologia por segurança
app.disable('x-powered-by');

// Servir os ficheiros estáticos da pasta public
app.use(express.static(path.join(__dirname, 'public')));

// Rota de Health Check para Docker/Cloud Run
app.get('/healthz', (req, res) => {
  res.status(200).send('OK');
});

// Fallback compatível com Express 5 para as rotas do frontend
app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Servidor seguro rodando em http://localhost:${PORT}`);
});
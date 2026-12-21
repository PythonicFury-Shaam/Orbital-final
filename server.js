const path = require('node:path');
const express = require('express');
const ommHandler = require('./orbital-debris-site/api/omm.js');
const tleHandler = require('./orbital-debris-site/api/tle.js');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const STATIC_DIR = path.join(__dirname, 'orbital-debris-site');

app.disable('x-powered-by');

app.all('/api/omm', (req, res) => ommHandler(req, res));
app.all('/api/tle', (req, res) => tleHandler(req, res));
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((req, res, next) => {
  if (req.path === '/package.json' || req.path === '/README.md') {
    res.status(404).end('Not found');
    return;
  }
  next();
});

for (const route of ['visualiser', 'traffic-analysis', 'trajectory-lab']) {
  app.get([`/${route}`, `/${route}/`], (_req, res) => {
    res.sendFile(path.join(STATIC_DIR, route, 'index.html'));
  });
}

for (const assetPrefix of ['/assets/frames', '/assets/textures', '/assets/vendor']) {
  app.use(assetPrefix, express.static(path.join(STATIC_DIR, assetPrefix), {
    dotfiles: 'deny',
    maxAge: '1d',
    immutable: true
  }));
}

app.use(express.static(STATIC_DIR, { dotfiles: 'deny', index: ['index.html'] }));

app.listen(PORT, HOST, () => {
  console.log(`ORBITAL server listening on http://${HOST}:${PORT}`);
});

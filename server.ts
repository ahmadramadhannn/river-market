import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { getRequestListener } from '@hono/node-server';
import { createApiApp } from './server/api';
import { RiverMarketDB } from './server/db';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(path.resolve('dist/index.html'));

async function startServer() {
  const db = new RiverMarketDB();
  const api = createApiApp(db);
  const honoListener = getRequestListener(api.fetch);

  const app = express();

  // Mount Hono API under /api (preserve original path stripping /api prefix for Hono routes)
  app.use('/api', (req, res) => {
    const originalUrl = req.url;
    // Strip mount prefix so Hono sees /state, /sale, etc.
    req.url = originalUrl === '' ? '/' : originalUrl;
    honoListener(req, res);
  });

  if (!isProd || process.env.VITE_DEV === '1') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`River Market running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

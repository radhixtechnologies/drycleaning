import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDb } from './db.js';
import { createAuthRouter } from './routes/auth.js';
import { createStoreRouter } from './routes/store.js';
import { createWorkshopRouter } from './routes/workshop.js';
import { createAdminRouter } from './routes/admin.js';

export function createApp(dbPath) {
  const db = createDb(dbPath);
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  const isServerless = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
  const uploadsDir = isServerless
    ? path.resolve('/tmp', 'uploads')
    : path.resolve(process.cwd(), 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  app.use('/uploads', express.static(uploadsDir));

  // Persistent photo handler for both /api/uploads/:fileName (Netlify/cloud-safe) and /uploads/:fileName fallback
  const serveUploadedPhoto = (req, res, next) => {
    const safeName = path.basename(String(req.params.fileName || ''));
    if (!safeName || safeName !== String(req.params.fileName || '')) {
      return res.status(400).end();
    }
    const diskPath = path.join(uploadsDir, safeName);
    if (fs.existsSync(diskPath)) {
      return res.sendFile(diskPath);
    }
    const row = db
      .prepare('SELECT mime_type, data_base64 FROM uploaded_photos WHERE file_name = ?')
      .get(safeName);
    if (!row) return next();
    const buf = Buffer.from(row.data_base64, 'base64');
    res.setHeader('Content-Type', row.mime_type || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(buf);
  };
  app.get('/api/uploads/:fileName', serveUploadedPhoto);
  app.get('/uploads/:fileName', serveUploadedPhoto);

  const publicDir = path.resolve(process.cwd(), 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, brand: 'Superdrycleaners Studio' });
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/store', createStoreRouter(db));
  app.use('/api/workshop', createWorkshopRouter(db));
  app.use('/api/admin', createAdminRouter(db));

  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return { app, db };
}

const __filename = import.meta.url ? fileURLToPath(import.meta.url) : '';
const isMain = Boolean(__filename && process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename));
if (isMain) {
  const port = Number(process.env.PORT || 3000);
  const { app } = createApp();
  app.listen(port, () => {
    console.log(`Superdrycleaners server running on http://localhost:${port}`);
  });
}

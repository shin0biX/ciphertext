import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createPadStore, normalizeSlug, StorageError } from './storage.js';

function isNonEmptyString(val, maxLen = 2_000_000) {
  return typeof val === 'string' && val.length > 0 && val.length <= maxLen;
}

function validateEncryptedBody(body, requireNewVerifier = false) {
  if (!body || typeof body !== 'object') {
    return 'Request body must be a JSON object.';
  }
  if (!isNonEmptyString(body.salt, 256)) return 'Invalid salt.';
  if (!isNonEmptyString(body.iv, 256)) return 'Invalid IV.';
  if (!isNonEmptyString(body.ciphertext, 2_000_000)) return 'Invalid or oversized ciphertext.';
  if (!isNonEmptyString(body.verifier, 512)) return 'Invalid verifier.';
  if (requireNewVerifier && body.newVerifier !== undefined && !isNonEmptyString(body.newVerifier, 512)) {
    return 'Invalid newVerifier.';
  }
  return null;
}

export function createApp({
  dbPath = process.env.DB_PATH || path.join(process.cwd(), 'data', 'cipherpad.db'),
  distDir = path.join(process.cwd(), 'dist'),
  enableRateLimit = process.env.NODE_ENV === 'production',
} = {}) {
  const app = express();
  const store = createPadStore(dbPath);

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  if (enableRateLimit) {
    const readLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 180,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' },
    });
    const writeLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 45,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'RATE_LIMITED', message: 'Too many write requests. Please slow down.' },
    });
    app.use('/api', readLimiter);
    app.post('/api/pads/:slug', writeLimiter);
    app.put('/api/pads/:slug', writeLimiter);
    app.delete('/api/pads/:slug', writeLimiter);
  }

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'cipherpad' });
  });

  app.get('/api/pads/:slug/exists', (req, res) => {
    const slug = normalizeSlug(req.params.slug);
    if (!slug) {
      return res.status(400).json({
        error: 'INVALID_SLUG',
        message: 'Pad URL must be 1-64 characters (a-z, 0-9, -, _, .) and start with a letter or number.',
      });
    }
    return res.json({ slug, exists: store.exists(slug) });
  });

  app.get('/api/pads/:slug', (req, res) => {
    const slug = normalizeSlug(req.params.slug);
    if (!slug) {
      return res.status(400).json({
        error: 'INVALID_SLUG',
        message: 'Pad URL must be 1-64 characters (a-z, 0-9, -, _, .) and start with a letter or number.',
      });
    }
    const pad = store.get(slug);
    if (!pad) {
      return res.json({ slug, exists: false });
    }
    return res.json({ exists: true, ...pad });
  });

  app.post('/api/pads/:slug', (req, res, next) => {
    try {
      const slug = normalizeSlug(req.params.slug);
      if (!slug) {
        return res.status(400).json({
          error: 'INVALID_SLUG',
          message: 'Pad URL must be 1-64 characters (a-z, 0-9, -, _, .) and start with a letter or number.',
        });
      }
      const errMsg = validateEncryptedBody(req.body);
      if (errMsg) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: errMsg });
      }
      const created = store.create({
        slug,
        salt: req.body.salt,
        iv: req.body.iv,
        ciphertext: req.body.ciphertext,
        verifier: req.body.verifier,
      });
      return res.status(201).json(created);
    } catch (err) {
      return next(err);
    }
  });

  app.put('/api/pads/:slug', (req, res, next) => {
    try {
      const slug = normalizeSlug(req.params.slug);
      if (!slug) {
        return res.status(400).json({
          error: 'INVALID_SLUG',
          message: 'Invalid pad URL.',
        });
      }
      const errMsg = validateEncryptedBody(req.body, true);
      if (errMsg) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: errMsg });
      }
      if (!Number.isInteger(req.body.expectedVersion) || req.body.expectedVersion < 1) {
        return res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'expectedVersion is required for updates.',
        });
      }
      const expectedVersion = req.body.expectedVersion;
      const updated = store.update({
        slug,
        salt: req.body.salt,
        iv: req.body.iv,
        ciphertext: req.body.ciphertext,
        verifier: req.body.verifier,
        expectedVersion,
        newVerifier: req.body.newVerifier,
      });
      return res.json(updated);
    } catch (err) {
      return next(err);
    }
  });

  app.delete('/api/pads/:slug', (req, res, next) => {
    try {
      const slug = normalizeSlug(req.params.slug);
      if (!slug) {
        return res.status(400).json({ error: 'INVALID_SLUG', message: 'Invalid pad URL.' });
      }
      const verifier = req.get('X-Pad-Verifier') || req.body?.verifier;
      if (!isNonEmptyString(verifier, 512)) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Missing verifier.' });
      }
      const result = store.remove({ slug, verifier });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND', message: 'API route not found.' });
  });

  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile('index.html', { root: distDir });
    });
  }

  app.use((err, _req, res, _next) => {
    if (err instanceof StorageError) {
      return res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
        ...err.details,
      });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({
        error: 'PAYLOAD_TOO_LARGE',
        message: 'Encrypted pad exceeds the 2 MB limit.',
      });
    }
    console.error(err);
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Unexpected server error.' });
  });

  app.locals.store = store;
  return app;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3001);
  const app = createApp();
  const server = app.listen(port, () => {
    console.log(`CipherPad server listening on http://localhost:${port}`);
  });
  const shutdown = () => {
    app.locals.store.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

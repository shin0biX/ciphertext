import express from 'express';
import { rateLimit } from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createPadStore, normalizeSlug, StorageError } from './storage.js';
import {
  AiConfigError,
  authorizeOpenCodeAccess,
  fetchAiModels,
  getAiStatus,
  readOpenCodeAccessPasswords,
  readSystemOpenCodeGoKey,
  runAiChat,
} from './ai.js';

const BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;
const SHARE_ID_REGEX = /^[a-f0-9]{32}$/;

class SqliteRateLimitStore {
  constructor(store, prefix) {
    this.store = store;
    this.prefix = prefix;
    this.windowMs = 60_000;
  }

  init(options) {
    this.windowMs = options.windowMs;
  }

  async increment(key) {
    return this.store.incrementRateLimit(`${this.prefix}:${key}`, this.windowMs);
  }

  async decrement(key) {
    this.store.decrementRateLimit(`${this.prefix}:${key}`);
  }

  async resetKey(key) {
    this.store.resetRateLimit(`${this.prefix}:${key}`);
  }
}

function isNonEmptyString(val, maxLen = 2_000_000) {
  return typeof val === 'string' && val.length > 0 && val.length <= maxLen;
}

function isBase64Bytes(val, byteLen = null, maxLen = 2_000_000) {
  if (!isNonEmptyString(val, maxLen) || val.length % 4 !== 0 || !BASE64_REGEX.test(val)) {
    return false;
  }
  const bytes = Buffer.from(val, 'base64');
  return bytes.length > 0 && (byteLen === null || bytes.length === byteLen);
}

function validateEncryptedBody(body, requireNewVerifier = false) {
  if (!body || typeof body !== 'object') {
    return 'Request body must be a JSON object.';
  }
  if (!isBase64Bytes(body.salt, 16, 256)) return 'Invalid salt.';
  if (!isBase64Bytes(body.iv, 12, 256)) return 'Invalid IV.';
  if (!isBase64Bytes(body.ciphertext, null, 2_000_000)) {
    return 'Invalid or oversized ciphertext.';
  }
  if (!isBase64Bytes(body.verifier, 32, 512)) return 'Invalid verifier.';
  if (
    requireNewVerifier &&
    body.newVerifier !== undefined &&
    !isBase64Bytes(body.newVerifier, 32, 512)
  ) {
    return 'Invalid newVerifier.';
  }
  return null;
}

export function createApp({
  dbPath = process.env.DB_PATH || path.join(process.cwd(), 'data', 'cipherpad.db'),
  distDir = path.join(process.cwd(), 'dist'),
  enableRateLimit = process.env.NODE_ENV === 'production',
  trustProxy = process.env.TRUST_PROXY === '1',
  aiFetch = fetch,
  aiEnv = process.env,
  aiSystemKeyLoader = readSystemOpenCodeGoKey,
  aiPasswordLoader = readOpenCodeAccessPasswords,
} = {}) {
  const app = express();
  const store = createPadStore(dbPath);

  // Only trust X-Forwarded-For when the app really runs behind a reverse proxy.
  if (trustProxy) {
    app.set('trust proxy', 1);
  }
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    );
    next();
  });

  // Encrypted pads and API responses must never be cached by browsers or proxies.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  if (enableRateLimit) {
    const readLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 180,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      store: new SqliteRateLimitStore(store, 'read'),
      message: { error: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' },
    });
    const writeLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 45,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      store: new SqliteRateLimitStore(store, 'write'),
      message: { error: 'RATE_LIMITED', message: 'Too many write requests. Please slow down.' },
    });
    const aiLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 25,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      store: new SqliteRateLimitStore(store, 'ai'),
      message: { error: 'RATE_LIMITED', message: 'Too many AI requests. Please wait a moment.' },
    });
    const authorizeLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 10,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      store: new SqliteRateLimitStore(store, 'authorize'),
      message: { error: 'RATE_LIMITED', message: 'Too many access attempts. Please wait before trying again.' },
    });
    // Failed password checks on chat/models count toward the same 15-minute budget.
    const failedAuthLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 10,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      skipSuccessfulRequests: true,
      store: new SqliteRateLimitStore(store, 'authfail'),
      message: { error: 'RATE_LIMITED', message: 'Too many access attempts. Please wait before trying again.' },
    });
    app.use('/api', readLimiter);
    app.post('/api/pads/:slug', writeLimiter);
    app.put('/api/pads/:slug', writeLimiter);
    app.delete('/api/pads/:slug', writeLimiter);
    app.post('/api/ai/chat', aiLimiter, failedAuthLimiter);
    app.post('/api/ai/models', aiLimiter, failedAuthLimiter);
    app.post('/api/ai/authorize', authorizeLimiter);
    app.post('/api/shares', writeLimiter);
    app.delete('/api/shares/:id', writeLimiter);
  }

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'cipherpad' });
  });

  app.get('/api/ai/status', (_req, res) => {
    res.json(
      getAiStatus(aiEnv, {
        systemKeyLoader: aiSystemKeyLoader,
        passwordLoader: aiPasswordLoader,
      })
    );
  });

  app.post('/api/ai/authorize', (req, res, next) => {
    try {
      return res.json(
        authorizeOpenCodeAccess(req.body, {
          env: aiEnv,
          systemKeyLoader: aiSystemKeyLoader,
          passwordLoader: aiPasswordLoader,
        })
      );
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/ai/models', async (req, res, next) => {
    try {
      const result = await fetchAiModels(req.body, {
        env: aiEnv,
        fetchImpl: aiFetch,
        systemKeyLoader: aiSystemKeyLoader,
        passwordLoader: aiPasswordLoader,
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/ai/chat', async (req, res, next) => {
    try {
      const result = await runAiChat(req.body, {
        env: aiEnv,
        fetchImpl: aiFetch,
        systemKeyLoader: aiSystemKeyLoader,
        passwordLoader: aiPasswordLoader,
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/shares', (req, res, next) => {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object') {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Request body must be a JSON object.' });
      }
      if (typeof body.id !== 'string' || !SHARE_ID_REGEX.test(body.id)) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid share id.' });
      }
      const saltOk =
        body.salt === '' || (typeof body.salt === 'string' && isBase64Bytes(body.salt, 16, 256));
      if (!saltOk) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid salt.' });
      }
      if (!isBase64Bytes(body.iv, 12, 256)) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid IV.' });
      }
      if (!isBase64Bytes(body.ciphertext, null, 1_500_000)) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid or oversized ciphertext.' });
      }
      if (!isBase64Bytes(body.deleteToken, 32, 512)) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid delete token.' });
      }
      const share = store.createShare({
        id: body.id,
        salt: body.salt,
        iv: body.iv,
        ciphertext: body.ciphertext,
        deleteToken: body.deleteToken,
      });
      return res.status(201).json(share);
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/shares/:id', (req, res) => {
    const id = req.params.id;
    if (typeof id !== 'string' || !SHARE_ID_REGEX.test(id)) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid share id.' });
    }
    const share = store.getShare(id);
    if (!share) {
      return res.status(404).json({ error: 'SHARE_NOT_FOUND', message: 'This shared note was not found.' });
    }
    return res.json(share);
  });

  app.delete('/api/shares/:id', (req, res, next) => {
    try {
      const id = req.params.id;
      if (typeof id !== 'string' || !SHARE_ID_REGEX.test(id)) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid share id.' });
      }
      const deleteToken = req.get('X-Share-Delete-Token');
      if (!isBase64Bytes(deleteToken, 32, 512)) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Missing delete token.' });
      }
      const result = store.deleteShare({ id, deleteToken });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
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
      const verifier = req.get('X-Pad-Verifier');
      if (!isBase64Bytes(verifier, 32, 512)) {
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
    if (err instanceof AiConfigError) {
      return res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
      });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({
        error: 'PAYLOAD_TOO_LARGE',
        message: 'Encrypted pad exceeds the 2 MB limit.',
      });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'INVALID_JSON', message: 'Request body is not valid JSON.' });
    }
    console.error(err);
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Unexpected server error.' });
  });

  app.locals.store = store;
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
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

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SLUG_REGEX = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const RESERVED_SLUGS = new Set(['api', 'assets', 'health', 'favicon.ico', 'index.html', 'robots.txt']);
export const SHARE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function normalizeSlug(rawSlug) {
  if (typeof rawSlug !== 'string') return null;
  const slug = rawSlug.trim().toLowerCase();
  if (!SLUG_REGEX.test(slug) || RESERVED_SLUGS.has(slug)) {
    return null;
  }
  return slug;
}

function hashSecret(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function timingSafeHexEqual(a, b) {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function chmodDatabaseFiles(dbPath) {
  if (dbPath === ':memory:') return;
  // Keep the database and its WAL sidecar files readable only by the server user.
  for (const file of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
    try {
      if (fs.existsSync(file)) fs.chmodSync(file, 0o600);
    } catch {
      // Ignore chmod errors on filesystems that do not support it.
    }
  }
}

export class StorageError extends Error {
  constructor(code, message, statusCode, details = {}) {
    super(message);
    this.name = 'StorageError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function createPadStore(dbPath = path.join(process.cwd(), 'data', 'cipherpad.db')) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    chmodDatabaseFiles(dbPath);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS shares (
      id TEXT PRIMARY KEY,
      salt TEXT NOT NULL,
      iv TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER,
      delete_token_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS pads (
      slug TEXT PRIMARY KEY,
      salt TEXT NOT NULL,
      iv TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      verifier_hash TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rate_limits (
      key TEXT PRIMARY KEY,
      hits INTEGER NOT NULL,
      reset_at INTEGER NOT NULL
    );
  `);

  // Migrate share tables created before expiry/revoke support.
  const shareColumns = new Set(
    db.prepare('PRAGMA table_info(shares)').all().map((col) => col.name)
  );
  if (!shareColumns.has('expires_at')) {
    db.exec('ALTER TABLE shares ADD COLUMN expires_at INTEGER');
  }
  if (!shareColumns.has('delete_token_hash')) {
    db.exec('ALTER TABLE shares ADD COLUMN delete_token_hash TEXT');
  }
  {
    const now = Date.now();
    db.prepare(
      'UPDATE shares SET expires_at = created_at + ? WHERE expires_at IS NULL'
    ).run(SHARE_TTL_MS);
    db.prepare('DELETE FROM shares WHERE expires_at IS NOT NULL AND expires_at <= ?').run(now);
  }
  if (dbPath !== ':memory:') chmodDatabaseFiles(dbPath);

  const stmtExists = db.prepare('SELECT 1 AS found FROM pads WHERE slug = ?');
  const stmtGet = db.prepare(
    'SELECT slug, salt, iv, ciphertext, version, created_at, updated_at FROM pads WHERE slug = ?'
  );
  const stmtGetWithVerifier = db.prepare(
    'SELECT slug, verifier_hash, version FROM pads WHERE slug = ?'
  );
  const stmtInsert = db.prepare(`
    INSERT INTO pads (slug, salt, iv, ciphertext, verifier_hash, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?)
  `);
  const stmtUpdate = db.prepare(`
    UPDATE pads
    SET salt = ?, iv = ?, ciphertext = ?, verifier_hash = ?, version = ?, updated_at = ?
    WHERE slug = ? AND version = ?
  `);
  const stmtDelete = db.prepare('DELETE FROM pads WHERE slug = ?');
  const stmtInsertShare = db.prepare(
    'INSERT INTO shares (id, salt, iv, ciphertext, created_at, expires_at, delete_token_hash) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const stmtGetShare = db.prepare(
    'SELECT id, salt, iv, ciphertext, created_at, expires_at, delete_token_hash FROM shares WHERE id = ? AND expires_at IS NOT NULL AND expires_at > ?'
  );
  const stmtDeleteShare = db.prepare('DELETE FROM shares WHERE id = ?');
  const stmtPruneShares = db.prepare(
    'DELETE FROM shares WHERE expires_at IS NOT NULL AND expires_at <= ?'
  );
  const stmtGetRateLimit = db.prepare('SELECT hits, reset_at FROM rate_limits WHERE key = ?');
  const stmtUpsertRateLimit = db.prepare(
    'INSERT INTO rate_limits (key, hits, reset_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET hits = excluded.hits, reset_at = excluded.reset_at'
  );
  const stmtIncrementRateLimit = db.prepare('UPDATE rate_limits SET hits = hits + 1 WHERE key = ?');
  const stmtDecrementRateLimit = db.prepare(
    'UPDATE rate_limits SET hits = MAX(0, hits - 1) WHERE key = ?'
  );
  const stmtResetRateLimit = db.prepare('DELETE FROM rate_limits WHERE key = ?');
  const stmtPruneRateLimits = db.prepare('DELETE FROM rate_limits WHERE reset_at <= ?');
  let rateLimitOps = 0;

  return {
    exists(slug) {
      return Boolean(stmtExists.get(slug));
    },

    get(slug) {
      const row = stmtGet.get(slug);
      if (!row) return null;
      return {
        slug: row.slug,
        salt: row.salt,
        iv: row.iv,
        ciphertext: row.ciphertext,
        version: row.version,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },

    create({ slug, salt, iv, ciphertext, verifier }) {
      if (stmtExists.get(slug)) {
        throw new StorageError('ALREADY_EXISTS', 'A pad already exists at this URL.', 409);
      }
      const now = Date.now();
      const verifierHash = hashSecret(verifier);
      try {
        stmtInsert.run(slug, salt, iv, ciphertext, verifierHash, now, now);
      } catch (err) {
        if (String(err.message).includes('UNIQUE') || String(err.message).includes('PRIMARY')) {
          throw new StorageError('ALREADY_EXISTS', 'A pad already exists at this URL.', 409);
        }
        throw err;
      }
      return { slug, version: 1, updatedAt: now };
    },

    update({ slug, salt, iv, ciphertext, verifier, expectedVersion, newVerifier }) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const row = stmtGetWithVerifier.get(slug);
        if (!row) {
          throw new StorageError('NOT_FOUND', 'Pad not found.', 404);
        }

        const incomingHash = hashSecret(verifier);
        if (!timingSafeHexEqual(incomingHash, row.verifier_hash)) {
          throw new StorageError('UNAUTHORIZED', 'Invalid write verifier for this pad.', 403);
        }

        if (typeof expectedVersion !== 'number') {
          throw new StorageError('VALIDATION_ERROR', 'expectedVersion is required for updates.', 400);
        }
        if (row.version !== expectedVersion) {
          throw new StorageError(
            'VERSION_CONFLICT',
            'This pad was updated elsewhere. Reload and merge your changes.',
            409,
            { currentVersion: row.version }
          );
        }

        const nextVersion = row.version + 1;
        const now = Date.now();
        const nextVerifierHash =
          typeof newVerifier === 'string' && newVerifier.length > 0
            ? hashSecret(newVerifier)
            : row.verifier_hash;

        const result = stmtUpdate.run(
          salt,
          iv,
          ciphertext,
          nextVerifierHash,
          nextVersion,
          now,
          slug,
          row.version
        );

        if (result.changes !== 1) {
          throw new StorageError('VERSION_CONFLICT', 'Concurrent modification detected.', 409);
        }

        db.exec('COMMIT');
        return { slug, version: nextVersion, updatedAt: now };
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore rollback error if transaction already closed
        }
        throw err;
      }
    },

    createShare({ id, salt, iv, ciphertext, deleteToken }) {
      const now = Date.now();
      stmtPruneShares.run(now);
      const expiresAt = now + SHARE_TTL_MS;
      try {
        stmtInsertShare.run(
          id,
          salt,
          iv,
          ciphertext,
          now,
          expiresAt,
          hashSecret(deleteToken)
        );
      } catch (err) {
        if (String(err.message).includes('UNIQUE') || String(err.message).includes('PRIMARY')) {
          throw new StorageError('SHARE_EXISTS', 'Share link already exists.', 409);
        }
        throw err;
      }
      chmodDatabaseFiles(dbPath);
      return { id, createdAt: now, expiresAt };
    },

    getShare(id) {
      const now = Date.now();
      const row = stmtGetShare.get(id, now);
      if (!row) {
        stmtPruneShares.run(now);
        return null;
      }
      return {
        id: row.id,
        salt: row.salt,
        iv: row.iv,
        ciphertext: row.ciphertext,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
      };
    },

    deleteShare({ id, deleteToken }) {
      const now = Date.now();
      const row = stmtGetShare.get(id, now);
      if (!row) {
        stmtPruneShares.run(now);
        throw new StorageError('NOT_FOUND', 'This shared note was not found.', 404);
      }
      if (
        typeof row.delete_token_hash !== 'string' ||
        typeof deleteToken !== 'string' ||
        !timingSafeHexEqual(hashSecret(deleteToken), row.delete_token_hash)
      ) {
        throw new StorageError('UNAUTHORIZED', 'Invalid delete token for this share.', 403);
      }
      stmtDeleteShare.run(id);
      return { deleted: true, id };
    },

    incrementRateLimit(key, windowMs) {
      const now = Date.now();
      const row = stmtGetRateLimit.get(key);
      let hits;
      let resetAt;
      if (!row || row.reset_at <= now) {
        hits = 1;
        resetAt = now + windowMs;
        stmtUpsertRateLimit.run(key, hits, resetAt);
      } else {
        hits = row.hits + 1;
        resetAt = row.reset_at;
        stmtIncrementRateLimit.run(key);
      }
      if (++rateLimitOps % 100 === 0) {
        stmtPruneRateLimits.run(now);
      }
      return { totalHits: hits, resetTime: new Date(resetAt) };
    },

    decrementRateLimit(key) {
      stmtDecrementRateLimit.run(key);
    },

    resetRateLimit(key) {
      stmtResetRateLimit.run(key);
    },

    remove({ slug, verifier }) {
      const row = stmtGetWithVerifier.get(slug);
      if (!row) {
        throw new StorageError('NOT_FOUND', 'Pad not found.', 404);
      }
      const incomingHash = hashSecret(verifier);
      if (!timingSafeHexEqual(incomingHash, row.verifier_hash)) {
        throw new StorageError('UNAUTHORIZED', 'Invalid write verifier for this pad.', 403);
      }
      stmtDelete.run(slug);
      return { deleted: true, slug };
    },

    close() {
      db.close();
    },
  };
}

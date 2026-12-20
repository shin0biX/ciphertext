import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SLUG_REGEX = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const RESERVED_SLUGS = new Set(['api', 'assets', 'health', 'favicon.ico', 'robots.txt']);

export function normalizeSlug(rawSlug) {
  if (typeof rawSlug !== 'string') return null;
  const slug = rawSlug.trim().toLowerCase();
  if (!SLUG_REGEX.test(slug) || RESERVED_SLUGS.has(slug)) {
    return null;
  }
  return slug;
}

function hashVerifier(verifier) {
  return crypto.createHash('sha256').update(verifier, 'utf8').digest('hex');
}

function timingSafeHexEqual(a, b) {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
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
    // Keep the database readable only by the server user.
    try {
      fs.chmodSync(dbPath, 0o600);
    } catch {
      // Ignore chmod errors on filesystems that do not support it.
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS shares (
      id TEXT PRIMARY KEY,
      salt TEXT NOT NULL,
      iv TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      created_at INTEGER NOT NULL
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
  `);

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
    'INSERT INTO shares (id, salt, iv, ciphertext, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  const stmtGetShare = db.prepare(
    'SELECT id, salt, iv, ciphertext, created_at FROM shares WHERE id = ?'
  );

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
      const verifierHash = hashVerifier(verifier);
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

        const incomingHash = hashVerifier(verifier);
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
            ? hashVerifier(newVerifier)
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

    createShare({ id, salt, iv, ciphertext }) {
      const now = Date.now();
      try {
        stmtInsertShare.run(id, salt, iv, ciphertext, now);
      } catch (err) {
        if (String(err.message).includes('UNIQUE') || String(err.message).includes('PRIMARY')) {
          throw new StorageError('SHARE_EXISTS', 'Share link already exists.', 409);
        }
        throw err;
      }
      return { id, createdAt: now };
    },

    getShare(id) {
      const row = stmtGetShare.get(id);
      if (!row) return null;
      return {
        id: row.id,
        salt: row.salt,
        iv: row.iv,
        ciphertext: row.ciphertext,
        createdAt: row.created_at,
      };
    },

    remove({ slug, verifier }) {
      const row = stmtGetWithVerifier.get(slug);
      if (!row) {
        throw new StorageError('NOT_FOUND', 'Pad not found.', 404);
      }
      const incomingHash = hashVerifier(verifier);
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

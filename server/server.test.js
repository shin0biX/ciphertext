import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from './index.js';
import { normalizeSlug } from './storage.js';

const b64 = (bytes, fill) => Buffer.alloc(bytes, fill).toString('base64');
const SALT = b64(16, 1);
const SALT_2 = b64(16, 2);
const IV_1 = b64(12, 3);
const IV_2 = b64(12, 4);
const VERIFIER_1 = b64(32, 5);
const VERIFIER_2 = b64(32, 6);
const WRONG_VERIFIER = b64(32, 7);
const CIPHERTEXT_1 = Buffer.from('ciphertext-one').toString('base64');
const CIPHERTEXT_2 = Buffer.from('ciphertext-two').toString('base64');

describe('CipherPad API', () => {
  let app;
  let server;
  let baseUrl;
  let tmpDistDir;

  before(async () => {
    tmpDistDir = fs.mkdtempSync(path.join(os.tmpdir(), '.cipherpad-dotdir-'));
    fs.writeFileSync(path.join(tmpDistDir, 'index.html'), '<!doctype html><html><body>OK</body></html>');
    app = createApp({ dbPath: ':memory:', distDir: tmpDistDir });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    app.locals.store.close();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDistDir, { recursive: true, force: true });
  });

  it('serves SPA index.html for direct pad routes even under dot-prefixed paths', async () => {
    const res = await fetch(`${baseUrl}/hey`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /OK/);
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'self'/);
    assert.match(res.headers.get('permissions-policy') ?? '', /camera=\(\)/);
  });

  it('marks API responses no-store and rejects malformed JSON with 400', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.headers.get('cache-control'), 'no-store');

    const padRes = await fetch(`${baseUrl}/api/pads/missing-pad`);
    assert.equal(padRes.headers.get('cache-control'), 'no-store');

    const badJsonRes = await fetch(`${baseUrl}/api/pads/bad-json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not json',
    });
    assert.equal(badJsonRes.status, 400);
    const body = await badJsonRes.json();
    assert.equal(body.error, 'INVALID_JSON');
  });

  it('normalizes slugs with the same rules the client validates', () => {
    assert.equal(normalizeSlug(' My.Pad_1-2 '), 'my.pad_1-2');
    assert.equal(normalizeSlug('api'), null);
    assert.equal(normalizeSlug('favicon.ico'), null);
    assert.equal(normalizeSlug('-abc'), null);
    assert.equal(normalizeSlug('bad slug'), null);
    assert.equal(normalizeSlug('a'.repeat(64)), 'a'.repeat(64));
    assert.equal(normalizeSlug('a'.repeat(65)), null);
    assert.equal(normalizeSlug(123), null);
  });

  it('rejects invalid and reserved slugs', async () => {
    const res1 = await fetch(`${baseUrl}/api/pads/api/exists`);
    assert.equal(res1.status, 400);

    const res2 = await fetch(`${baseUrl}/api/pads/-bad-slug/exists`);
    assert.equal(res2.status, 400);
  });

  it('rejects malformed base64 and wrong key lengths', async () => {
    const res = await fetch(`${baseUrl}/api/pads/bad-encoding`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salt: 'not-base64!!',
        iv: IV_1,
        ciphertext: CIPHERTEXT_1,
        verifier: VERIFIER_1,
      }),
    });
    assert.equal(res.status, 400);

    const res2 = await fetch(`${baseUrl}/api/pads/short-iv`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salt: SALT,
        iv: Buffer.from('short').toString('base64'),
        ciphertext: CIPHERTEXT_1,
        verifier: VERIFIER_1,
      }),
    });
    assert.equal(res2.status, 400);
  });

  it('supports create, get, versioned update, verifier rotation, and delete', async () => {
    const slug = 'team-vault-01';

    // 1. Initially missing
    const existsRes = await fetch(`${baseUrl}/api/pads/${slug}/exists`);
    assert.equal(existsRes.status, 200);
    assert.deepEqual(await existsRes.json(), { slug, exists: false });

    // 2. Create pad
    const createRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salt: SALT,
        iv: IV_1,
        ciphertext: CIPHERTEXT_1,
        verifier: VERIFIER_1,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.version, 1);

    // 3. Duplicate create returns 409
    const dupRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salt: SALT,
        iv: IV_1,
        ciphertext: CIPHERTEXT_1,
        verifier: VERIFIER_1,
      }),
    });
    assert.equal(dupRes.status, 409);

    // 4. Get pad returns ciphertext without verifier
    const getRes = await fetch(`${baseUrl}/api/pads/${slug}`);
    assert.equal(getRes.status, 200);
    const fetched = await getRes.json();
    assert.equal(fetched.exists, true);
    assert.equal(fetched.ciphertext, CIPHERTEXT_1);
    assert.equal(fetched.verifier, undefined);
    assert.equal(fetched.verifier_hash, undefined);

    // 5. Wrong verifier is rejected with 403
    const badAuthRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salt: SALT,
        iv: IV_2,
        ciphertext: CIPHERTEXT_2,
        verifier: WRONG_VERIFIER,
        expectedVersion: 1,
      }),
    });
    assert.equal(badAuthRes.status, 403);

    // 6. Version mismatch returns 409
    const conflictRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salt: SALT,
        iv: IV_2,
        ciphertext: CIPHERTEXT_2,
        verifier: VERIFIER_1,
        expectedVersion: 99,
      }),
    });
    assert.equal(conflictRes.status, 409);

    // 6b. Missing expectedVersion is rejected
    const missingVersionRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salt: SALT,
        iv: IV_2,
        ciphertext: CIPHERTEXT_2,
        verifier: VERIFIER_1,
      }),
    });
    assert.equal(missingVersionRes.status, 400);

    // 7. Valid update + verifier rotation (password change)
    const updateRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salt: SALT_2,
        iv: IV_2,
        ciphertext: CIPHERTEXT_2,
        verifier: VERIFIER_1,
        newVerifier: VERIFIER_2,
        expectedVersion: 1,
      }),
    });
    assert.equal(updateRes.status, 200);
    const updated = await updateRes.json();
    assert.equal(updated.version, 2);

    // 8. Old verifier fails delete, new verifier succeeds
    const badDelRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'DELETE',
      headers: { 'X-Pad-Verifier': VERIFIER_1 },
    });
    assert.equal(badDelRes.status, 403);

    // 8b. Verifier in the request body is ignored
    const bodyDelRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ verifier: VERIFIER_2 }),
    });
    assert.equal(bodyDelRes.status, 400);

    const goodDelRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'DELETE',
      headers: { 'X-Pad-Verifier': VERIFIER_2 },
    });
    assert.equal(goodDelRes.status, 200);

    const afterDel = await fetch(`${baseUrl}/api/pads/${slug}/exists`);
    assert.deepEqual(await afterDel.json(), { slug, exists: false });
  });

  it('rejects oversized payloads with 413', async () => {
    const huge = Buffer.alloc(3_000_000, 1).toString('base64');
    const res = await fetch(`${baseUrl}/api/pads/too-big`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ salt: SALT, iv: IV_1, ciphertext: huge, verifier: VERIFIER_1 }),
    });
    assert.equal(res.status, 413);
    const body = await res.json();
    assert.equal(body.error, 'PAYLOAD_TOO_LARGE');
  });

  it('rate limits API requests when enabled', async () => {
    const limitedApp = createApp({ dbPath: ':memory:', distDir: tmpDistDir, enableRateLimit: true });
    const limitedServer = await new Promise((resolve) => {
      const s = limitedApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = limitedServer.address();
    try {
      let lastStatus = 200;
      for (let i = 0; i < 181; i++) {
        const res = await fetch(`http://127.0.0.1:${port}/api/health`);
        lastStatus = res.status;
        if (lastStatus === 429) break;
      }
      assert.equal(lastStatus, 429);
    } finally {
      limitedApp.locals.store.close();
      await new Promise((resolve) => limitedServer.close(resolve));
    }
  });
});

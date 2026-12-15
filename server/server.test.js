import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from './index.js';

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
  });

  it('rejects invalid and reserved slugs', async () => {
    const res1 = await fetch(`${baseUrl}/api/pads/api/exists`);
    assert.equal(res1.status, 400);

    const res2 = await fetch(`${baseUrl}/api/pads/-bad-slug/exists`);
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
        salt: 'c2FsdDE=',
        iv: 'aXYx',
        ciphertext: 'Y2lwaGVydGV4dDE=',
        verifier: 'dmVyaWZpZXIx',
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
        salt: 'c2FsdDE=',
        iv: 'aXYx',
        ciphertext: 'Y2lwaGVydGV4dDE=',
        verifier: 'dmVyaWZpZXIx',
      }),
    });
    assert.equal(dupRes.status, 409);

    // 4. Get pad returns ciphertext without verifier
    const getRes = await fetch(`${baseUrl}/api/pads/${slug}`);
    assert.equal(getRes.status, 200);
    const fetched = await getRes.json();
    assert.equal(fetched.exists, true);
    assert.equal(fetched.ciphertext, 'Y2lwaGVydGV4dDE=');
    assert.equal(fetched.verifier, undefined);
    assert.equal(fetched.verifier_hash, undefined);

    // 5. Wrong verifier is rejected with 403
    const badAuthRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salt: 'c2FsdDE=',
        iv: 'aXYy',
        ciphertext: 'Y2lwaGVydGV4dDI=',
        verifier: 'd3Jvbmc=',
        expectedVersion: 1,
      }),
    });
    assert.equal(badAuthRes.status, 403);

    // 6. Version mismatch returns 409
    const conflictRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salt: 'c2FsdDE=',
        iv: 'aXYy',
        ciphertext: 'Y2lwaGVydGV4dDI=',
        verifier: 'dmVyaWZpZXIx',
        expectedVersion: 99,
      }),
    });
    assert.equal(conflictRes.status, 409);

    // 6b. Missing expectedVersion is rejected
    const missingVersionRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salt: 'c2FsdDE=',
        iv: 'aXYy',
        ciphertext: 'Y2lwaGVydGV4dDI=',
        verifier: 'dmVyaWZpZXIx',
      }),
    });
    assert.equal(missingVersionRes.status, 400);

    // 7. Valid update + verifier rotation (password change)
    const updateRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        salt: 'c2FsdDI=',
        iv: 'aXYy',
        ciphertext: 'Y2lwaGVydGV4dDI=',
        verifier: 'dmVyaWZpZXIx',
        newVerifier: 'dmVyaWZpZXIy',
        expectedVersion: 1,
      }),
    });
    assert.equal(updateRes.status, 200);
    const updated = await updateRes.json();
    assert.equal(updated.version, 2);

    // 8. Old verifier fails delete, new verifier succeeds
    const badDelRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'DELETE',
      headers: { 'X-Pad-Verifier': 'dmVyaWZpZXIx' },
    });
    assert.equal(badDelRes.status, 403);

    const goodDelRes = await fetch(`${baseUrl}/api/pads/${slug}`, {
      method: 'DELETE',
      headers: { 'X-Pad-Verifier': 'dmVyaWZpZXIy' },
    });
    assert.equal(goodDelRes.status, 200);

    const afterDel = await fetch(`${baseUrl}/api/pads/${slug}/exists`);
    assert.deepEqual(await afterDel.json(), { slug, exists: false });
  });
});

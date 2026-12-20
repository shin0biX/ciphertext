import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from './index.js';
import {
  fetchAiModels,
  getAiStatus,
  readOpenCodeAccessPasswords,
  readSystemOpenCodeGoKey,
  runAiChat,
} from './ai.js';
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

describe('CipherPad AI API', () => {
  let tmpDistDir;

  before(() => {
    tmpDistDir = fs.mkdtempSync(path.join(os.tmpdir(), '.cipherpad-ai-'));
  });

  after(() => {
    fs.rmSync(tmpDistDir, { recursive: true, force: true });
  });

  it('reports server AI configuration status without leaking secrets', async () => {
    const app = createApp({
      dbPath: ':memory:',
      distDir: tmpDistDir,
      aiEnv: { GEMINI_API_KEY: 'secret-gemini', GEMINI_MODEL: 'gemini-2.5-flash' },
      aiSystemKeyLoader: () => '',
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/ai/status`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.deepEqual(body, {
        serverConfigured: true,
        defaultProvider: 'gemini',
        defaultModel: 'gemini-2.5-flash',
        availableServerProviders: ['gemini'],
        opencodePasswordRequired: false,
        serverAccessPasswordRequired: false,
      });
      assert.equal(JSON.stringify(body).includes('secret-gemini'), false);
    } finally {
      app.locals.store.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('returns 400 AI_NOT_CONFIGURED when neither server nor user provides a key', async () => {
    const app = createApp({
      dbPath: ':memory:',
      distDir: tmpDistDir,
      aiEnv: {},
      aiSystemKeyLoader: () => '',
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Hello' }],
          context: { scope: 'none', tabs: [] },
        }),
      });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.error, 'AI_NOT_CONFIGURED');
    } finally {
      app.locals.store.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('rejects private or non-https custom base URLs', async () => {
    const app = createApp({
      dbPath: ':memory:',
      distDir: tmpDistDir,
      aiEnv: {},
      aiSystemKeyLoader: () => '',
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      for (const baseUrl of [
        'http://127.0.0.1:5005/v1',
        'https://localhost:8080/v1',
        'https://192.168.1.5/v1',
        'https://[::ffff:127.0.0.1]/v1',
      ]) {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/api/ai/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [{ role: 'user', content: 'Hello' }],
            providerConfig: { provider: 'openai', apiKey: 'sk-test', baseUrl },
          }),
        });
        assert.equal(res.status, 400);
        const body = await res.json();
        assert.equal(body.error, 'INVALID_BASE_URL');
      }
    } finally {
      app.locals.store.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('keeps the system credential local and requires a user key for custom endpoints', async () => {
    const env = { NODE_ENV: 'production', OPENAI_API_KEY: 'shared-test-key' };
    const systemKeyLoader = () => assert.fail('Production must not load the system key');
    assert.deepEqual(getAiStatus(env, { systemKeyLoader }).availableServerProviders, ['openai']);
    await assert.rejects(fetchAiModels({
      providerConfig: { provider: 'openai', baseUrl: 'https://example.com/v1' },
    }, {
      env,
      systemKeyLoader,
      fetchImpl: () => assert.fail('Custom endpoint must not receive the server key'),
    }), { code: 'AI_NOT_CONFIGURED' });
  });

  it('forwards reasoning effort and returns the model reported by each provider', async () => {
    const cases = [
      {
        config: { apiKey: 'oc_fixture', reasoningEffort: 'max' },
        endpoint: 'https://opencode.ai/zen/go/v1/chat/completions',
        expected: { reasoning_effort: 'max' },
      },
      {
        config: { provider: 'openai', model: 'gpt-5', reasoningEffort: 'low' },
        endpoint: 'https://api.openai.com/v1/chat/completions',
        expected: { reasoning_effort: 'low' },
      },
      {
        config: { provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1', reasoningEffort: 'medium' },
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        expected: { reasoning: { effort: 'medium' } },
      },
      {
        config: { provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash', reasoningEffort: 'high' },
        endpoint: 'https://api.deepseek.com/v1/chat/completions',
        expected: { reasoning_effort: 'high', thinking: { type: 'enabled' } },
      },
      {
        config: { provider: 'gemini', model: 'gemini-2.5-flash', reasoningEffort: 'medium' },
        endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        expected: { generationConfig: { thinkingConfig: { thinkingBudget: 4096 } } },
      },
      {
        config: { provider: 'gemini', model: 'gemini-3-pro-preview', reasoningEffort: 'high' },
        endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-preview:generateContent',
        expected: { generationConfig: { thinkingConfig: { thinkingLevel: 'HIGH' } } },
      },
      {
        config: { provider: 'anthropic', model: 'claude-sonnet-4-6', reasoningEffort: 'low' },
        endpoint: 'https://api.anthropic.com/v1/messages',
        expected: { output_config: { effort: 'low' }, thinking: { type: 'adaptive' } },
      },
    ];
    for (const { config, endpoint, expected } of cases) {
      const result = await runAiChat({
        messages: [{ role: 'user', content: 'Hello' }],
        providerConfig: { apiKey: 'test-key', ...config },
      }, {
        env: {},
        systemKeyLoader: () => '',
        fetchImpl: (url, init) => {
          assert.equal(url, endpoint);
          const body = JSON.parse(init.body);
          for (const [key, value] of Object.entries(expected)) assert.deepEqual(body[key], value);
          return Response.json({
            model: 'reported-model',
            modelVersion: 'gemini-reported-version',
            choices: [{ message: { content: 'Hello' } }],
            candidates: [{ content: { parts: [{ thought: true, text: 'Internal summary' }, { text: 'Hello' }] } }],
            content: [{ type: 'text', text: 'Hello' }],
          });
        },
      });
      assert.equal(result.reply, 'Hello');
      assert.equal(result.model, config.provider === 'gemini' ? 'gemini-reported-version' : 'reported-model');
    }
  });

  it('preserves model defaults and rejects unavailable reasoning levels before contacting the provider', async () => {
    const body = { messages: [{ role: 'user', content: 'Hello' }] };
    const options = { env: {}, systemKeyLoader: () => '' };
    const result = await runAiChat({
      ...body,
      providerConfig: { provider: 'openai', model: 'gpt-4o-mini', apiKey: 'test-key', reasoningEffort: 'auto' },
    }, {
      ...options,
      fetchImpl: (_url, init) => {
        assert.equal('reasoning_effort' in JSON.parse(init.body), false);
        return Response.json({ choices: [{ message: { content: 'Hello' } }] });
      },
    });
    assert.equal(result.model, 'gpt-4o-mini');
    await assert.rejects(runAiChat({
      ...body,
      providerConfig: { apiKey: 'oc_fixture', reasoningEffort: 'medium' },
    }, {
      ...options,
      fetchImpl: () => assert.fail('Unsupported effort must be rejected before sending the request'),
    }), { code: 'UNSUPPORTED_REASONING_EFFORT' });
  });

  it('returns custom models and rejects redirects without forwarding the key', async () => {
    let redirect = false;
    let redirectedRequests = 0;
    const server = createServer((req, res) => {
      if (req.url === '/v1/models') {
        if (redirect) res.writeHead(307, { Location: '/redirected' }).end();
        else res.end(JSON.stringify({ data: [{ id: 'local-model' }] }));
      } else {
        redirectedRequests += 1;
        res.end('{}');
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const payload = {
        providerConfig: {
          provider: 'openai',
          baseUrl: `http://localhost:${server.address().port}/v1`,
          apiKey: 'test-key',
        },
      };
      const opts = { env: { ALLOW_LOCAL_AI_URLS: '1' }, systemKeyLoader: () => '' };
      const result = await fetchAiModels(payload, opts);
      assert.deepEqual(result.models.map(({ id }) => id), ['local-model']);
      redirect = true;
      await assert.rejects(fetchAiModels(payload, opts), { code: 'AI_PROVIDER_ERROR' });
      assert.equal(redirectedRequests, 0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('calls Gemini with server key and returns text plus structured note actions', async () => {
    let capturedUrl = '';
    let capturedHeaders = {};
    let capturedBody = null;
    const mockFetch = async (url, init) => {
      capturedUrl = url;
      capturedHeaders = init.headers;
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: 'I added the deployment checklist to your note.' },
                  {
                    functionCall: {
                      name: 'update_note',
                      args: {
                        tabId: 'tab-1',
                        mode: 'append',
                        content: '## Checklist\n- [ ] Verify tunnel',
                        summary: 'Append deployment checklist',
                      },
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const app = createApp({
      dbPath: ':memory:',
      distDir: tmpDistDir,
      aiEnv: { GEMINI_API_KEY: 'gem-server-key' },
      aiSystemKeyLoader: () => '',
      aiFetch: mockFetch,
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Add a checklist to my note' }],
          context: {
            scope: 'active',
            activeTabId: 'tab-1',
            tabs: [{ id: 'tab-1', title: 'Deploy', content: '# Server notes' }],
          },
        }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.provider, 'gemini');
      assert.equal(body.reply, 'I added the deployment checklist to your note.');
      assert.equal(body.actions.length, 1);
      assert.equal(body.actions[0].type, 'update_note');
      assert.equal(body.actions[0].mode, 'append');
      assert.equal(body.actions[0].status, 'pending');
      assert.match(capturedUrl, /generativelanguage\.googleapis\.com/);
      assert.equal(capturedHeaders['x-goog-api-key'], 'gem-server-key');
      assert.match(capturedBody.systemInstruction.parts[0].text, /# Server notes/);
    } finally {
      app.locals.store.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('supports user-provided OpenAI-compatible key and create_note tool call', async () => {
    let capturedAuth = '';
    let capturedUrl = '';
    const mockFetch = async (url, init) => {
      capturedUrl = url;
      capturedAuth = init.headers.Authorization;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'Created a new Python notes tab for you.',
                tool_calls: [
                  {
                    type: 'function',
                    function: {
                      name: 'create_note',
                      arguments: JSON.stringify({
                        title: 'Python Basics',
                        content: '# Python\n```python\nprint("hi")\n```',
                        summary: 'Create Python Basics note',
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const app = createApp({
      dbPath: ':memory:',
      distDir: tmpDistDir,
      aiEnv: {},
      aiSystemKeyLoader: () => '',
      aiFetch: mockFetch,
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Make a new note about Python basics' }],
          context: { scope: 'none', tabs: [] },
          providerConfig: {
            provider: 'openai',
            apiKey: 'user-sk-123',
            model: 'gpt-4o-mini',
            baseUrl: 'https://api.example-llm.test/v1/',
          },
        }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(capturedUrl, 'https://api.example-llm.test/v1/chat/completions');
      assert.equal(capturedAuth, 'Bearer user-sk-123');
      assert.equal(body.actions.length, 1);
      assert.equal(body.actions[0].type, 'create_note');
      assert.equal(body.actions[0].title, 'Python Basics');
    } finally {
      app.locals.store.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('reads system OpenCode Go key, fetches free models first, and sends required session headers', async () => {
    const tempDb = path.join(tmpDistDir, 'opencode-test.db');
    const sqlite = new DatabaseSync(tempDb);
    sqlite.exec(
      'CREATE TABLE credential (id TEXT, integration_id TEXT, label TEXT, value TEXT, active INTEGER);'
    );
    sqlite
      .prepare('INSERT INTO credential VALUES (?, ?, ?, ?, ?)')
      .run('c1', 'opencode-go', 'OpenCode Go', JSON.stringify({ type: 'api', key: 'ocg-key-1' }), 1);
    sqlite.close();

    assert.equal(readSystemOpenCodeGoKey(tempDb), 'ocg-key-1');

    let capturedChatHeaders = {};
    let capturedChatUrl = '';
    const mockFetch = async (url, init) => {
      if (url.endsWith('/models')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'deepseek-v4.1-flash' },
              { id: 'subq-savant-1.4-free' },
              { id: 'iceman-contributor-free' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      capturedChatUrl = url;
      capturedChatHeaders = init.headers;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Ready from OpenCode Go.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const app = createApp({
      dbPath: ':memory:',
      distDir: tmpDistDir,
      aiEnv: {},
      aiSystemKeyLoader: () => readSystemOpenCodeGoKey(tempDb),
      aiFetch: mockFetch,
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const statusRes = await fetch(`${base}/api/ai/status`);
      const status = await statusRes.json();
      assert.equal(status.defaultProvider, 'opencode');
      assert.equal(status.defaultModel, 'subq-savant-1.4-free');

      const modelsRes = await fetch(`${base}/api/ai/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerConfig: { provider: 'opencode' } }),
      });
      assert.equal(modelsRes.status, 200);
      const modelsData = await modelsRes.json();
      assert.equal(modelsData.provider, 'opencode');
      assert.equal(modelsData.models[0].free, true);
      assert.deepEqual(
        modelsData.models.map((m) => m.id),
        ['iceman-contributor-free', 'subq-savant-1.4-free', 'deepseek-v4.1-flash']
      );

      const chatRes = await fetch(`${base}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'cipherpad-session-123',
          messages: [{ role: 'user', content: 'Hi' }],
          context: { scope: 'none', tabs: [] },
        }),
      });
      assert.equal(chatRes.status, 200);
      assert.equal(capturedChatUrl, 'https://opencode.ai/zen/go/v1/chat/completions');
      assert.equal(capturedChatHeaders.Authorization, 'Bearer ocg-key-1');
      assert.equal(capturedChatHeaders['User-Agent'], 'cipherpad/1.0');
      assert.equal(capturedChatHeaders['x-opencode-session'], 'cipherpad-session-123');
    } finally {
      app.locals.store.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('routes a user-entered Gemini key to Gemini even when auto mode has a system OpenCode Go key', async () => {
    let hitUrl = '';
    const mockFetch = async (url) => {
      hitUrl = url;
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Hello from Gemini' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };
    const app = createApp({
      dbPath: ':memory:',
      distDir: tmpDistDir,
      aiEnv: {},
      aiSystemKeyLoader: () => 'ocg-system-key',
      aiFetch: mockFetch,
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Hi' }],
          context: { scope: 'none', tabs: [] },
          providerConfig: { apiKey: 'AIzaUserCustomKey' },
        }),
      });
      assert.equal(res.status, 200);
      assert.match(hitUrl, /generativelanguage\.googleapis\.com/);
    } finally {
      app.locals.store.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('supports Anthropic messages API and model fetching', async () => {
    const mockFetch = async (url, init) => {
      if (url.endsWith('/models')) {
        assert.equal(init.headers['x-api-key'], 'sk-ant-test');
        return new Response(
          JSON.stringify({ data: [{ id: 'claude-3-5-sonnet-latest', display_name: 'Claude 3.5 Sonnet' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      assert.equal(url, 'https://api.anthropic.com/v1/messages');
      assert.equal(init.headers['x-api-key'], 'sk-ant-test');
      return new Response(
        JSON.stringify({
          content: [
            { type: 'text', text: 'Updated your note with Claude.' },
            {
              type: 'tool_use',
              name: 'rename_note',
              input: { title: 'Renamed by Claude', summary: 'Rename note' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const app = createApp({
      dbPath: ':memory:',
      distDir: tmpDistDir,
      aiEnv: {},
      aiSystemKeyLoader: () => '',
      aiFetch: mockFetch,
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const modelsRes = await fetch(`${base}/api/ai/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerConfig: { apiKey: 'sk-ant-test' } }),
      });
      assert.equal(modelsRes.status, 200);
      const modelsData = await modelsRes.json();
      assert.equal(modelsData.provider, 'anthropic');
      assert.equal(modelsData.models[0].id, 'claude-3-5-sonnet-latest');

      const chatRes = await fetch(`${base}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Rename my note' }],
          providerConfig: { apiKey: 'sk-ant-test' },
        }),
      });
      assert.equal(chatRes.status, 200);
      const chatData = await chatRes.json();
      assert.equal(chatData.provider, 'anthropic');
      assert.equal(chatData.actions[0].type, 'rename_note');
      assert.equal(chatData.actions[0].title, 'Renamed by Claude');
    } finally {
      app.locals.store.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('redacts API keys from provider error messages', async () => {
    const secret = 'oc_secret_key_1234567890';
    await assert.rejects(
      runAiChat(
        {
          messages: [{ role: 'user', content: 'hi' }],
          providerConfig: { accessPassword: 'gate-password' },
        },
        {
          env: {
            NODE_ENV: 'production',
            OPENCODE_API_KEY: secret,
            OPENCODE_ACCESS_PASSWORD: 'gate-password',
          },
          fetchImpl: async () =>
            new Response(
              JSON.stringify({ error: { message: `Incorrect API key provided: ${secret}` } }),
              { status: 401, headers: { 'Content-Type': 'application/json' } }
            ),
        }
      ),
      (err) => {
        assert.equal(err.statusCode, 401);
        assert.ok(!err.message.includes(secret));
        assert.ok(err.message.includes('[redacted]'));
        return true;
      }
    );
  });

  it('defaults to OpenCode Go and requires configured passwords in production', async () => {
    const pwFile = path.join(tmpDistDir, 'opencode-passwords.txt');
    fs.writeFileSync(pwFile, '# Alice\nalice-secret-1\n\n# Bob\nbob-secret-2\n', 'utf8');

    const statusBoth = getAiStatus(
      { GEMINI_API_KEY: 'gem-key', OPENCODE_ACCESS_PASSWORD_FILE: pwFile },
      { systemKeyLoader: () => 'ocg-key' }
    );
    assert.equal(statusBoth.defaultProvider, 'opencode');
    assert.equal(statusBoth.opencodePasswordRequired, true);
    assert.deepEqual(readOpenCodeAccessPasswords({ OPENCODE_ACCESS_PASSWORD_FILE: pwFile }), [
      'alice-secret-1',
      'bob-secret-2',
    ]);

    let upstreamCalls = 0;
    const app = createApp({
      dbPath: ':memory:',
      distDir: tmpDistDir,
      aiEnv: {
        NODE_ENV: 'production',
        GEMINI_API_KEY: 'gem-key',
        OPENCODE_ACCESS_PASSWORD_FILE: pwFile,
      },
      aiSystemKeyLoader: () => 'ocg-prod-key',
      aiFetch: async (url, init) => {
        upstreamCalls++;
        if (url.endsWith('/models')) {
          return Response.json({ data: [{ id: 'subq-savant-1.4-free' }] });
        }
        if (url.includes('generativelanguage')) {
          return Response.json({
            candidates: [{ content: { parts: [{ text: 'Gemini authorized reply.' }] } }],
          });
        }
        if (url.includes('opencode.ai')) {
          assert.equal(init.headers.Authorization, 'Bearer ocg-prod-key');
        } else {
          assert.equal(init.headers['x-goog-api-key'], 'gem-key');
        }
        return Response.json({
          model: 'subq-savant-1.4-free',
          choices: [{ message: { content: 'Authorized reply.' } }],
        });
      },
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const status = await (await fetch(`${base}/api/ai/status`)).json();
      assert.equal(status.defaultProvider, 'opencode');
      assert.equal(status.opencodePasswordRequired, true);

      const missingRes = await fetch(`${base}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }] }),
      });
      assert.equal(missingRes.status, 401);
      assert.equal((await missingRes.json()).error, 'OPENCODE_PASSWORD_REQUIRED');

      const wrongAuthRes = await fetch(`${base}/api/ai/authorize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong-password' }),
      });
      assert.equal(wrongAuthRes.status, 401);
      assert.equal((await wrongAuthRes.json()).error, 'OPENCODE_PASSWORD_INVALID');

      const wrongChatRes = await fetch(`${base}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Hi' }],
          providerConfig: { accessPassword: 'wrong-password' },
        }),
      });
      assert.equal(wrongChatRes.status, 401);
      assert.equal(upstreamCalls, 0);

      const authRes = await fetch(`${base}/api/ai/authorize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'bob-secret-2' }),
      });
      assert.equal(authRes.status, 200);
      assert.deepEqual(await authRes.json(), { authorized: true });

      const modelsRes = await fetch(`${base}/api/ai/models`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerConfig: { accessPassword: 'bob-secret-2' } }),
      });
      assert.equal(modelsRes.status, 200);

      const okChatRes = await fetch(`${base}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Hi' }],
          providerConfig: { accessPassword: 'alice-secret-1' },
        }),
      });
      assert.equal(okChatRes.status, 200);
      assert.equal((await okChatRes.json()).reply, 'Authorized reply.');
      assert.equal(upstreamCalls, 2);

      // Server-paid Gemini keys are gated by the same access password.
      const geminiRes = await fetch(`${base}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Hi' }],
          providerConfig: { provider: 'gemini' },
        }),
      });
      assert.equal(geminiRes.status, 401);
      assert.equal((await geminiRes.json()).error, 'OPENCODE_PASSWORD_REQUIRED');
      const geminiOk = await fetch(`${base}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Hi' }],
          providerConfig: { provider: 'gemini', accessPassword: 'alice-secret-1' },
        }),
      });
      assert.equal(geminiOk.status, 200);
      assert.equal(upstreamCalls, 3);

      // Fail closed in production if OPENCODE_API_KEY is set without any access passwords.
      await assert.rejects(
        runAiChat(
          { messages: [{ role: 'user', content: 'Hi' }] },
          {
            env: { NODE_ENV: 'production', OPENCODE_API_KEY: 'oc-prod-only' },
            systemKeyLoader: () => '',
            passwordLoader: () => [],
            fetchImpl: () => assert.fail('Should fail closed without access passwords'),
          }
        ),
        { statusCode: 403, code: 'OPENCODE_PASSWORD_REQUIRED' }
      );
    } finally {
      app.locals.store.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('CipherPad share links', () => {
  let app;
  let server;
  let baseUrl;
  let tmpDistDir;

  before(async () => {
    tmpDistDir = fs.mkdtempSync(path.join(os.tmpdir(), '.cipherpad-share-'));
    fs.writeFileSync(path.join(tmpDistDir, 'index.html'), '<!doctype html><html><body>OK</body></html>');
    app = createApp({ dbPath: ':memory:', distDir: tmpDistDir, enableRateLimit: false });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    app.locals.store.close();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDistDir, { recursive: true, force: true });
  });

  it('creates and reads encrypted shares, and supports password-protected shares', async () => {
    const directId = 'a'.repeat(32);
    const deleteToken = b64(32, 9);
    const created = await fetch(`${baseUrl}/api/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: directId, salt: '', iv: IV_1, ciphertext: CIPHERTEXT_1, deleteToken }),
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    assert.equal(createdBody.id, directId);
    assert.ok(createdBody.expiresAt > createdBody.createdAt);

    const fetched = await fetch(`${baseUrl}/api/shares/${directId}`);
    assert.equal(fetched.status, 200);
    const record = await fetched.json();
    assert.equal(record.id, directId);
    assert.equal(record.salt, '');
    assert.equal(record.iv, IV_1);
    assert.equal(record.ciphertext, CIPHERTEXT_1);

    const protectedId = 'b'.repeat(32);
    const protectedRes = await fetch(`${baseUrl}/api/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: protectedId, salt: SALT, iv: IV_2, ciphertext: CIPHERTEXT_2, deleteToken }),
    });
    assert.equal(protectedRes.status, 201);
    const protectedRecord = await (await fetch(`${baseUrl}/api/shares/${protectedId}`)).json();
    assert.equal(protectedRecord.salt, SALT);

    const duplicate = await fetch(`${baseUrl}/api/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: directId, salt: '', iv: IV_1, ciphertext: CIPHERTEXT_1, deleteToken }),
    });
    assert.equal(duplicate.status, 409);

    // Only the holder of the delete token can revoke a share.
    const missingToken = await fetch(`${baseUrl}/api/shares/${directId}`, { method: 'DELETE' });
    assert.equal(missingToken.status, 400);
    const wrongToken = await fetch(`${baseUrl}/api/shares/${directId}`, {
      method: 'DELETE',
      headers: { 'X-Share-Delete-Token': b64(32, 10) },
    });
    assert.equal(wrongToken.status, 403);
    const revoked = await fetch(`${baseUrl}/api/shares/${directId}`, {
      method: 'DELETE',
      headers: { 'X-Share-Delete-Token': deleteToken },
    });
    assert.equal(revoked.status, 200);
    assert.equal((await revoked.json()).deleted, true);
    assert.equal((await fetch(`${baseUrl}/api/shares/${directId}`)).status, 404);
  });

  it('rejects invalid share ids, bodies, and missing shares', async () => {
    assert.equal((await fetch(`${baseUrl}/api/shares/not-an-id`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/shares/${'c'.repeat(32)}`)).status, 404);

    const badBody = await fetch(`${baseUrl}/api/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'bad', salt: '', iv: IV_1, ciphertext: CIPHERTEXT_1, deleteToken: b64(32, 11) }),
    });
    assert.equal(badBody.status, 400);

    const badSalt = await fetch(`${baseUrl}/api/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'd'.repeat(32), salt: b64(8, 1), iv: IV_1, ciphertext: CIPHERTEXT_1 }),
    });
    assert.equal(badSalt.status, 400);

    const badCipher = await fetch(`${baseUrl}/api/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'e'.repeat(32), salt: '', iv: IV_1, ciphertext: '***' }),
    });
    assert.equal(badCipher.status, 400);
  });
});

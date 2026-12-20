import crypto from 'node:crypto';
import { lookup } from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { aiEndpointHost, aiProviderForKey, aiReasoningEfforts } from '../src/lib/ai-reasoning.mjs';

const DEFAULT_OPENCODE_MODEL = 'subq-savant-1.4-free';
const OPENCODE_GO_BASE_URL = 'https://opencode.ai/zen/go/v1';
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_ANTHROPIC_MODEL = 'claude-3-5-sonnet-latest';
const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com/v1';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

const MAX_MESSAGES = 60;
const MAX_MESSAGE_CHARS = 32_000;
const MAX_TABS_IN_CONTEXT = 40;
const MAX_CONTEXT_CHARS = 180_000;
const REQUEST_TIMEOUT_MS = 60_000;
const REASONING_TIMEOUT_MS = 100_000;
const MAX_PROVIDER_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_ACTION_COUNT = 20;
const MAX_ACTION_CONTENT_CHARS = 1_000_000;
const MAX_REPLY_CHARS = 100_000;

export class AiConfigError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.name = 'AiConfigError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

const TOOL_SPECS = [
  {
    name: 'update_note',
    description:
      'Modify an existing note in the user workspace. Use mode="replace_text" for targeted edits, "append" or "prepend" to add text, or "replace" to rewrite the whole note.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'ID of the note tab to update. Omit to update the currently active note.',
        },
        mode: {
          type: 'string',
          enum: ['replace', 'append', 'prepend', 'replace_text'],
          description: 'How to apply the change to the note content.',
        },
        title: {
          type: 'string',
          description: 'Optional new title for the note.',
        },
        content: {
          type: 'string',
          description: 'Markdown content for replace, append, or prepend mode.',
        },
        findText: {
          type: 'string',
          description: 'Exact existing snippet to match when mode is replace_text.',
        },
        replaceText: {
          type: 'string',
          description: 'Replacement snippet when mode is replace_text.',
        },
        summary: {
          type: 'string',
          description: 'Short 1-line summary of the edit for the user.',
        },
      },
      required: ['mode', 'summary'],
    },
  },
  {
    name: 'create_note',
    description: 'Create a new note tab in the user workspace with a title and Markdown content.',
    parameters: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Title for the new note tab.',
        },
        content: {
          type: 'string',
          description: 'Markdown content for the new note.',
        },
        summary: {
          type: 'string',
          description: 'Short 1-line summary of what this new note contains.',
        },
      },
      required: ['title', 'content', 'summary'],
    },
  },
  {
    name: 'rename_note',
    description: 'Rename an existing note tab without changing its body.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'ID of the note tab to rename. Omit to rename the currently active note.',
        },
        title: {
          type: 'string',
          description: 'New note title.',
        },
        summary: {
          type: 'string',
          description: 'Short 1-line summary of the rename.',
        },
      },
      required: ['title', 'summary'],
    },
  },
];

export function readSystemOpenCodeGoKey(
  dbPath = path.join(os.homedir(), '.local', 'share', 'opencode', 'opencode.db')
) {
  if (!dbPath || !fs.existsSync(dbPath)) return '';
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const row = db
      .prepare(
        "SELECT value FROM credential WHERE integration_id = 'opencode-go' AND active = 1 LIMIT 1"
      )
      .get();
    if (!row || typeof row.value !== 'string') return '';
    try {
      const parsed = JSON.parse(row.value);
      const key = parsed?.key || parsed?.apiKey || parsed?.token || '';
      return typeof key === 'string' ? key.trim() : '';
    } catch {
      return row.value.trim();
    }
  } catch {
    return '';
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}

const DEFAULT_OPENCODE_PASSWORD_FILE = path.join(
  os.homedir(),
  '.config',
  'cipherpad',
  'opencode-passwords.txt'
);

export function readOpenCodeAccessPasswords(env = process.env) {
  const passwords = new Set();
  const single = typeof env.OPENCODE_ACCESS_PASSWORD === 'string'
    ? env.OPENCODE_ACCESS_PASSWORD.trim()
    : '';
  if (single) passwords.add(single);

  const multi = typeof env.OPENCODE_ACCESS_PASSWORDS === 'string'
    ? env.OPENCODE_ACCESS_PASSWORDS
    : '';
  for (const part of multi.split(/[\r\n,]+/)) {
    const trimmed = part.trim();
    if (trimmed) passwords.add(trimmed);
  }

  const configuredFile = typeof env.OPENCODE_ACCESS_PASSWORD_FILE === 'string'
    ? env.OPENCODE_ACCESS_PASSWORD_FILE.trim()
    : '';
  const passwordFile = configuredFile || (env === process.env ? DEFAULT_OPENCODE_PASSWORD_FILE : '');
  if (passwordFile && fs.existsSync(passwordFile)) {
    try {
      const content = fs.readFileSync(passwordFile, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        passwords.add(line);
      }
    } catch {
      // Ignore unreadable password file; server fails closed when passwords are missing.
    }
  }
  return Array.from(passwords);
}

export function verifyOpenCodeAccessPassword(submitted, passwords) {
  if (typeof submitted !== 'string' || !submitted || !Array.isArray(passwords) || passwords.length === 0) {
    return false;
  }
  const candidateHash = crypto.createHash('sha256').update(submitted, 'utf8').digest();
  let matched = false;
  for (const password of passwords) {
    if (typeof password !== 'string' || !password) continue;
    const expectedHash = crypto.createHash('sha256').update(password, 'utf8').digest();
    if (crypto.timingSafeEqual(candidateHash, expectedHash)) {
      matched = true;
    }
  }
  return matched;
}

function isServerKeyPasswordRequired(env, key, passwords) {
  if (!key) return false;
  return passwords.length > 0 || env.NODE_ENV === 'production';
}

function getEnvProviderKey(provider, env, systemKeyLoader, passwords = []) {
  if (provider === 'opencode') {
    const envKey = (env.OPENCODE_API_KEY || env.OPENCODE_GO_API_KEY || '').trim();
    if (envKey) return envKey;
    const allowSystemKey = env.NODE_ENV !== 'production' || passwords.length > 0;
    return allowSystemKey && typeof systemKeyLoader === 'function'
      ? systemKeyLoader()
      : '';
  }
  if (provider === 'gemini') {
    return typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  }
  if (provider === 'anthropic') {
    return typeof env.ANTHROPIC_API_KEY === 'string' ? env.ANTHROPIC_API_KEY.trim() : '';
  }
  if (provider === 'openai') {
    return typeof env.OPENAI_API_KEY === 'string' ? env.OPENAI_API_KEY.trim() : '';
  }
  return '';
}

function defaultModelForProvider(provider, env) {
  if (provider === 'opencode') {
    return (env.OPENCODE_MODEL || DEFAULT_OPENCODE_MODEL).trim();
  }
  if (provider === 'gemini') {
    return (env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
  }
  if (provider === 'anthropic') {
    return (env.ANTHROPIC_MODEL || DEFAULT_ANTHROPIC_MODEL).trim();
  }
  return (env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL).trim();
}

const nonPublicIpv4 = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
]) {
  nonPublicIpv4.addSubnet(address, prefix);
}
const globalIpv6 = new net.BlockList();
globalIpv6.addSubnet('2000::', 3, 'ipv6');
const specialIpv6 = new net.BlockList();
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  specialIpv6.addSubnet(address, prefix, 'ipv6');
}

function isPublicAddress(address) {
  if (net.isIPv4(address)) return !nonPublicIpv4.check(address);
  return net.isIPv6(address) &&
    globalIpv6.check(address, 'ipv6') && !specialIpv6.check(address, 'ipv6');
}

function isLoopbackHost(host) {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

function invalidAiAddress() {
  return new AiConfigError(400, 'INVALID_BASE_URL', 'Custom AI base URL must target a public address.');
}

export function validateCustomBaseUrl(rawUrl, { allowLocal = false } = {}) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AiConfigError(400, 'INVALID_BASE_URL', 'Custom AI base URL is invalid.');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const isLoopback = isLoopbackHost(host);
  if (parsed.protocol !== 'https:' && !(allowLocal && parsed.protocol === 'http:' && isLoopback)) {
    throw new AiConfigError(400, 'INVALID_BASE_URL', 'Custom AI base URL must use https://.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new AiConfigError(
      400, 'INVALID_BASE_URL', 'Custom AI base URL cannot include credentials, a query, or a fragment.'
    );
  }
  const isPublicHost = net.isIP(host)
    ? isPublicAddress(host)
    : host.includes('.') && !host.endsWith('.local') && !host.endsWith('.internal');
  if (!isPublicHost && !(allowLocal && isLoopback)) throw invalidAiAddress();
  return parsed.toString().replace(/\/+$/, '');
}

function providerFetch(config, fetchImpl) {
  return (url, init) => {
    // Keep redirects from forwarding keys or leaving the approved destination.
    if (!config.customBase || fetchImpl !== fetch) {
      return fetchImpl(url, { ...init, redirect: 'manual' });
    }
    const endpoint = new URL(url);
    const local = config.allowLocal && isLoopbackHost(endpoint.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, ''));
    const request = endpoint.protocol === 'https:' ? https.request : http.request;
    return new Promise((resolve, reject) => {
      const req = request(endpoint, {
        method: init.method,
        headers: init.headers,
        signal: init.signal,
        agent: false,
        lookup(host, options, callback) {
          lookup(host, { ...options, all: true }).then((addresses) => {
            // Supply the validated addresses directly to the connection.
            const allowed = addresses.filter(({ address }) => local ? isLoopbackHost(address) : isPublicAddress(address));
            if (!allowed.length) callback(invalidAiAddress());
            else if (options.all) callback(null, allowed);
            else callback(null, allowed[0].address, allowed[0].family);
          }, callback);
        },
      }, async (res) => {
        try {
          const chunks = [];
          let length = 0;
          for await (const chunk of res) {
            length += chunk.length;
            if (length > MAX_PROVIDER_RESPONSE_BYTES) {
              throw new AiConfigError(502, 'AI_PROVIDER_ERROR', 'AI provider response was too large.');
            }
            chunks.push(chunk);
          }
          const status = res.statusCode;
          const body = [204, 205, 304].includes(status) ? null : Buffer.concat(chunks);
          resolve(new Response(body, { status }));
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
      req.end(init.body);
    }).catch((err) => {
      if (err instanceof AiConfigError) throw err;
      throw new AiConfigError(502, 'AI_PROVIDER_ERROR', 'Could not reach the custom AI provider.');
    });
  };
}

const VALID_PROVIDERS = new Set(['opencode', 'gemini', 'anthropic', 'openai']);

export function getAiStatus(
  env = process.env,
  {
    systemKeyLoader = readSystemOpenCodeGoKey,
    passwordLoader = readOpenCodeAccessPasswords,
  } = {}
) {
  const passwords = typeof passwordLoader === 'function' ? passwordLoader(env) : [];
  const opencodeKey = getEnvProviderKey('opencode', env, systemKeyLoader, passwords);
  const geminiKey = getEnvProviderKey('gemini', env, systemKeyLoader, passwords);
  const anthropicKey = getEnvProviderKey('anthropic', env, systemKeyLoader, passwords);
  const openaiKey = getEnvProviderKey('openai', env, systemKeyLoader, passwords);
  const preferred =
    typeof env.AI_PROVIDER === 'string' ? env.AI_PROVIDER.trim().toLowerCase() : '';

  const keyByProvider = {
    opencode: opencodeKey,
    gemini: geminiKey,
    anthropic: anthropicKey,
    openai: openaiKey,
  };

  let defaultProvider = null;
  if (VALID_PROVIDERS.has(preferred) && keyByProvider[preferred]) {
    defaultProvider = preferred;
  } else if (opencodeKey) defaultProvider = 'opencode';
  else if (geminiKey) defaultProvider = 'gemini';
  else if (anthropicKey) defaultProvider = 'anthropic';
  else if (openaiKey) defaultProvider = 'openai';

  const defaultModel = defaultProvider ? defaultModelForProvider(defaultProvider, env) : null;

  return {
    serverConfigured: Boolean(defaultProvider),
    defaultProvider,
    defaultModel,
    availableServerProviders: ['opencode', 'gemini', 'anthropic', 'openai'].filter(
      (p) => Boolean(keyByProvider[p])
    ),
    opencodePasswordRequired: isServerKeyPasswordRequired(env, opencodeKey, passwords),
    serverAccessPasswordRequired: Boolean(defaultProvider) &&
      isServerKeyPasswordRequired(env, keyByProvider[defaultProvider], passwords),
  };
}

function resolveBaseUrl(provider, env) {
  if (provider === 'gemini') return '';
  const defaults = {
    opencode: OPENCODE_GO_BASE_URL,
    anthropic: DEFAULT_ANTHROPIC_BASE_URL,
    openai: DEFAULT_OPENAI_BASE_URL,
  };
  const envUrls = {
    opencode: env.OPENCODE_BASE_URL,
    anthropic: env.ANTHROPIC_BASE_URL,
    openai: env.OPENAI_BASE_URL,
  };
  const envUrl = envUrls[provider];
  if (typeof envUrl === 'string' && envUrl.trim()) return envUrl.trim().replace(/\/+$/, '');
  return defaults[provider];
}

export function resolveProviderConfig(
  rawConfig = {},
  env = process.env,
  {
    systemKeyLoader = readSystemOpenCodeGoKey,
    passwordLoader = readOpenCodeAccessPasswords,
  } = {}
) {
  const cfg = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
  const userKey = typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
  const requestedProvider = VALID_PROVIDERS.has(cfg.provider) ? cfg.provider : null;
  const passwords = typeof passwordLoader === 'function' ? passwordLoader(env) : [];
  const status = getAiStatus(env, { systemKeyLoader, passwordLoader });

  let provider = requestedProvider;
  if (!provider && userKey) {
    const customBase = typeof cfg.baseUrl === 'string' ? cfg.baseUrl.trim() : '';
    provider = aiProviderForKey(userKey, customBase);
  }
  if (!provider) {
    provider = status.defaultProvider;
  }
  if (!provider) {
    throw new AiConfigError(
      400,
      'AI_NOT_CONFIGURED',
      'No AI API key is configured. Add your API key in Key & Model settings or configure an API key on the server.'
    );
  }

  const configuredBaseUrl = resolveBaseUrl(provider, env);
  const requestedBaseUrl = typeof cfg.baseUrl === 'string' ? cfg.baseUrl.trim().replace(/\/+$/, '') : '';
  const customBase = provider !== 'gemini' && Boolean(requestedBaseUrl && requestedBaseUrl !== configuredBaseUrl);
  const allowLocal = env.NODE_ENV !== 'production' && env.ALLOW_LOCAL_AI_URLS === '1';
  const baseUrl = customBase ? validateCustomBaseUrl(requestedBaseUrl, { allowLocal }) : configuredBaseUrl;
  if (customBase && !userKey) {
    throw new AiConfigError(400, 'AI_NOT_CONFIGURED', 'Enter your own API key to use a custom AI endpoint.');
  }

  const apiKey = userKey || getEnvProviderKey(provider, env, systemKeyLoader, passwords);
  if (!apiKey) {
    const labels = {
      opencode: 'OpenCode Go',
      gemini: 'Gemini',
      anthropic: 'Anthropic',
      openai: 'OpenAI-compatible',
    };
    throw new AiConfigError(
      400,
      'AI_NOT_CONFIGURED',
      `No ${labels[provider]} API key is configured. Add your key in Key & Model settings or choose another provider.`
    );
  }

  // Every server-provided key needs the access password when one is configured
  // (or in production), not only the OpenCode Go key.
  if (!userKey && isServerKeyPasswordRequired(env, apiKey, passwords)) {
    assertOpenCodePassword(cfg.accessPassword, passwords);
  }

  const userModel = typeof cfg.model === 'string' ? cfg.model.trim() : '';
  const model = userModel || defaultModelForProvider(provider, env);
  return { provider, apiKey, model, baseUrl, customBase, allowLocal };
}

function assertOpenCodePassword(submittedPassword, passwords) {
  if (passwords.length === 0) {
    throw new AiConfigError(
      403,
      'OPENCODE_PASSWORD_REQUIRED',
      'Server OpenCode Go access is locked until an access password is configured on the server.'
    );
  }
  const password = typeof submittedPassword === 'string' ? submittedPassword.trim() : '';
  if (!password) {
    throw new AiConfigError(
      401,
      'OPENCODE_PASSWORD_REQUIRED',
      'Enter the OpenCode Go access password to use the server AI.'
    );
  }
  if (!verifyOpenCodeAccessPassword(password, passwords)) {
    throw new AiConfigError(
      401,
      'OPENCODE_PASSWORD_INVALID',
      'Incorrect OpenCode Go access password.'
    );
  }
}

export function authorizeOpenCodeAccess(
  body,
  {
    env = process.env,
    systemKeyLoader = readSystemOpenCodeGoKey,
    passwordLoader = readOpenCodeAccessPasswords,
  } = {}
) {
  const passwords = typeof passwordLoader === 'function' ? passwordLoader(env) : [];
  const keyByProvider = {
    opencode: getEnvProviderKey('opencode', env, systemKeyLoader, passwords),
    gemini: getEnvProviderKey('gemini', env, systemKeyLoader, passwords),
    anthropic: getEnvProviderKey('anthropic', env, systemKeyLoader, passwords),
    openai: getEnvProviderKey('openai', env, systemKeyLoader, passwords),
  };
  const preferred =
    typeof env.AI_PROVIDER === 'string' ? env.AI_PROVIDER.trim().toLowerCase() : '';
  const provider = VALID_PROVIDERS.has(preferred) && keyByProvider[preferred]
    ? preferred
    : ['opencode', 'gemini', 'anthropic', 'openai'].find((p) => keyByProvider[p]);
  const serverKey = provider ? keyByProvider[provider] : '';
  if (!serverKey) {
    throw new AiConfigError(
      400,
      'AI_NOT_CONFIGURED',
      'No server AI key is configured on the server.'
    );
  }
  if (isServerKeyPasswordRequired(env, serverKey, passwords)) {
    const submitted = body && typeof body === 'object' ? body.password : '';
    assertOpenCodePassword(submitted, passwords);
  }
  return { authorized: true };
}

export function validateChatPayload(body) {
  if (!body || typeof body !== 'object') {
    return { error: 'Request body must be a JSON object.' };
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return { error: 'messages must be a non-empty array.' };
  }
  if (body.messages.length > MAX_MESSAGES) {
    return { error: `At most ${MAX_MESSAGES} messages can be sent per request.` };
  }

  const messages = [];
  for (const msg of body.messages) {
    if (!msg || typeof msg !== 'object') return { error: 'Invalid message object.' };
    if (msg.role !== 'user' && msg.role !== 'assistant') {
      return { error: 'Message role must be user or assistant.' };
    }
    if (typeof msg.content !== 'string' || !msg.content.trim()) {
      return { error: 'Message content must be a non-empty string.' };
    }
    if (msg.content.length > MAX_MESSAGE_CHARS) {
      return { error: `Individual messages cannot exceed ${MAX_MESSAGE_CHARS} characters.` };
    }
    messages.push({ role: msg.role, content: msg.content });
  }

  if (messages[messages.length - 1].role !== 'user') {
    return { error: 'Last message must be from user.' };
  }

  const rawCtx = body.context && typeof body.context === 'object' ? body.context : {};
  const scope =
    rawCtx.scope === 'all' || rawCtx.scope === 'none' || rawCtx.scope === 'active'
      ? rawCtx.scope
      : 'active';
  const activeTabId = typeof rawCtx.activeTabId === 'string' ? rawCtx.activeTabId : '';
  const selection =
    typeof rawCtx.selection === 'string' ? rawCtx.selection.slice(0, 20_000) : '';

  const tabs = [];
  let totalChars = selection.length;
  if (scope !== 'none' && Array.isArray(rawCtx.tabs)) {
    for (const tab of rawCtx.tabs.slice(0, MAX_TABS_IN_CONTEXT)) {
      if (!tab || typeof tab !== 'object') continue;
      if (
        typeof tab.id !== 'string' ||
        typeof tab.title !== 'string' ||
        typeof tab.content !== 'string'
      ) {
        continue;
      }
      const remaining = MAX_CONTEXT_CHARS - totalChars;
      if (remaining <= 0) break;
      const clippedContent = tab.content.slice(0, remaining);
      totalChars += clippedContent.length;
      tabs.push({
        id: tab.id.slice(0, 120),
        title: tab.title.slice(0, 500),
        content: clippedContent,
        truncated: clippedContent.length < tab.content.length,
      });
    }
  }

  const sessionId =
    typeof body.sessionId === 'string' && body.sessionId.trim()
      ? body.sessionId.trim().slice(0, 128)
      : `cipherpad-${crypto.randomUUID()}`;

  return {
    messages,
    context: { scope, activeTabId, selection, tabs },
    providerConfig: body.providerConfig,
    sessionId,
  };
}

export function buildSystemPrompt(context) {
  const parts = [
    'You are the built-in AI assistant inside CipherPad, a Markdown/Obsidian/LaTeX/Mermaid notes workspace.',
    'Behave like a capable, natural conversational chatbot: answer general questions freely using your full knowledge, brainstorm, explain topics, write code, math, or diagrams—not just questions limited to the note text.',
    'You also have access to the workspace notes below (when shared) and tools to edit or create notes directly.',
    'When the user asks you to write, rewrite, update, append, fix, organize, rename, or create a note, call the appropriate tool (update_note, create_note, or rename_note) AND include a concise conversational reply explaining what you prepared.',
    'When writing notes or math, preserve CipherPad conventions: clean Markdown, Obsidian callouts (> [!note]), ==highlights==, [[wikilinks]], KaTeX ($...$ / $$...$$), and fenced ```mermaid``` blocks.',
    'Render content directly in chat. Use $...$ for inline equations and $$...$$ on separate lines for display equations. Put each diagram in its own fenced mermaid block, outside any enclosing Markdown code fence. Prefer a top-down layout for wide diagrams so they fit the chat panel.',
    'For Notion-style formatting, use Markdown headings, tables, and task lists, Obsidian callouts or plain <aside> blocks, and <details> with a <summary> for toggles. Leave blank lines around Markdown inside a toggle.',
    'Only call note-modification tools when the user asks to change, add, format, or create note content. For normal questions or discussion, just answer conversationally without calling tools.',
  ];

  if (context.scope === 'none') {
    parts.push('Context mode: General chat only (no note text was shared in this turn).');
  } else if (context.tabs.length > 0) {
    parts.push(`Context mode: ${context.scope === 'all' ? 'All workspace notes' : 'Active note'}.`);
    if (context.activeTabId) {
      parts.push(`Active note tabId: ${context.activeTabId}`);
    }
    for (const tab of context.tabs) {
      const marker = tab.id === context.activeTabId ? ' [ACTIVE]' : '';
      const truncNote = tab.truncated ? ' (truncated)' : '';
      parts.push(
        `\n--- NOTE${marker} (tabId: ${tab.id}) ---\nTitle: ${tab.title || 'Untitled'}${truncNote}\nContent:\n${tab.content || '(empty)'}\n--- END NOTE ---`
      );
    }
  } else {
    parts.push('Context mode: Active note is empty.');
  }

  if (context.selection.trim()) {
    parts.push(`\nCurrently selected text in the editor:\n\`\`\`\n${context.selection}\n\`\`\``);
  }

  return parts.join('\n');
}

function normalizeToolAction(name, rawArgs) {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  const id = crypto.randomUUID();

  if (name === 'update_note') {
    const mode =
      args.mode === 'replace' ||
      args.mode === 'append' ||
      args.mode === 'prepend' ||
      args.mode === 'replace_text'
        ? args.mode
        : 'replace';
    return {
      id,
      type: 'update_note',
      ...(typeof args.tabId === 'string' && args.tabId.trim() ? { tabId: args.tabId.trim().slice(0, 100) } : {}),
      mode,
      ...(typeof args.title === 'string' ? { title: args.title.slice(0, 500) } : {}),
      ...(typeof args.content === 'string' ? { content: args.content.slice(0, MAX_ACTION_CONTENT_CHARS) } : {}),
      ...(typeof args.findText === 'string' ? { findText: args.findText.slice(0, MAX_ACTION_CONTENT_CHARS) } : {}),
      ...(typeof args.replaceText === 'string' ? { replaceText: args.replaceText.slice(0, MAX_ACTION_CONTENT_CHARS) } : {}),
      summary:
        typeof args.summary === 'string' && args.summary.trim()
          ? args.summary.trim().slice(0, 200)
          : 'Update note content',
      status: 'pending',
    };
  }

  if (name === 'create_note') {
    return {
      id,
      type: 'create_note',
      title:
        typeof args.title === 'string' && args.title.trim()
          ? args.title.trim().slice(0, 500)
          : 'Untitled AI Note',
      content: typeof args.content === 'string' ? args.content.slice(0, MAX_ACTION_CONTENT_CHARS) : '',
      summary:
        typeof args.summary === 'string' && args.summary.trim()
          ? args.summary.trim().slice(0, 200)
          : 'Create new note',
      status: 'pending',
    };
  }

  if (name === 'rename_note') {
    return {
      id,
      type: 'rename_note',
      ...(typeof args.tabId === 'string' && args.tabId.trim() ? { tabId: args.tabId.trim().slice(0, 100) } : {}),
      title:
        typeof args.title === 'string' && args.title.trim()
          ? args.title.trim().slice(0, 500)
          : 'Untitled',
      summary:
        typeof args.summary === 'string' && args.summary.trim()
          ? args.summary.trim().slice(0, 200)
          : 'Rename note',
      status: 'pending',
    };
  }

  return null;
}

export function sanitizeProviderError(rawMessage, secrets = []) {
  let message = typeof rawMessage === 'string' ? rawMessage : '';
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) {
      message = message.split(secret).join('[redacted]');
    }
  }
  message = message
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\b(sk-ant-[A-Za-z0-9_-]+|sk-[A-Za-z0-9_-]+|AIza[0-9A-Za-z_-]+|oc_[A-Za-z0-9_-]+)\b/g, '[redacted]');
  return message.slice(0, 300);
}

async function parseProviderJson(res, fallbackMsg, secrets = []) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const rawMessage = data?.error?.message || data?.message || `${fallbackMsg} (${res.status}).`;
    const errMsg = sanitizeProviderError(
      typeof rawMessage === 'string' ? rawMessage : fallbackMsg,
      secrets
    );
    throw new AiConfigError(
      res.status >= 400 && res.status < 500 ? res.status : 502,
      'AI_PROVIDER_ERROR',
      errMsg
    );
  }
  return data;
}

function buildOpenAiHeaders(provider, apiKey, baseUrl, sessionId) {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (provider === 'opencode' || baseUrl.includes('opencode.ai')) {
    headers['User-Agent'] = 'cipherpad/1.0';
    if (sessionId) {
      headers['x-opencode-session'] = sessionId;
    }
  }
  return headers;
}

function answeredModel(requested, reported) {
  const model = typeof reported === 'string' ? reported.trim() : '';
  return (model || requested).slice(0, 256);
}

async function callGemini({ apiKey, model, systemPrompt, messages, effort, fetchImpl }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const payload = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    tools: [
      {
        functionDeclarations: TOOL_SPECS.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        })),
      },
    ],
  };
  if (effort) {
    const thinkingConfig = /^(?:models\/)?gemini-2\.5/.test(model)
      ? { thinkingBudget: { low: 1024, medium: 4096, high: 8192 }[effort] }
      : { thinkingLevel: effort.toUpperCase() };
    payload.generationConfig = { thinkingConfig };
  }

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(effort ? REASONING_TIMEOUT_MS : REQUEST_TIMEOUT_MS),
  });

  const data = await parseProviderJson(res, 'Gemini request failed', [apiKey]);
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) {
    throw new AiConfigError(502, 'AI_PROVIDER_ERROR', 'Gemini returned an empty response.');
  }

  const textChunks = [];
  const actions = [];
  for (const part of parts) {
    if (part.thought !== true && typeof part.text === 'string' && part.text.trim()) {
      textChunks.push(part.text);
    }
    if (part.functionCall && typeof part.functionCall.name === 'string' && actions.length < MAX_ACTION_COUNT) {
      const action = normalizeToolAction(part.functionCall.name, part.functionCall.args);
      if (action) actions.push(action);
    }
  }

  const reply = (
    textChunks.join('\n\n').trim() ||
    (actions.length > 0
      ? 'Prepared the note update below.'
      : 'I could not generate a reply for that prompt.')
  ).slice(0, MAX_REPLY_CHARS);

  return { reply, actions, provider: 'gemini', model: answeredModel(model, data.modelVersion) };
}

async function callAnthropic({ apiKey, model, baseUrl, systemPrompt, messages, effort, fetchImpl }) {
  const url = `${baseUrl}/messages`;
  const payload = {
    model,
    max_tokens: 4096,
    system: systemPrompt,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    tools: TOOL_SPECS.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    })),
  };
  if (effort) {
    payload.max_tokens = effort === 'max' || effort === 'xhigh' ? 16_384 : 8192;
    payload.output_config = { effort };
    if (!model.startsWith('claude-opus-4-5')) payload.thinking = { type: 'adaptive' };
  }

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(effort ? REASONING_TIMEOUT_MS : REQUEST_TIMEOUT_MS),
  });

  const data = await parseProviderJson(res, 'Anthropic request failed', [apiKey]);
  const contentBlocks = data?.content;
  if (!Array.isArray(contentBlocks)) {
    throw new AiConfigError(502, 'AI_PROVIDER_ERROR', 'Anthropic returned an empty response.');
  }

  const textChunks = [];
  const actions = [];
  for (const block of contentBlocks) {
    if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      textChunks.push(block.text);
    } else if (block?.type === 'tool_use' && typeof block.name === 'string' && actions.length < MAX_ACTION_COUNT) {
      const action = normalizeToolAction(block.name, block.input);
      if (action) actions.push(action);
    }
  }

  const reply = (
    textChunks.join('\n\n').trim() ||
    (actions.length > 0
      ? 'Prepared the note update below.'
      : 'I could not generate a reply for that prompt.')
  ).slice(0, MAX_REPLY_CHARS);

  return { reply, actions, provider: 'anthropic', model: answeredModel(model, data.model) };
}

async function callOpenAiCompatible({
  provider,
  apiKey,
  model,
  baseUrl,
  systemPrompt,
  messages,
  sessionId,
  effort,
  fetchImpl,
}) {
  const url = `${baseUrl}/chat/completions`;
  const payload = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      ...messages.map((m) => ({ role: m.role, content: m.content })),
    ],
    tools: TOOL_SPECS.map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    })),
    tool_choice: 'auto',
  };
  if (effort) {
    const host = aiEndpointHost(baseUrl);
    if (host === 'openrouter.ai') {
      payload.reasoning = { effort };
    } else {
      payload.reasoning_effort = effort;
      if (host === 'api.deepseek.com') payload.thinking = { type: 'enabled' };
    }
  }

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: buildOpenAiHeaders(provider, apiKey, baseUrl, sessionId),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(effort ? REASONING_TIMEOUT_MS : REQUEST_TIMEOUT_MS),
  });

  const data = await parseProviderJson(res, 'AI provider request failed', [apiKey]);
  const message = data?.choices?.[0]?.message;
  if (!message) {
    throw new AiConfigError(502, 'AI_PROVIDER_ERROR', 'AI provider returned an empty response.');
  }

  const actions = [];
  if (Array.isArray(message.tool_calls)) {
    for (const tc of message.tool_calls) {
      if (actions.length >= MAX_ACTION_COUNT) break;
      const fnName = tc?.function?.name;
      if (typeof fnName !== 'string') continue;
      let parsedArgs = {};
      if (typeof tc.function.arguments === 'string' && tc.function.arguments.trim()) {
        try {
          parsedArgs = JSON.parse(tc.function.arguments);
        } catch {
          continue;
        }
      }
      const action = normalizeToolAction(fnName, parsedArgs);
      if (action) actions.push(action);
    }
  }

  const reply = (
    (typeof message.content === 'string' ? message.content.trim() : '') ||
    (actions.length > 0
      ? 'Prepared the note update below.'
      : 'I could not generate a reply for that prompt.')
  ).slice(0, MAX_REPLY_CHARS);

  return { reply, actions, provider, model: answeredModel(model, data.model) };
}

export async function fetchAiModels(
  body,
  {
    env = process.env,
    fetchImpl = fetch,
    systemKeyLoader = readSystemOpenCodeGoKey,
    passwordLoader = readOpenCodeAccessPasswords,
  } = {}
) {
  const rawConfig = body && typeof body === 'object' ? body.providerConfig : {};
  const config = resolveProviderConfig(rawConfig, env, { systemKeyLoader, passwordLoader });
  const request = providerFetch(config, fetchImpl);

  if (config.provider === 'gemini') {
    const res = await request('https://generativelanguage.googleapis.com/v1beta/models', {
      method: 'GET',
      headers: { 'x-goog-api-key': config.apiKey },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const data = await parseProviderJson(res, 'Failed to fetch Gemini models', [config.apiKey]);
    const rawModels = Array.isArray(data.models) ? data.models : [];
    const models = rawModels
      .filter(
        (m) =>
          typeof m?.name === 'string' &&
          (!Array.isArray(m.supportedGenerationMethods) ||
            m.supportedGenerationMethods.includes('generateContent'))
      )
      .map((m) => {
        const id = m.name.replace(/^models\//, '');
        return {
          id,
          name: typeof m.displayName === 'string' && m.displayName ? m.displayName : id,
          free: false,
        };
      })
      .sort((a, b) => a.id.localeCompare(b.id));

    return {
      provider: config.provider,
      models,
      defaultModel: defaultModelForProvider('gemini', env),
    };
  }

  if (config.provider === 'anthropic') {
    const res = await request(`${config.baseUrl}/models`, {
      method: 'GET',
      headers: {
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const data = await parseProviderJson(res, 'Failed to fetch Anthropic models', [config.apiKey]);
    const rawModels = Array.isArray(data.data) ? data.data : [];
    const models = rawModels
      .filter((m) => typeof m?.id === 'string' && m.id.trim())
      .map((m) => ({
        id: m.id.trim(),
        name:
          typeof m.display_name === 'string' && m.display_name.trim()
            ? m.display_name.trim()
            : m.id.trim(),
        free: false,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));

    return {
      provider: config.provider,
      models,
      defaultModel: defaultModelForProvider('anthropic', env),
    };
  }

  const res = await request(`${config.baseUrl}/models`, {
    method: 'GET',
    headers: buildOpenAiHeaders(config.provider, config.apiKey, config.baseUrl),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const data = await parseProviderJson(res, 'Failed to fetch models', [config.apiKey]);
  const rawModels = Array.isArray(data.data) ? data.data : [];
  const models = rawModels
    .filter((m) => typeof m?.id === 'string' && m.id.trim())
    .map((m) => ({
      id: m.id.trim(),
      name: typeof m.name === 'string' && m.name.trim() ? m.name.trim() : m.id.trim(),
      free: /free/i.test(m.id),
    }))
    .sort((a, b) => {
      if (a.free !== b.free) return a.free ? -1 : 1;
      return a.id.localeCompare(b.id);
    });

  return {
    provider: config.provider,
    models,
    defaultModel: defaultModelForProvider(config.provider, env),
  };
}

export async function runAiChat(
  body,
  {
    env = process.env,
    fetchImpl = fetch,
    systemKeyLoader = readSystemOpenCodeGoKey,
    passwordLoader = readOpenCodeAccessPasswords,
  } = {}
) {
  const validated = validateChatPayload(body);
  if (validated.error) {
    throw new AiConfigError(400, 'VALIDATION_ERROR', validated.error);
  }

  const config = resolveProviderConfig(validated.providerConfig, env, {
    systemKeyLoader,
    passwordLoader,
  });
  const requestedEffort = validated.providerConfig?.reasoningEffort;
  const effort = requestedEffort === 'auto' || requestedEffort === undefined ? null : requestedEffort;
  if (effort !== null && !aiReasoningEfforts(config).includes(effort)) {
    throw new AiConfigError(
      400,
      'UNSUPPORTED_REASONING_EFFORT',
      'This model does not support the selected reasoning effort. Choose an available level or Model default in AI Assistant settings.',
    );
  }
  const request = providerFetch(config, fetchImpl);
  const systemPrompt = buildSystemPrompt(validated.context);

  if (config.provider === 'gemini') {
    return callGemini({
      apiKey: config.apiKey,
      model: config.model,
      systemPrompt,
      messages: validated.messages,
      effort,
      fetchImpl: request,
    });
  }

  if (config.provider === 'anthropic') {
    return callAnthropic({
      apiKey: config.apiKey,
      model: config.model,
      baseUrl: config.baseUrl,
      systemPrompt,
      messages: validated.messages,
      effort,
      fetchImpl: request,
    });
  }

  return callOpenAiCompatible({
    provider: config.provider,
    apiKey: config.apiKey,
    model: config.model,
    baseUrl: config.baseUrl,
    systemPrompt,
    messages: validated.messages,
    sessionId: validated.sessionId,
    effort,
    fetchImpl: request,
  });
}

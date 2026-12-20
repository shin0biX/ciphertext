import type { PadPayload } from './types';

export const PBKDF2_ITERATIONS = 310_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

export class DecryptionError extends Error {
  constructor(message = 'Incorrect password or corrupted pad data.') {
    super(message);
    this.name = 'DecryptionError';
  }
}

export interface DerivedSecrets {
  encKey: CryptoKey;
  verifier: string;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function fromBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateSalt(): string {
  const bytes = new Uint8Array(SALT_BYTES);
  globalThis.crypto.getRandomValues(bytes);
  return toBase64(bytes);
}

function getAad(slug: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(`cipherpad:v1:${slug}`);
  const buffer = new ArrayBuffer(encoded.byteLength);
  const view = new Uint8Array(buffer);
  view.set(encoded);
  return view;
}

export async function derivePadSecrets(
  password: string,
  saltBase64: string,
  iterations = PBKDF2_ITERATIONS
): Promise<DerivedSecrets> {
  const subtle = globalThis.crypto.subtle;
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const saltBytes = fromBase64(saltBase64);
  const derivedBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    512
  );

  const fullBytes = new Uint8Array(derivedBits);
  const encKeyBytes = fullBytes.slice(0, 32);
  const verifierBytes = fullBytes.slice(32, 64);

  const encKey = await subtle.importKey(
    'raw',
    encKeyBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  return {
    encKey,
    verifier: toBase64(verifierBytes),
  };
}

export async function encryptPadPayload(
  payload: PadPayload,
  encKey: CryptoKey,
  slug: string
): Promise<{ iv: string; ciphertext: string }> {
  const subtle = globalThis.crypto.subtle;
  const ivBuffer = new ArrayBuffer(IV_BYTES);
  const iv = new Uint8Array(ivBuffer);
  globalThis.crypto.getRandomValues(iv);

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: getAad(slug),
    },
    encKey,
    plaintext
  );

  return {
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted)),
  };
}

export const MAX_TABS = 200;
export const MAX_TITLE_LENGTH = 500;
export const MAX_CONTENT_LENGTH = 1_000_000;
export const MAX_FOLDER_LENGTH = 200;
export const MAX_AI_CHAT_MESSAGES = 200;
export const MAX_AI_MESSAGE_CHARS = 100_000;
/** Matches the server's per-message limit for one AI request. */
export const MAX_AI_REQUEST_CHARS = 32_000;
export const MAX_AI_ACTIONS = 20;
/** Stays below the server's 2,000,000-character ciphertext base64 limit. */
export const MAX_PAD_PLAINTEXT_BYTES = 1_450_000;

export function isValidAiAction(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false;
  const a = item as Record<string, unknown>;
  if (typeof a.id !== 'string' || !a.id || a.id.length > 100) return false;
  if (typeof a.summary !== 'string' || a.summary.length > 500) return false;
  if (
    a.status !== 'pending' &&
    a.status !== 'applied' &&
    a.status !== 'reverted' &&
    a.status !== 'dismissed'
  ) {
    return false;
  }
  if (a.type === 'update_note') {
    return (
      (a.mode === 'replace' || a.mode === 'append' || a.mode === 'prepend' || a.mode === 'replace_text') &&
      (a.title === undefined || (typeof a.title === 'string' && a.title.length <= MAX_TITLE_LENGTH)) &&
      (a.content === undefined || (typeof a.content === 'string' && a.content.length <= MAX_CONTENT_LENGTH)) &&
      (a.findText === undefined || (typeof a.findText === 'string' && a.findText.length <= MAX_CONTENT_LENGTH)) &&
      (a.replaceText === undefined || (typeof a.replaceText === 'string' && a.replaceText.length <= MAX_CONTENT_LENGTH))
    );
  }
  if (a.type === 'create_note') {
    return (
      typeof a.title === 'string' &&
      a.title.length <= MAX_TITLE_LENGTH &&
      typeof a.content === 'string' &&
      a.content.length <= MAX_CONTENT_LENGTH
    );
  }
  if (a.type === 'rename_note') {
    return typeof a.title === 'string' && a.title.length <= MAX_TITLE_LENGTH;
  }
  return false;
}

function aiChatValidationError(raw: unknown): string | null {
  if (raw === undefined) return null;
  if (!Array.isArray(raw)) return 'AI chat history has an invalid format.';
  if (raw.length > MAX_AI_CHAT_MESSAGES) {
    return `AI chat history has too many messages (max ${MAX_AI_CHAT_MESSAGES}).`;
  }
  for (const item of raw) {
    if (!item || typeof item !== 'object') return 'AI chat history has an invalid message.';
    const msg = item as Record<string, unknown>;
    if (typeof msg.id !== 'string' || !msg.id || msg.id.length > 100) {
      return 'AI chat history has an invalid message id.';
    }
    if (msg.role !== 'user' && msg.role !== 'assistant') {
      return 'AI chat history has an invalid message role.';
    }
    if (typeof msg.content !== 'string') return 'AI chat history has invalid message text.';
    if (msg.content.length > MAX_AI_MESSAGE_CHARS) {
      return `An AI chat message is too long (max ${MAX_AI_MESSAGE_CHARS.toLocaleString('en-US')} characters).`;
    }
    if (typeof msg.createdAt !== 'number' || !Number.isFinite(msg.createdAt)) {
      return 'AI chat history has an invalid timestamp.';
    }
    if (msg.model !== undefined && !isValidAiModelId(msg.model)) {
      return 'AI chat history has an invalid model name.';
    }
    if (msg.actions !== undefined) {
      if (!Array.isArray(msg.actions)) return 'AI chat history has invalid actions.';
      if (msg.actions.length > MAX_AI_ACTIONS) {
        return `An AI message has too many actions (max ${MAX_AI_ACTIONS}).`;
      }
      if (!msg.actions.every(isValidAiAction)) return 'AI chat history has an invalid action.';
    }
  }
  return null;
}

export function isValidAiModelId(model: unknown): model is string {
  return typeof model === 'string' && model.length <= 256 && model.trim().length > 0;
}

/** Returns a user-facing reason when a workspace payload cannot be decrypted later, or null when valid. */
export function validatePadPayloadDetailed(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== 'object') return 'Workspace data has an invalid format.';
  const p = parsed as Record<string, unknown>;
  if (p.version !== 1) return 'Unsupported workspace version.';
  if (!Array.isArray(p.tabs) || p.tabs.length === 0) {
    return 'The workspace must contain at least one note.';
  }
  if (p.tabs.length > MAX_TABS) {
    return `The workspace has too many notes (max ${MAX_TABS}).`;
  }
  const ids = new Set<string>();
  for (const item of p.tabs) {
    if (!item || typeof item !== 'object') return 'A note has an invalid format.';
    const tab = item as Record<string, unknown>;
    if (typeof tab.id !== 'string' || !tab.id || tab.id.length > 100 || ids.has(tab.id)) {
      return 'A note has an invalid or duplicate id.';
    }
    if (typeof tab.title !== 'string') return 'A note has an invalid title.';
    if (tab.title.length > MAX_TITLE_LENGTH) {
      return `A note title is too long (max ${MAX_TITLE_LENGTH} characters).`;
    }
    if (typeof tab.content !== 'string') return 'A note has invalid content.';
    if (tab.content.length > MAX_CONTENT_LENGTH) {
      return `The note "${tab.title || 'Untitled'}" is too long (max ${MAX_CONTENT_LENGTH.toLocaleString('en-US')} characters).`;
    }
    if (typeof tab.updatedAt !== 'number' || !Number.isFinite(tab.updatedAt)) {
      return 'A note has an invalid timestamp.';
    }
    if (tab.folder !== undefined && (typeof tab.folder !== 'string' || tab.folder.length > MAX_FOLDER_LENGTH)) {
      return `A folder name is too long (max ${MAX_FOLDER_LENGTH} characters).`;
    }
    ids.add(tab.id);
  }
  const chatError = aiChatValidationError(p.aiChat);
  if (chatError) return chatError;
  if (typeof p.activeTabId !== 'string' || !ids.has(p.activeTabId)) {
    return 'The active note is missing from the workspace.';
  }
  return null;
}

/** Checks structure and encrypted-size headroom before saving a workspace. */
export function validatePadPayloadForSave(payload: PadPayload): string | null {
  const structural = validatePadPayloadDetailed(payload);
  if (structural) return structural;
  const bytes = new TextEncoder().encode(JSON.stringify(payload)).length;
  if (bytes > MAX_PAD_PLAINTEXT_BYTES) {
    return `Workspace is too large to save (${(bytes / 1_000_000).toFixed(2)} MB, max ${(MAX_PAD_PLAINTEXT_BYTES / 1_000_000).toFixed(2)} MB). Shorten notes or clear AI chat history.`;
  }
  return null;
}

function isValidPayload(parsed: unknown): parsed is PadPayload {
  return validatePadPayloadDetailed(parsed) === null;
}

export async function decryptPadPayload(
  ciphertextBase64: string,
  ivBase64: string,
  encKey: CryptoKey,
  slug: string
): Promise<PadPayload> {
  const subtle = globalThis.crypto.subtle;
  try {
    const decrypted = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: fromBase64(ivBase64),
        additionalData: getAad(slug),
      },
      encKey,
      fromBase64(ciphertextBase64)
    );

    const json = new TextDecoder().decode(decrypted);
    const parsed: unknown = JSON.parse(json);
    if (!isValidPayload(parsed)) {
      throw new DecryptionError('Decrypted payload has an invalid format.');
    }
    return parsed;
  } catch (err) {
    if (err instanceof DecryptionError) throw err;
    throw new DecryptionError();
  }
}

const WORDS_A = [
  'amber', 'cedar', 'cinder', 'cobalt', 'drift', 'ember', 'frost', 'glacier',
  'harbor', 'ivory', 'jasper', 'lunar', 'meadow', 'mist', 'nordic', 'onyx',
  'quartz', 'ridge', 'sable', 'silver', 'slate', 'solstice', 'timber', 'velvet',
];

const WORDS_B = [
  'atlas', 'beacon', 'brook', 'canyon', 'cipher', 'cloud', 'comet', 'delta',
  'echo', 'falcon', 'fjord', 'haven', 'horizon', 'isle', 'lantern', 'ledger',
  'lotus', 'nimbus', 'orbit', 'pebble', 'pulse', 'quill', 'summit', 'vault',
];

export function generateRandomSlug(): string {
  const rand = new Uint32Array(3);
  globalThis.crypto.getRandomValues(rand);
  const a = WORDS_A[rand[0] % WORDS_A.length];
  const b = WORDS_B[rand[1] % WORDS_B.length];
  const num = String(1000 + (rand[2] % 9000));
  return `${a}-${b}-${num}`;
}

export function normalizeClientSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._-]/g, '');
}

export function isValidSlug(slug: string): boolean {
  const reserved = new Set(['api', 'assets', 'health', 'favicon.ico', 'index.html', 'robots.txt']);
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(slug) && !reserved.has(slug);
}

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
const MAX_TITLE_LENGTH = 500;
const MAX_CONTENT_LENGTH = 1_000_000;
export const MAX_AI_CHAT_MESSAGES = 200;
const MAX_AI_MESSAGE_CHARS = 100_000;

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

function isValidAiChat(raw: unknown): boolean {
  if (raw === undefined) return true;
  if (!Array.isArray(raw) || raw.length > MAX_AI_CHAT_MESSAGES) return false;
  for (const item of raw) {
    if (!item || typeof item !== 'object') return false;
    const msg = item as Record<string, unknown>;
    if (typeof msg.id !== 'string' || !msg.id || msg.id.length > 100) return false;
    if (msg.role !== 'user' && msg.role !== 'assistant') return false;
    if (typeof msg.content !== 'string' || msg.content.length > MAX_AI_MESSAGE_CHARS) return false;
    if (typeof msg.createdAt !== 'number' || !Number.isFinite(msg.createdAt)) return false;
    if (msg.model !== undefined && !isValidAiModelId(msg.model)) return false;
    if (msg.actions !== undefined) {
      if (!Array.isArray(msg.actions) || msg.actions.length > 20) return false;
      if (!msg.actions.every(isValidAiAction)) return false;
    }
  }
  return true;
}

export function isValidAiModelId(model: unknown): model is string {
  return typeof model === 'string' && model.length <= 256 && model.trim().length > 0;
}

function isValidPayload(parsed: unknown): parsed is PadPayload {
  if (!parsed || typeof parsed !== 'object') return false;
  const p = parsed as Record<string, unknown>;
  if (
    p.version !== 1 ||
    !Array.isArray(p.tabs) ||
    p.tabs.length === 0 ||
    p.tabs.length > MAX_TABS
  ) {
    return false;
  }
  const ids = new Set<string>();
  for (const item of p.tabs) {
    if (!item || typeof item !== 'object') return false;
    const tab = item as Record<string, unknown>;
    if (typeof tab.id !== 'string' || !tab.id || tab.id.length > 100 || ids.has(tab.id)) {
      return false;
    }
    if (typeof tab.title !== 'string' || tab.title.length > MAX_TITLE_LENGTH) return false;
    if (typeof tab.content !== 'string' || tab.content.length > MAX_CONTENT_LENGTH) return false;
    if (typeof tab.updatedAt !== 'number' || !Number.isFinite(tab.updatedAt)) return false;
    if (tab.folder !== undefined && (typeof tab.folder !== 'string' || tab.folder.length > 200)) {
      return false;
    }
    ids.add(tab.id);
  }
  if (!isValidAiChat(p.aiChat)) return false;
  return typeof p.activeTabId === 'string' && ids.has(p.activeTabId);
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
  const reserved = new Set(['api', 'assets', 'health', 'favicon.ico', 'robots.txt']);
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(slug) && !reserved.has(slug);
}

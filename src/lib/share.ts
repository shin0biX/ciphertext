import { PBKDF2_ITERATIONS, fromBase64, generateSalt, toBase64 } from './crypto';
import type { EncryptedShareRecord, NoteTab, SharedNotePayload } from './types';

const SHARE_AAD_PREFIX = 'cipherpad-share:v1:';

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(length);
  const bytes = new Uint8Array(buffer);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function getAad(shareId: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(`${SHARE_AAD_PREFIX}${shareId}`);
  const buffer = new ArrayBuffer(encoded.byteLength);
  const view = new Uint8Array(buffer);
  view.set(encoded);
  return view;
}

export function generateShareId(): string {
  const bytes = randomBytes(16);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Secret token for revoking a share; only its hash is stored on the server. */
export function generateShareDeleteToken(): string {
  return toBase64(randomBytes(32));
}

async function importShareKey(keyBytes: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function deriveShareKeyFromPassword(password: string, saltBase64: string): Promise<CryptoKey> {
  const subtle = globalThis.crypto.subtle;
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: fromBase64(saltBase64),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return importShareKey(new Uint8Array(bits) as Uint8Array<ArrayBuffer>);
}

export interface EncryptedShareUpload {
  id: string;
  salt: string;
  iv: string;
  ciphertext: string;
}

export class ShareDecryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShareDecryptionError';
  }
}

/**
 * Encrypts a note in the browser. Without a password, the random key goes in
 * the link fragment (#...) and never reaches the server. With a password, the
 * key is derived from the password and the salt stored with the share.
 */
export async function encryptSharedNote(
  tab: Pick<NoteTab, 'title' | 'content'>,
  password?: string
): Promise<{ upload: EncryptedShareUpload; directKey: string | null }> {
  const id = generateShareId();
  let salt = '';
  let key: CryptoKey;
  let directKey: string | null = null;

  if (password) {
    salt = generateSalt();
    key = await deriveShareKeyFromPassword(password, salt);
  } else {
    const keyBytes = randomBytes(32);
    directKey = toBase64(keyBytes);
    key = await importShareKey(keyBytes);
  }

  const iv = randomBytes(12);
  const payload: SharedNotePayload = {
    title: tab.title || 'Untitled',
    content: tab.content,
    createdAt: Date.now(),
  };
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: getAad(id) },
    key,
    new TextEncoder().encode(JSON.stringify(payload))
  );

  return {
    upload: {
      id,
      salt,
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(encrypted)),
    },
    directKey,
  };
}

export function buildShareUrl(shareId: string, directKey: string | null): string {
  const base = `${window.location.origin}/s/${shareId}`;
  return directKey ? `${base}#${directKey}` : base;
}

export async function decryptSharedNote(
  record: EncryptedShareRecord,
  secret: { directKey?: string; password?: string }
): Promise<SharedNotePayload> {
  let key: CryptoKey;
  if (record.salt) {
    if (!secret.password) throw new ShareDecryptionError('This note needs a password.');
    key = await deriveShareKeyFromPassword(secret.password, record.salt);
  } else {
    if (!secret.directKey) {
      throw new ShareDecryptionError('This link is missing its key. Ask for the full link again.');
    }
    try {
      key = await importShareKey(fromBase64(secret.directKey));
    } catch {
      throw new ShareDecryptionError('This link key is not valid.');
    }
  }

  try {
    const decrypted = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: fromBase64(record.iv),
        additionalData: getAad(record.id),
      },
      key,
      fromBase64(record.ciphertext)
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as Partial<SharedNotePayload>;
    if (!parsed || typeof parsed.title !== 'string' || typeof parsed.content !== 'string') {
      throw new Error('Invalid share payload.');
    }
    return {
      title: parsed.title,
      content: parsed.content,
      createdAt:
        typeof parsed.createdAt === 'number' && Number.isFinite(parsed.createdAt)
          ? parsed.createdAt
          : record.createdAt,
    };
  } catch {
    throw new ShareDecryptionError(
      record.salt ? 'Incorrect password.' : 'Could not decrypt this shared note.'
    );
  }
}

import { describe, expect, it } from 'vitest';
import {
  DecryptionError,
  decryptPadPayload,
  derivePadSecrets,
  encryptPadPayload,
  generateSalt,
  isValidSlug,
  normalizeClientSlug,
} from './crypto';
import type { PadPayload } from './types';

describe('Zero-knowledge Web Crypto layer', () => {
  it('encrypts and decrypts a multi-tab payload round-trip', async () => {
    const slug = 'my-private-notes';
    const salt = generateSalt();
    const secrets = await derivePadSecrets('correct-horse-battery-staple', salt, 10_000);

    const payload: PadPayload = {
      version: 1,
      activeTabId: 'tab-1',
      tabs: [
        { id: 'tab-1', title: 'Todo', content: '# Secret Plan\n- Ship CipherPad', updatedAt: 1000 },
        { id: 'tab-2', title: 'Keys', content: 'recovery notes', updatedAt: 1001 },
      ],
    };

    const { iv, ciphertext } = await encryptPadPayload(payload, secrets.encKey, slug);
    const decrypted = await decryptPadPayload(ciphertext, iv, secrets.encKey, slug);

    expect(decrypted).toEqual(payload);
  });

  it('rejects wrong password and cross-slug ciphertext swapping', async () => {
    const salt = generateSalt();
    const rightSecrets = await derivePadSecrets('right-password', salt, 10_000);
    const wrongSecrets = await derivePadSecrets('wrong-password', salt, 10_000);

    const payload: PadPayload = {
      version: 1,
      activeTabId: 't1',
      tabs: [{ id: 't1', title: 'Note', content: 'sensitive data', updatedAt: 1 }],
    };

    const { iv, ciphertext } = await encryptPadPayload(payload, rightSecrets.encKey, 'pad-alpha');

    await expect(
      decryptPadPayload(ciphertext, iv, wrongSecrets.encKey, 'pad-alpha')
    ).rejects.toThrow(DecryptionError);

    await expect(
      decryptPadPayload(ciphertext, iv, rightSecrets.encKey, 'pad-beta')
    ).rejects.toThrow(DecryptionError);
  });

  it('rejects decrypted payloads with invalid tab structure', async () => {
    const salt = generateSalt();
    const secrets = await derivePadSecrets('right-password', salt, 10_000);
    const badPayloads = [
      { version: 1, activeTabId: 't1', tabs: [{ id: 't1', title: 'Ok', content: 'x', updatedAt: 1 }, { id: 't2', title: 5, content: 'y', updatedAt: 2 }] },
      { version: 1, activeTabId: 't1', tabs: [{ id: 't1', title: 'Ok', content: 'x', updatedAt: 'now' }] },
      { version: 1, activeTabId: 'missing', tabs: [{ id: 't1', title: 'Ok', content: 'x', updatedAt: 1 }] },
      { version: 1, activeTabId: 'dup', tabs: [{ id: 'dup', title: 'A', content: 'x', updatedAt: 1 }, { id: 'dup', title: 'B', content: 'y', updatedAt: 2 }] },
    ] as unknown as PadPayload[];

    for (const payload of badPayloads) {
      const { iv, ciphertext } = await encryptPadPayload(payload, secrets.encKey, 'pad-alpha');
      await expect(
        decryptPadPayload(ciphertext, iv, secrets.encKey, 'pad-alpha')
      ).rejects.toThrow(DecryptionError);
    }
  });

  it('normalizes and validates slugs cleanly', () => {
    expect(normalizeClientSlug(' My Notes! ')).toBe('my-notes');
    expect(isValidSlug('my-notes_1.0')).toBe(true);
    expect(isValidSlug('api')).toBe(false);
    expect(isValidSlug('favicon.ico')).toBe(false);
    expect(isValidSlug('-invalid')).toBe(false);
    expect(isValidSlug('9lives')).toBe(true);
    expect(isValidSlug('bad slug')).toBe(false);
    expect(isValidSlug('')).toBe(false);
    expect(isValidSlug('a'.repeat(64))).toBe(true);
    expect(isValidSlug('a'.repeat(65))).toBe(false);
  });
});

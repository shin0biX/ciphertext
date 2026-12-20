import { describe, expect, it } from 'vitest';
import {
  decryptSharedNote,
  encryptSharedNote,
  generateShareDeleteToken,
  generateShareId,
  ShareDecryptionError,
} from './share';

describe('Encrypted note shares', () => {
  it('creates direct shares whose key decrypts the note', async () => {
    const { upload, directKey } = await encryptSharedNote(
      { title: 'Meeting notes', content: '# Hello\n\nSecret text.' },
      undefined
    );
    expect(upload.id).toMatch(/^[a-f0-9]{32}$/);
    expect(upload.salt).toBe('');
    expect(directKey).toBeTruthy();
    expect(upload.ciphertext).not.toContain('Secret');

    const record = { ...upload, createdAt: 123 };
    const note = await decryptSharedNote(record, { directKey: directKey ?? undefined });
    expect(note.title).toBe('Meeting notes');
    expect(note.content).toBe('# Hello\n\nSecret text.');

    await expect(decryptSharedNote(record, {})).rejects.toBeInstanceOf(ShareDecryptionError);
    await expect(decryptSharedNote(record, { password: 'x' })).rejects.toBeInstanceOf(
      ShareDecryptionError
    );
  });

  it('creates password-protected shares that only the right password opens', async () => {
    const { upload, directKey } = await encryptSharedNote(
      { title: 'Private', content: 'Top secret' },
      'aakriti'
    );
    expect(upload.salt).not.toBe('');
    expect(directKey).toBeNull();

    const record = { ...upload, createdAt: 123 };
    const note = await decryptSharedNote(record, { password: 'aakriti' });
    expect(note.title).toBe('Private');
    expect(note.content).toBe('Top secret');

    await expect(decryptSharedNote(record, { password: 'wrong' })).rejects.toBeInstanceOf(
      ShareDecryptionError
    );
    await expect(decryptSharedNote(record, {})).rejects.toBeInstanceOf(ShareDecryptionError);
  });

  it('generates unique share ids and 256-bit delete tokens', () => {
    expect(generateShareId()).not.toBe(generateShareId());
    const token = generateShareDeleteToken();
    expect(token).not.toBe(generateShareDeleteToken());
    expect(atob(token).length).toBe(32);
  });
});

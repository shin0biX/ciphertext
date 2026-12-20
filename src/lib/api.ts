import type { EncryptedShareRecord, PadFetchResult, SavePadResponse } from './types';

export class ApiError extends Error {
  status: number;
  code: string;
  currentVersion?: number;

  constructor(status: number, code: string, message: string, currentVersion?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.currentVersion = currentVersion;
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.error || 'REQUEST_FAILED',
      data.message || `Request failed (${res.status})`,
      data.currentVersion
    );
  }
  return data as T;
}

export async function checkPadExists(slug: string): Promise<{ slug: string; exists: boolean }> {
  const res = await fetch(`/api/pads/${encodeURIComponent(slug)}/exists`, { cache: 'no-store' });
  return parseJson(res);
}

export async function fetchPad(slug: string): Promise<PadFetchResult> {
  const res = await fetch(`/api/pads/${encodeURIComponent(slug)}`, { cache: 'no-store' });
  return parseJson(res);
}

export async function createPad(
  slug: string,
  body: { salt: string; iv: string; ciphertext: string; verifier: string }
): Promise<SavePadResponse> {
  const res = await fetch(`/api/pads/${encodeURIComponent(slug)}`, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return parseJson(res);
}

export async function updatePad(
  slug: string,
  body: {
    salt: string;
    iv: string;
    ciphertext: string;
    verifier: string;
    expectedVersion?: number;
    newVerifier?: string;
  }
): Promise<SavePadResponse> {
  const res = await fetch(`/api/pads/${encodeURIComponent(slug)}`, {
    method: 'PUT',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return parseJson(res);
}

export async function createShare(body: {
  id: string;
  salt: string;
  iv: string;
  ciphertext: string;
  deleteToken: string;
}): Promise<{ id: string; createdAt: number; expiresAt: number }> {
  const res = await fetch('/api/shares', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return parseJson(res);
}

export async function fetchShare(id: string): Promise<EncryptedShareRecord> {
  const res = await fetch(`/api/shares/${encodeURIComponent(id)}`, { cache: 'no-store' });
  return parseJson(res);
}

export async function deleteShare(id: string, deleteToken: string): Promise<{ deleted: boolean }> {
  const res = await fetch(`/api/shares/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    cache: 'no-store',
    headers: { 'X-Share-Delete-Token': deleteToken },
  });
  return parseJson(res);
}

export async function deletePad(slug: string, verifier: string): Promise<{ deleted: boolean }> {
  const res = await fetch(`/api/pads/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
    cache: 'no-store',
    headers: {
      'X-Pad-Verifier': verifier,
    },
  });
  return parseJson(res);
}

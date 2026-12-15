export interface EncryptedDraft {
  slug: string;
  salt: string;
  iv: string;
  ciphertext: string;
  updatedAt: number;
}

const DB_NAME = 'cipherpad';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'slug' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function runTransaction<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | null> {
  return openDb().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) {
          resolve(null);
          return;
        }
        try {
          const tx = db.transaction(STORE_NAME, mode);
          const request = action(tx.objectStore(STORE_NAME));
          request.onsuccess = () => resolve(request.result ?? null);
          request.onerror = () => resolve(null);
          tx.oncomplete = () => db.close();
          tx.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          db.close();
          resolve(null);
        }
      })
  );
}

export async function saveDraft(draft: EncryptedDraft): Promise<void> {
  await runTransaction('readwrite', (store) => store.put(draft));
}

export async function loadDraft(slug: string): Promise<EncryptedDraft | null> {
  const result = await runTransaction<EncryptedDraft>('readonly', (store) => store.get(slug));
  return result ?? null;
}

export async function clearDraft(slug: string): Promise<void> {
  await runTransaction('readwrite', (store) => store.delete(slug));
}

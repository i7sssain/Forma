/**
 * Web only: keeps progress photos in this browser's IndexedDB (private to the site, on the
 * device). The iPhone app stores photos as files instead; see photos.ts.
 */
const DB = 'forma-photos';
const STORE = 'photos';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function putWebPhoto(id: string, uri: string): Promise<void> {
  const blob = await (await fetch(uri)).blob();
  await run('readwrite', (s) => s.put(blob, id));
}

export async function getWebPhoto(id: string): Promise<Blob | null> {
  const v = await run<Blob | undefined>('readonly', (s) => s.get(id) as IDBRequest<Blob | undefined>);
  return v ?? null;
}

export async function deleteWebPhoto(id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(id));
}

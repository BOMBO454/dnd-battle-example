import type { Effect, Party } from './party.ts';

export type Access = { endpoint: string; room: string; id: string; token: string; invite?: string };
export type Replica = { party: Party; digest: string | null; effect?: Effect; request?: string };
export type Disk = { access: Access; confirmed?: Replica; pending?: Replica };
export const localParty = 'local-party';

const database = () => new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('gran-parties', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('parties');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export async function readParty<T>(key: string) {
  const db = await database();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const request = db.transaction('parties').objectStore('parties').get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function saveParty(key: string, value: Party | Disk) {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('parties', 'readwrite', { durability: 'strict' });
      transaction.objectStore('parties').put(value, key);
      transaction.oncomplete = () => resolve();
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

const STORE = 'files';

async function access<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('dragonsense-recordings', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = operation(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? request.error ?? new Error('Recording storage was interrupted.'));
    });
  } finally {
    database.close();
  }
}

export async function readWebRecording(key: string): Promise<string | undefined> {
  if (typeof indexedDB === 'undefined') return;
  return access('readonly', (store) => store.get(key));
}

export async function writeWebRecording(key: string, text: string | undefined) {
  if (text === undefined) await access('readwrite', (store) => store.delete(key));
  else await access('readwrite', (store) => store.put(text, key));
}

type StoredPhoto = {
  uploaderId?: string;
  id: string;
  itemId: string;
  name: string;
  type: string;
  bytes: ArrayBuffer;
};
let database: Promise<IDBDatabase> | undefined;
const fallback = new Map<string, StoredPhoto>();

function openPhotos() {
  if (typeof indexedDB === 'undefined') return undefined;
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('punchlist-item-photos', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('photos', { keyPath: 'id' });
      store.createIndex('itemId', 'itemId');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

function resultOf<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function photosForItem(itemId: string) {
  const db = await openPhotos();
  if (!db) return [...fallback.values()].filter((photo) => photo.itemId === itemId);
  return resultOf<StoredPhoto[]>(
    db.transaction('photos').objectStore('photos').index('itemId').getAll(itemId),
  );
}

export async function demoPhotoCounts(itemIds: string[]) {
  const db = await openPhotos();
  if (!db) {
    const counts = new Map<string, number>();
    for (const photo of fallback.values()) {
      counts.set(photo.itemId, (counts.get(photo.itemId) ?? 0) + 1);
    }
    return itemIds.map((id) => counts.get(id) ?? 0);
  }
  const index = db.transaction('photos').objectStore('photos').index('itemId');
  return Promise.all(itemIds.map((id) => resultOf(index.count(id))));
}

export async function getDemoPhoto(id: string) {
  const db = await openPhotos();
  if (!db) return fallback.get(id);
  return resultOf<StoredPhoto | undefined>(db.transaction('photos').objectStore('photos').get(id));
}

export async function storeDemoPhoto(photo: StoredPhoto, limit: number) {
  const db = await openPhotos();
  if (!db) {
    if ([...fallback.values()].filter((entry) => entry.itemId === photo.itemId).length >= limit)
      return false;
    fallback.set(photo.id, photo);
    return true;
  }

  return new Promise<boolean>((resolve, reject) => {
    const transaction = db.transaction('photos', 'readwrite');
    const store = transaction.objectStore('photos');
    const count = store.index('itemId').count(photo.itemId);
    let saved = false;
    count.onsuccess = () => {
      if (count.result >= limit) return;
      store.add(photo);
      saved = true;
    };
    transaction.oncomplete = () => resolve(saved);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function deleteDemoPhoto(id: string) {
  const db = await openPhotos();
  if (!db) return fallback.delete(id);
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('photos', 'readwrite');
    transaction.objectStore('photos').delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

export function resetDemoPhotos() {
  fallback.clear();
}

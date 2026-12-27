import { artifactDigest } from './artifact';

const databaseName = 'cst-research-artifacts';
const storeName = 'files-by-sha256';

function openVault(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function storeVerifiedArtifacts(files: readonly { sha256: string; blob: Blob }[]) {
  for (const item of files) {
    if (await artifactDigest(await item.blob.arrayBuffer()) !== item.sha256) throw new Error('This file does not match the evidence fingerprint.');
  }
  const db = await openVault();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readwrite');
      const store = transaction.objectStore(storeName);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error('The browser could not retain the file.'));
      for (const item of new Map(files.map(file => [file.sha256, file])).values()) {
        const check = store.getKey(item.sha256);
        check.onsuccess = () => {
          if (check.result === undefined) store.add(item.blob.slice(), item.sha256);
        };
      }
    });
  } finally {
    db.close();
  }
}

export async function readVerifiedArtifact(sha256: string): Promise<Blob | undefined> {
  const db = await openVault();
  try {
    const file = await new Promise<Blob | undefined>((resolve, reject) => {
      const request = db.transaction(storeName, 'readonly').objectStore(storeName).get(sha256);
      request.onsuccess = () => resolve(request.result as Blob | undefined);
      request.onerror = () => reject(request.error);
    });
    if (file && await artifactDigest(await file.arrayBuffer()) !== sha256) throw new Error('The local copy failed its SHA-256 check.');
    return file;
  } finally {
    db.close();
  }
}

const DB_NAME = 'skillscalar-logs';
const DB_VERSION = 1;
const EVENTS_STORE = 'events';
const SESSIONS_STORE = 'sessions';

function openLogsDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(EVENTS_STORE)) {
        const store = db.createObjectStore(EVENTS_STORE, { keyPath: 'id' });
        store.createIndex('bySession', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        db.createObjectStore(SESSIONS_STORE, { keyPath: 'sessionId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction error'));
  });
}

export function createWebLogSink() {
  let dbPromise = null;
  let writeChain = Promise.resolve();

  function getDb() {
    if (!dbPromise) {
      dbPromise = openLogsDb().catch((err) => {
        dbPromise = null;
        throw err;
      });
    }
    return dbPromise;
  }

  async function writeEvent(event) {
    const db = await getDb();
    const tx = db.transaction([EVENTS_STORE, SESSIONS_STORE], 'readwrite');
    const eventsStore = tx.objectStore(EVENTS_STORE);
    const sessionsStore = tx.objectStore(SESSIONS_STORE);

    eventsStore.put(event);

    const existing = await reqToPromise(sessionsStore.get(event.sessionId));
    const startedAt = existing?.startedAt || event.ts;
    const eventCount = (existing?.eventCount || 0) + 1;
    sessionsStore.put({
      sessionId: event.sessionId,
      startedAt,
      updatedAt: event.ts,
      eventCount,
    });

    await txDone(tx);
  }

  /** @type {import('../../ports/logSink.js').LogSink} */
  return {
    emit(event) {
      if (!event || !event.sessionId || !event.id) {
        return;
      }
      writeChain = writeChain
        .then(() => writeEvent(event))
        .catch((err) => {
          console.error('[LogSink] Failed to write web log event:', err);
        });
    },

    async listSessions() {
      try {
        await writeChain;
        const db = await getDb();
        const tx = db.transaction(SESSIONS_STORE, 'readonly');
        const sessions = await reqToPromise(tx.objectStore(SESSIONS_STORE).getAll());
        await txDone(tx);
        return (sessions || []).sort((a, b) =>
          String(b.startedAt || '').localeCompare(String(a.startedAt || ''))
        );
      } catch (err) {
        console.error('[LogSink] Failed to list web log sessions:', err);
        return [];
      }
    },

    async getSession(id) {
      if (!id) {
        return [];
      }
      try {
        await writeChain;
        const db = await getDb();
        const tx = db.transaction(EVENTS_STORE, 'readonly');
        const index = tx.objectStore(EVENTS_STORE).index('bySession');
        const events = await reqToPromise(index.getAll(IDBKeyRange.only(id)));
        await txDone(tx);
        return (events || []).sort((a, b) =>
          String(a.ts || '').localeCompare(String(b.ts || ''))
        );
      } catch (err) {
        console.error('[LogSink] Failed to get web log session:', err);
        return [];
      }
    },

    async deleteSession(id) {
      if (!id) {
        return;
      }
      try {
        await writeChain;
        const db = await getDb();
        const tx = db.transaction([EVENTS_STORE, SESSIONS_STORE], 'readwrite');
        const eventsStore = tx.objectStore(EVENTS_STORE);
        const index = eventsStore.index('bySession');
        const keys = await reqToPromise(index.getAllKeys(IDBKeyRange.only(id)));
        for (const key of keys || []) {
          eventsStore.delete(key);
        }
        tx.objectStore(SESSIONS_STORE).delete(id);
        await txDone(tx);
      } catch (err) {
        console.error('[LogSink] Failed to delete web log session:', err);
      }
    },

    async deleteAll() {
      try {
        await writeChain;
        const db = await getDb();
        const tx = db.transaction([EVENTS_STORE, SESSIONS_STORE], 'readwrite');
        tx.objectStore(EVENTS_STORE).clear();
        tx.objectStore(SESSIONS_STORE).clear();
        await txDone(tx);
      } catch (err) {
        console.error('[LogSink] Failed to delete all web log sessions:', err);
      }
    },
  };
}

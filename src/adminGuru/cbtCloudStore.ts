import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { CbtQuizBankSoalItem, CbtQuizRecord } from '../types/adminGuru';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

// ========================
// IndexedDB CBT Local Store (Tahan Kuota Besar & Lintas Refresh)
// ========================

const IDB_NAME = 'ma-banu-hasyim-cbt-db';
const IDB_STORE = 'cbtStore';
const IDB_KEY = 'cbtQuizzesBackup';

export interface CbtIdbPayload {
  items: CbtQuizRecord[];
  deletedIds: string[];
  updatedAt: string | null;
}

function openCbtIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(IDB_STORE)) {
          database.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function readCbtFromIndexedDb(): Promise<CbtIdbPayload> {
  const empty: CbtIdbPayload = { items: [], deletedIds: [], updatedAt: null };
  const database = await openCbtIdb();
  if (!database) return empty;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_KEY);
      req.onsuccess = () => {
        const res = req.result;
        if (!res || typeof res !== 'object') {
          resolve(empty);
          return;
        }
        resolve({
          items: Array.isArray(res.items) ? res.items : [],
          deletedIds: Array.isArray(res.deletedIds) ? res.deletedIds.map(String) : [],
          updatedAt: res.updatedAt ? String(res.updatedAt) : null,
        });
      };
      req.onerror = () => resolve(empty);
    } catch {
      resolve(empty);
    }
  });
}

export async function writeCbtToIndexedDb(payload: CbtIdbPayload): Promise<boolean> {
  const database = await openCbtIdb();
  if (!database) return false;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.put(payload, IDB_KEY);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

// ========================
// Firestore CBT Cloud Sync
// ========================

const CBT_COLLECTION = 'cbtQuizzes';
const CLOUD_SYNCED_IDS_KEY = 'ma-banu-hasyim-cbt-cloud-ids-v1';

export function readTrackedCloudCbtIds(): Set<string> {
  if (typeof window === 'undefined' || !window.localStorage) return new Set();
  try {
    const raw = window.localStorage.getItem(CLOUD_SYNCED_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function writeTrackedCloudCbtIds(ids: Set<string>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CLOUD_SYNCED_IDS_KEY, JSON.stringify(Array.from(ids).slice(-500)));
  } catch {
    // ignore storage quota errors
  }
}

function sanitizeFirestoreDocId(rawId: string): string {
  const clean = String(rawId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return clean || `cbt_${Date.now().toString(36)}`;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function sanitizeBankSoalForFirestore(bankSoal: CbtQuizBankSoalItem[]): Array<Record<string, unknown>> {
  return (Array.isArray(bankSoal) ? bankSoal : [])
    .slice(0, 60)
    .map((item, idx) =>
      stripUndefinedDeep({
        nomor: Number(item?.nomor) || idx + 1,
        tipe: item?.tipe || 'pg_tunggal',
        stimulus: String(item?.stimulus || ''),
        pertanyaan: String(item?.pertanyaan || `Soal ${idx + 1}`),
        ...(Array.isArray(item?.opsi)
          ? {
              opsi: item.opsi.map((o, oi) => ({
                id: String(o?.id || String.fromCharCode(65 + oi)),
                teks: String(o?.teks || ''),
              })),
            }
          : {}),
        ...(item?.kunci !== undefined ? { kunci: item.kunci } : {}),
        ...(Array.isArray(item?.pasangan)
          ? {
              pasangan: item.pasangan.map((p, pi) => ({
                id: String(p?.id || `P${pi + 1}`),
                kiri: String(p?.kiri || ''),
                kunciKanan: String(p?.kunciKanan || 'A'),
              })),
            }
          : {}),
        ...(Array.isArray(item?.pilihanKanan)
          ? {
              pilihanKanan: item.pilihanKanan.map((pk, pi) => ({
                id: String(pk?.id || String.fromCharCode(65 + pi)),
                teks: String(pk?.teks || ''),
              })),
            }
          : {}),
        pembahasan: String(item?.pembahasan || ''),
      })
    );
}

function buildMutableCloudFields(rec: CbtQuizRecord): Record<string, unknown> {
  const bankSoal = sanitizeBankSoalForFirestore(rec.bankSoal);
  const daftarKelas = (Array.isArray(rec.daftarKelas) ? rec.daftarKelas : [])
    .slice(0, 30)
    .map((k) => String(k || '').slice(0, 80));

  const payload: Record<string, unknown> = {
    judulTopik: (String(rec.judulTopik || 'Kuis CBT').trim() || 'Kuis CBT').slice(0, 300),
    mapel: (String(rec.mapel || 'Mata Pelajaran').trim() || 'Mata Pelajaran').slice(0, 160),
    elemen: String(rec.elemen || '').trim().slice(0, 200),
    tingkatLabel: String(rec.tingkatLabel || 'XI').trim().slice(0, 40),
    faseLabel: String(rec.faseLabel || 'Fase F').trim().slice(0, 40),
    alokasiJp: String(rec.alokasiJp || '2 JP').trim().slice(0, 120),
    tujuanPembelajaran: String(rec.tujuanPembelajaran || '-').trim().slice(0, 2000),
    kelasId: String(rec.kelasId || '').trim().slice(0, 128),
    daftarKelas,
    durasiMenit: Math.max(5, Math.min(300, Number(rec.durasiMenit) || 45)),
    pinGuru: (String(rec.pinGuru || '2026').trim() || '2026').slice(0, 40),
    bankSoal,
    clientUpdatedAt: String(rec.updatedAt || rec.createdAt || new Date().toISOString()).slice(0, 64),
  };

  if (rec.unitId && String(rec.unitId).trim()) {
    payload.unitId = String(rec.unitId).trim().slice(0, 128);
  }
  if (rec.tpKey && String(rec.tpKey).trim()) {
    payload.tpKey = String(rec.tpKey).trim().slice(0, 64);
  }

  return payload;
}

export function subscribeCbtCloudAuth(listener: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => {
    listener(user);
  });
}

export async function signInCbtCloudWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutCbtCloud(): Promise<void> {
  await signOut(auth);
}

export async function fetchCbtQuizzesFromCloud(uid: string): Promise<CbtQuizRecord[]> {
  if (!uid) return [];
  try {
    const q = query(
      collection(db, CBT_COLLECTION),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    const results: CbtQuizRecord[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      if (!data || !Array.isArray(data.bankSoal) || data.bankSoal.length === 0) return;
      const clientTs = String(data.clientUpdatedAt || new Date().toISOString());
      results.push({
        id: String(data.id || docSnap.id),
        judulTopik: String(data.judulTopik || 'Kuis CBT'),
        mapel: String(data.mapel || 'Mata Pelajaran'),
        elemen: String(data.elemen || ''),
        tingkatLabel: String(data.tingkatLabel || 'XI'),
        faseLabel: String(data.faseLabel || 'Fase F'),
        alokasiJp: String(data.alokasiJp || '2 JP'),
        tujuanPembelajaran: String(data.tujuanPembelajaran || '-'),
        kelasId: String(data.kelasId || ''),
        daftarKelas: Array.isArray(data.daftarKelas) ? data.daftarKelas.map(String) : [],
        ...(data.unitId ? { unitId: String(data.unitId) } : {}),
        ...(data.tpKey ? { tpKey: String(data.tpKey) } : {}),
        durasiMenit: Math.max(5, Number(data.durasiMenit) || 45),
        pinGuru: String(data.pinGuru || '2026'),
        bankSoal: data.bankSoal as CbtQuizBankSoalItem[],
        createdAt: clientTs,
        updatedAt: clientTs,
      });
    });
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, CBT_COLLECTION);
  }
}

export async function saveCbtQuizToCloud(
  uid: string,
  rec: CbtQuizRecord,
  knownExists?: boolean
): Promise<void> {
  if (!uid || !rec?.id || !Array.isArray(rec.bankSoal) || rec.bankSoal.length === 0) return;
  const docId = sanitizeFirestoreDocId(rec.id);
  const ref = doc(db, CBT_COLLECTION, docId);
  const mutable = buildMutableCloudFields(rec);
  const tracked = readTrackedCloudCbtIds();
  const tryUpdateFirst = knownExists ?? tracked.has(docId);

  const doCreate = () =>
    setDoc(ref, {
      id: docId,
      ownerId: uid,
      ...mutable,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

  const doUpdate = () =>
    updateDoc(ref, {
      ...mutable,
      updatedAt: serverTimestamp(),
    });

  if (tryUpdateFirst) {
    try {
      await doUpdate();
      return;
    } catch {
      try {
        await doCreate();
        return;
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.CREATE, `${CBT_COLLECTION}/${docId}`);
      }
    }
  } else {
    try {
      await doCreate();
      return;
    } catch {
      try {
        await doUpdate();
        return;
      } catch (updateErr) {
        handleFirestoreError(updateErr, OperationType.UPDATE, `${CBT_COLLECTION}/${docId}`);
      }
    }
  }
}

export async function deleteCbtQuizFromCloud(uid: string, quizId: string): Promise<void> {
  if (!uid || !quizId) return;
  const docId = sanitizeFirestoreDocId(quizId);
  const ref = doc(db, CBT_COLLECTION, docId);
  try {
    await deleteDoc(ref);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'not-found') return;
    handleFirestoreError(err, OperationType.DELETE, `${CBT_COLLECTION}/${docId}`);
  }
}

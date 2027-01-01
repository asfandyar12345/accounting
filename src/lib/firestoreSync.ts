import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  BusinessProfile,
  OnlineOrder,
  OnlineOrderStatus,
  OutboxMutation,
  Product,
  SyncCollection,
  SyncConflict,
  Wholesaler,
  WholesalerCatalogItem,
  WorkspaceSnapshot,
} from '../types/accounting';

function normalizeTimestampField(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function normalizeDoc<T>(raw: Record<string, unknown>, id: string): T {
  const out: Record<string, unknown> = { ...raw, id };
  if ('createdAt' in raw) out.createdAt = normalizeTimestampField(raw.createdAt);
  if ('updatedAt' in raw) out.updatedAt = normalizeTimestampField(raw.updatedAt);
  if ('agreedMedicalOnlyAt' in raw) out.agreedMedicalOnlyAt = normalizeTimestampField(raw.agreedMedicalOnlyAt);
  return out as T;
}

function tenantCollectionRef(ownerUid: string, colName: string) {
  return collection(db, 'tenants', ownerUid, colName);
}

function tenantDocRef(ownerUid: string, colName: string, docId: string) {
  return doc(db, 'tenants', ownerUid, colName, docId);
}

export async function ensureTenantDocument(ownerUid: string, businessName?: string): Promise<void> {
  const path = `tenants/${ownerUid}`;
  const ref = doc(db, 'tenants', ownerUid);
  const safeName = (businessName || 'My Business').trim().slice(0, 140) || 'My Business';
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerUid,
        businessName: safeName,
        updatedAt: serverTimestamp(),
      });
    } else if (businessName && businessName.trim() && snap.data().businessName !== safeName) {
      await updateDoc(ref, {
        businessName: safeName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function toFirestoreWritePayload(
  col: SyncCollection,
  payload: Record<string, unknown>,
  operation: 'create' | 'update',
  actorUid: string
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v !== undefined) clean[k] = v;
  }

  if (
    col === 'settings' ||
    col === 'counters' ||
    col === 'taxRates' ||
    col === 'categories' ||
    col === 'products' ||
    col === 'contacts' ||
    col === 'accounts'
  ) {
    clean.updatedAt = serverTimestamp();
    clean.updatedBy = actorUid;
  } else if (col === 'documents') {
    if (operation === 'create') {
      clean.createdAt = serverTimestamp();
      clean.createdBy = actorUid;
    }
    clean.updatedAt = serverTimestamp();
  } else if (col === 'onlineOrders') {
    if (operation === 'create') {
      clean.createdAt = serverTimestamp();
      clean.buyerUid = actorUid;
    }
    clean.updatedAt = serverTimestamp();
  } else if (col === 'stockAdjustments' || col === 'payments' || col === 'journalEntries') {
    if (operation === 'create') {
      clean.createdAt = serverTimestamp();
      clean.createdBy = actorUid;
    }
  } else if (col === 'auditLogs') {
    clean.createdAt = serverTimestamp();
    clean.actorUid = actorUid;
  }

  return clean;
}

export async function allocateRemoteSequence(
  counterId: string,
  prefix: string,
  actorUid: string
): Promise<string> {
  const ref = tenantDocRef(actorUid, 'counters', counterId);
  try {
    const seq = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.exists() ? Number(snap.data().nextSeq || 1) : 1;
      const next = current + 1;
      tx.set(ref, {
        id: counterId,
        prefix,
        nextSeq: next,
        updatedAt: serverTimestamp(),
        updatedBy: actorUid,
      });
      return current;
    });
    const year = new Date().getFullYear();
    return `${prefix}-${year}-${String(seq).padStart(4, '0')}`;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tenants/${actorUid}/counters/${counterId}`);
  }
}

export async function flushOutboxQueue(
  queue: OutboxMutation[],
  existingConflicts: SyncConflict[],
  actorUid: string
): Promise<{
  remaining: OutboxMutation[];
  conflicts: SyncConflict[];
  syncedCount: number;
  reconciledDocNumbers: Array<{ docId: string; newNumber: string }>;
}> {
  const remaining: OutboxMutation[] = [];
  const conflicts: SyncConflict[] = [...existingConflicts];
  const reconciledDocNumbers: Array<{ docId: string; newNumber: string }> = [];
  let syncedCount = 0;

  if (queue.length > 0) {
    await ensureTenantDocument(actorUid);
  }

  for (const mut of queue) {
    const ref =
      mut.collection === 'onlineOrders'
        ? doc(db, 'onlineOrders', mut.docId)
        : tenantDocRef(actorUid, mut.collection, mut.docId);
    try {
      if (mut.operation === 'delete') {
        await deleteDoc(ref);
        syncedCount += 1;
        continue;
      }

      // Check version conflicts for versioned collections on update
      if (mut.operation === 'update' && typeof mut.baseVersion === 'number') {
        const remoteSnap = await getDoc(ref);
        if (remoteSnap.exists()) {
          const remoteData = remoteSnap.data() as Record<string, unknown>;
          const remoteVer = Number(remoteData.version || 1);
          if (remoteVer > mut.baseVersion) {
            conflicts.push({
              id: `cnf-${mut.id}`,
              mutationId: mut.id,
              collection: mut.collection,
              docId: mut.docId,
              label: String(mut.payload.docNumber || mut.payload.sku || mut.payload.name || mut.docId),
              localData: mut.payload,
              remoteData: normalizeDoc(remoteData, mut.docId),
              detectedAt: new Date().toISOString(),
            });
            remaining.push({ ...mut, status: 'conflict', lastError: 'Remote version is newer' });
            continue;
          }
        }
      }

      const writeData = toFirestoreWritePayload(mut.collection, mut.payload, mut.operation, actorUid);

      // Reconcile offline provisional invoice numbers atomically via tenant counter transaction
      if (mut.collection === 'documents' && mut.operation === 'create' && mut.payload.isProvisional) {
        const docType = String(mut.payload.docType || 'invoice');
        const prefix =
          docType === 'quotation'
            ? 'QT'
            : docType === 'bill'
            ? 'BILL'
            : docType === 'sales_return'
            ? 'SRN'
            : docType === 'purchase_return'
            ? 'PRN'
            : 'INV';
        const officialNum = await allocateRemoteSequence(docType, prefix, actorUid);
        writeData.provisionalNumber = String(mut.payload.docNumber);
        writeData.docNumber = officialNum;
        writeData.isProvisional = false;
        reconciledDocNumbers.push({ docId: mut.docId, newNumber: officialNum });
      }

      if (mut.operation === 'create') {
        await setDoc(ref, writeData);
      } else {
        await updateDoc(ref, writeData);
      }
      syncedCount += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions') || msg.includes('PERMISSION_DENIED')) {
        remaining.push({ ...mut, status: 'failed', attempts: mut.attempts + 1, lastError: 'Permission denied by Firestore rules' });
      } else {
        remaining.push({ ...mut, status: 'pending', attempts: mut.attempts + 1, lastError: msg });
      }
    }
  }

  return { remaining, conflicts, syncedCount, reconciledDocNumbers };
}

export async function pullWorkspaceFromFirestore(
  ownerUid: string,
  fallback: WorkspaceSnapshot
): Promise<WorkspaceSnapshot> {
  const safeList = async <T,>(colName: string, cap = 200): Promise<T[]> => {
    try {
      const snap = await getDocs(query(tenantCollectionRef(ownerUid, colName), limit(cap)));
      return snap.docs.map((d) => normalizeDoc<T>(d.data() as Record<string, unknown>, d.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `tenants/${ownerUid}/${colName}`);
    }
  };

  const [
    settingsList,
    taxRates,
    categories,
    products,
    stockAdjustments,
    contacts,
    documents,
    payments,
    accounts,
    journalEntries,
    counters,
    auditLogs,
  ] = await Promise.all([
    safeList<WorkspaceSnapshot['settings']>('settings', 5),
    safeList<WorkspaceSnapshot['taxRates'][number]>('taxRates', 50),
    safeList<WorkspaceSnapshot['categories'][number]>('categories', 100),
    safeList<WorkspaceSnapshot['products'][number]>('products', 200),
    safeList<WorkspaceSnapshot['stockAdjustments'][number]>('stockAdjustments', 200),
    safeList<WorkspaceSnapshot['contacts'][number]>('contacts', 200),
    safeList<WorkspaceSnapshot['documents'][number]>('documents', 200),
    safeList<WorkspaceSnapshot['payments'][number]>('payments', 200),
    safeList<WorkspaceSnapshot['accounts'][number]>('accounts', 150),
    safeList<WorkspaceSnapshot['journalEntries'][number]>('journalEntries', 200),
    safeList<WorkspaceSnapshot['counters'][number]>('counters', 20),
    safeList<WorkspaceSnapshot['auditLogs'][number]>('auditLogs', 100),
  ]);

  return {
    settings: settingsList[0] || fallback.settings,
    taxRates: taxRates.length ? taxRates : fallback.taxRates,
    categories,
    products,
    stockAdjustments,
    contacts,
    documents,
    payments,
    accounts: accounts.length ? accounts : fallback.accounts,
    journalEntries,
    counters: counters.length ? counters : fallback.counters,
    members: fallback.members,
    auditLogs,
    businessProfile: fallback.businessProfile,
    wholesalers: fallback.wholesalers || [],
    onlineOrders: fallback.onlineOrders || [],
  };
}

export async function fetchBusinessProfile(uid: string): Promise<BusinessProfile | null> {
  const path = `businessProfiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'businessProfiles', uid));
    if (!snap.exists()) return null;
    const raw = snap.data() as Record<string, unknown>;
    return {
      uid: String(raw.uid || uid),
      businessName: String(raw.businessName || ''),
      email: String(raw.email || ''),
      phone: typeof raw.phone === 'string' ? raw.phone : '',
      address: String(raw.address || ''),
      isOnlineWholesaler: Boolean(raw.isOnlineWholesaler),
      isLicensedPharmacist: Boolean(raw.isLicensedPharmacist),
      agreedMedicalOnlyAt: normalizeTimestampField(raw.agreedMedicalOnlyAt),
      updatedAt: normalizeTimestampField(raw.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveBusinessProfileRemote(profile: BusinessProfile): Promise<void> {
  await ensureTenantDocument(profile.uid, profile.businessName);
  const profileRef = doc(db, 'businessProfiles', profile.uid);
  const wholesalerRef = doc(db, 'wholesalers', profile.uid);

  try {
    const existingProfile = await getDoc(profileRef);
    if (existingProfile.exists()) {
      await updateDoc(profileRef, {
        businessName: profile.businessName.trim(),
        email: profile.email.trim(),
        phone: (profile.phone || '').trim(),
        address: profile.address.trim(),
        isOnlineWholesaler: profile.isOnlineWholesaler,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(profileRef, {
        uid: profile.uid,
        businessName: profile.businessName.trim(),
        email: profile.email.trim(),
        phone: (profile.phone || '').trim(),
        address: profile.address.trim(),
        isOnlineWholesaler: profile.isOnlineWholesaler,
        isLicensedPharmacist: true,
        agreedMedicalOnlyAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `businessProfiles/${profile.uid}`);
  }

  try {
    const existingWholesaler = await getDoc(wholesalerRef);
    if (existingWholesaler.exists()) {
      await updateDoc(wholesalerRef, {
        businessName: profile.businessName.trim(),
        phone: (profile.phone || '').trim(),
        address: profile.address.trim(),
        active: profile.isOnlineWholesaler,
        updatedAt: serverTimestamp(),
      });
    } else if (profile.isOnlineWholesaler) {
      await setDoc(wholesalerRef, {
        ownerUid: profile.uid,
        businessName: profile.businessName.trim(),
        phone: (profile.phone || '').trim(),
        address: profile.address.trim(),
        active: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wholesalers/${profile.uid}`);
  }
}

export async function ensureWholesalerDocument(profile: BusinessProfile): Promise<void> {
  if (!profile.isOnlineWholesaler) return;
  const wholesalerRef = doc(db, 'wholesalers', profile.uid);
  try {
    const existingWholesaler = await getDoc(wholesalerRef);
    if (!existingWholesaler.exists()) {
      await setDoc(wholesalerRef, {
        ownerUid: profile.uid,
        businessName: profile.businessName.trim().slice(0, 140) || 'My Business',
        phone: (profile.phone || '').trim().slice(0, 40),
        address: profile.address.trim().slice(0, 300) || '-',
        active: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wholesalers/${profile.uid}`);
  }
}

export async function syncWholesalerCatalogItem(
  ownerUid: string,
  product: Product,
  active = true
): Promise<void> {
  const safeName = product.name.trim().slice(0, 140);
  if (!safeName) return;

  const path = `wholesalers/${ownerUid}/catalog/${product.id}`;
  const ref = doc(db, 'wholesalers', ownerUid, 'catalog', product.id);
  const payload = {
    name: safeName,
    categoryName: (product.categoryName || '').trim().slice(0, 80),
    salePrice: Math.max(0, Number(product.salePrice) || 0),
    discountPercent: Math.min(100, Math.max(0, Number(product.discountPercent) || 0)),
    stockQty: Number(product.stockQty) || 0,
    trackInventory: Boolean(product.trackInventory),
    active: Boolean(active),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        id: product.id,
        ownerUid,
        ...payload,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchWholesalersDirectory(): Promise<Wholesaler[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'wholesalers'), where('active', '==', true), limit(100))
    );
    return snap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      const ownerUid = String(raw.ownerUid || d.id);
      return {
        ownerUid,
        businessName: String(raw.businessName || ''),
        phone: typeof raw.phone === 'string' ? raw.phone : '',
        address: String(raw.address || ''),
        active: Boolean(raw.active),
        updatedAt: normalizeTimestampField(raw.updatedAt),
        catalog: [],
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'wholesalers');
  }
}

export async function fetchWholesalerCatalog(sellerUid: string): Promise<WholesalerCatalogItem[]> {
  const path = `wholesalers/${sellerUid}/catalog`;
  try {
    const catSnap = await getDocs(
      query(
        collection(db, 'wholesalers', sellerUid, 'catalog'),
        where('active', '==', true),
        limit(200)
      )
    );
    return catSnap.docs
      .map((cDoc) => {
        const c = cDoc.data() as Record<string, unknown>;
        return {
          id: String(c.id || cDoc.id),
          ownerUid: String(c.ownerUid || sellerUid),
          name: String(c.name || ''),
          categoryName: typeof c.categoryName === 'string' ? c.categoryName : '',
          salePrice: Number(c.salePrice) || 0,
          discountPercent: Math.min(100, Math.max(0, Number(c.discountPercent) || 0)),
          stockQty: Number(c.stockQty) || 0,
          trackInventory: Boolean(c.trackInventory),
          active: Boolean(c.active),
          updatedAt: normalizeTimestampField(c.updatedAt),
        };
      })
      .filter((item) => item.ownerUid === sellerUid && item.active);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchOnlineOrdersForUser(uid: string): Promise<OnlineOrder[]> {
  try {
    const [buyerSnap, sellerSnap] = await Promise.all([
      getDocs(query(collection(db, 'onlineOrders'), where('buyerUid', '==', uid), limit(100))),
      getDocs(query(collection(db, 'onlineOrders'), where('wholesalerUid', '==', uid), limit(100))),
    ]);
    const map = new Map<string, OnlineOrder>();
    for (const d of [...buyerSnap.docs, ...sellerSnap.docs]) {
      map.set(d.id, normalizeDoc<OnlineOrder>(d.data() as Record<string, unknown>, d.id));
    }
    return Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'onlineOrders');
  }
}

export async function createOnlineOrderRemote(order: OnlineOrder): Promise<void> {
  const path = `onlineOrders/${order.id}`;
  try {
    await setDoc(doc(db, 'onlineOrders', order.id), {
      id: order.id,
      orderNumber: order.orderNumber,
      buyerUid: order.buyerUid,
      buyerBusinessName: order.buyerBusinessName,
      buyerPhone: order.buyerPhone || '',
      buyerAddress: order.buyerAddress || '',
      wholesalerUid: order.wholesalerUid,
      wholesalerName: order.wholesalerName,
      wholesalerPhone: order.wholesalerPhone || '',
      wholesalerAddress: order.wholesalerAddress || '',
      items: order.items,
      totalAmount: order.totalAmount,
      status: 'pending',
      notes: order.notes || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateOnlineOrderStatusRemote(
  orderId: string,
  status: OnlineOrderStatus
): Promise<void> {
  const path = `onlineOrders/${orderId}`;
  try {
    await updateDoc(doc(db, 'onlineOrders', orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

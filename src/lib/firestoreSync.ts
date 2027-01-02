import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from './firebase';
import { DUPLICATE_ACCOUNT_PHONE_ERROR, normalizePhoneNumber } from './phoneUtils';
import type {
  AdminUserRecord,
  BusinessProfile,
  OnlineOrder,
  OnlineOrderStatus,
  OutboxMutation,
  Product,
  SyncCollection,
  SyncConflict,
  TradeDocument,
  Wholesaler,
  WholesalerApprovalStatus,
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

function stripUndefinedDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)).filter((item) => item !== undefined);
  }
  if (value && typeof value === 'object') {
    if (value instanceof Timestamp || Object.getPrototypeOf(value) !== Object.prototype) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined && v !== null) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out;
  }
  return value;
}

export function toFirestoreWritePayload(
  col: SyncCollection,
  payload: Record<string, unknown>,
  operation: 'create' | 'update',
  actorUid: string
): Record<string, unknown> {
  const clean = stripUndefinedDeep(payload) as Record<string, unknown>;

  if (col === 'products') {
    if (operation === 'create') {
      clean.sku = String(clean.sku || 'ITEM').trim().slice(0, 48) || 'ITEM';
      clean.unit = String(clean.unit || 'pcs').trim().slice(0, 20) || 'pcs';
      clean.categoryId = String(clean.categoryId || 'cat-general').trim().slice(0, 128) || 'cat-general';
      clean.trackInventory = Boolean(clean.trackInventory);
      clean.costPrice = Math.max(0, Number(clean.costPrice) || 0);
      clean.salePrice = Math.max(0, Number(clean.salePrice) || 0);
      clean.reorderLevel = Math.max(0, Number(clean.reorderLevel) || 0);
      clean.stockQty = Number(clean.stockQty) || 0;
    }
    if ('name' in clean) {
      clean.name = String(clean.name || '').trim().slice(0, 140);
    }
    if ('categoryName' in clean) {
      clean.categoryName = String(clean.categoryName || '').trim().slice(0, 80);
    }
    if ('discountPercent' in clean) {
      clean.discountPercent = Math.min(100, Math.max(0, Number(clean.discountPercent) || 0));
    }
    if ('version' in clean) {
      clean.version = Math.max(1, Math.trunc(Number(clean.version) || 1));
    }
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

      // Safely create or monotonically advance counters without triggering strict nextSeq > existing rule errors
      if (mut.collection === 'counters') {
        const counterSnap = await getDoc(ref);
        const requestedNext = Math.max(1, Math.trunc(Number(mut.payload.nextSeq) || 2));
        if (!counterSnap.exists()) {
          await setDoc(ref, {
            id: mut.docId,
            prefix: String(mut.payload.prefix || mut.docId.toUpperCase()).trim().slice(0, 20) || 'DOC',
            nextSeq: requestedNext,
            updatedAt: serverTimestamp(),
            updatedBy: actorUid,
          });
        } else {
          const remoteNext = Math.max(1, Math.trunc(Number(counterSnap.data().nextSeq) || 1));
          if (requestedNext > remoteNext) {
            await updateDoc(ref, {
              nextSeq: requestedNext,
              updatedAt: serverTimestamp(),
              updatedBy: actorUid,
            });
          }
        }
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
            : docType === 'purchase_order'
            ? 'PO'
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
        try {
          await updateDoc(ref, writeData);
        } catch (updateErr) {
          const uMsg = updateErr instanceof Error ? updateErr.message : String(updateErr);
          const hasFullProduct = mut.collection === 'products' && typeof mut.payload.name === 'string' && mut.payload.name.trim().length > 0;
          if ((uMsg.includes('No document to update') || uMsg.includes('not-found')) && hasFullProduct) {
            const createData = toFirestoreWritePayload(mut.collection, { ...mut.payload, id: mut.docId }, 'create', actorUid);
            await setDoc(ref, createData);
          } else {
            throw updateErr;
          }
        }
      }
      syncedCount += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`Outbox sync failed for ${mut.collection}/${mut.docId} (${mut.operation}):`, msg);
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

export async function claimPhoneIndex(
  uid: string,
  nextPhoneRaw?: string,
  prevPhoneRaw?: string
): Promise<void> {
  const nextPhone = normalizePhoneNumber(nextPhoneRaw);
  const prevPhone = normalizePhoneNumber(prevPhoneRaw);

  if (nextPhone) {
    const claimRef = doc(db, 'phoneIndex', nextPhone);
    const existing = await getDoc(claimRef);
    if (existing.exists()) {
      const ownerUid = String(existing.data()?.ownerUid || '');
      if (ownerUid && ownerUid !== uid) {
        throw new Error(DUPLICATE_ACCOUNT_PHONE_ERROR);
      }
    } else {
      try {
        await setDoc(claimRef, {
          ownerUid: uid,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        // Re-check in case another user claimed this exact phone concurrently
        const recheck = await getDoc(claimRef).catch(() => null);
        if (recheck?.exists() && String(recheck.data()?.ownerUid || '') !== uid) {
          throw new Error(DUPLICATE_ACCOUNT_PHONE_ERROR);
        }
        throw err;
      }
    }
  }

  if (prevPhone && prevPhone !== nextPhone) {
    const prevRef = doc(db, 'phoneIndex', prevPhone);
    const prevSnap = await getDoc(prevRef).catch(() => null);
    if (prevSnap?.exists() && String(prevSnap.data()?.ownerUid || '') === uid) {
      await deleteDoc(prevRef).catch(() => {});
    }
  }
}

export async function saveBusinessProfileRemote(
  profile: BusinessProfile,
  prevPhoneRaw?: string
): Promise<void> {
  // Enforce global phone uniqueness BEFORE writing any profile or wholesaler document
  await claimPhoneIndex(profile.uid, profile.phone, prevPhoneRaw);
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

  const isAdmin =
    Boolean(auth.currentUser?.emailVerified) &&
    auth.currentUser?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  try {
    const existingWholesaler = await getDoc(wholesalerRef);
    const safeName = profile.businessName.trim().slice(0, 140) || 'My Business';
    const safePhone = (profile.phone || '').trim().slice(0, 40);
    const safeAddress = profile.address.trim().slice(0, 300) || '-';

    if (existingWholesaler.exists()) {
      const ex = existingWholesaler.data() as Record<string, unknown>;
      const exStatus = ex.approvalStatus as WholesalerApprovalStatus | undefined;
      if (isAdmin) {
        await updateDoc(wholesalerRef, {
          businessName: safeName,
          phone: safePhone,
          address: safeAddress,
          active: profile.isOnlineWholesaler,
          approvalStatus: profile.isOnlineWholesaler ? 'approved' : exStatus || 'pending',
          updatedAt: serverTimestamp(),
        });
      } else if (!profile.isOnlineWholesaler) {
        await updateDoc(wholesalerRef, {
          businessName: safeName,
          phone: safePhone,
          address: safeAddress,
          active: false,
          approvalStatus: exStatus === 'rejected' ? 'rejected' : 'pending',
          updatedAt: serverTimestamp(),
        });
      } else if (ex.active === true || exStatus === 'approved') {
        await updateDoc(wholesalerRef, {
          businessName: safeName,
          phone: safePhone,
          address: safeAddress,
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(wholesalerRef, {
          businessName: safeName,
          phone: safePhone,
          address: safeAddress,
          active: false,
          approvalStatus: 'pending',
          updatedAt: serverTimestamp(),
        });
      }
    } else if (profile.isOnlineWholesaler) {
      await setDoc(wholesalerRef, {
        ownerUid: profile.uid,
        businessName: safeName,
        phone: safePhone,
        address: safeAddress,
        active: isAdmin,
        approvalStatus: isAdmin ? 'approved' : 'pending',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wholesalers/${profile.uid}`);
  }
}

export async function ensureWholesalerDocument(profile: BusinessProfile): Promise<void> {
  if (!profile.isOnlineWholesaler) return;
  const isAdmin =
    Boolean(auth.currentUser?.emailVerified) &&
    auth.currentUser?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
  const wholesalerRef = doc(db, 'wholesalers', profile.uid);
  try {
    const existingWholesaler = await getDoc(wholesalerRef);
    if (!existingWholesaler.exists()) {
      await setDoc(wholesalerRef, {
        ownerUid: profile.uid,
        businessName: profile.businessName.trim().slice(0, 140) || 'My Business',
        phone: (profile.phone || '').trim().slice(0, 40),
        address: profile.address.trim().slice(0, 300) || '-',
        active: isAdmin,
        approvalStatus: isAdmin ? 'approved' : 'pending',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wholesalers/${profile.uid}`);
  }
}

function mapWholesalerDoc(id: string, raw: Record<string, unknown>): Wholesaler {
  const active = Boolean(raw.active);
  const rawStatus = raw.approvalStatus;
  const approvalStatus: WholesalerApprovalStatus =
    rawStatus === 'pending' || rawStatus === 'approved' || rawStatus === 'rejected'
      ? rawStatus
      : active
      ? 'approved'
      : 'pending';
  return {
    ownerUid: String(raw.ownerUid || id),
    businessName: String(raw.businessName || ''),
    phone: typeof raw.phone === 'string' ? raw.phone : '',
    address: String(raw.address || ''),
    active,
    approvalStatus,
    updatedAt: normalizeTimestampField(raw.updatedAt),
    catalog: [],
  };
}

export async function fetchMyWholesalerStatus(uid: string): Promise<Wholesaler | null> {
  const path = `wholesalers/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'wholesalers', uid));
    if (!snap.exists()) return null;
    return mapWholesalerDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchAllWholesalersForAdmin(): Promise<Wholesaler[]> {
  try {
    const snap = await getDocs(query(collection(db, 'wholesalers'), limit(200)));
    return snap.docs
      .map((d) => mapWholesalerDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => {
        const order: Record<WholesalerApprovalStatus, number> = {
          pending: 0,
          approved: 1,
          rejected: 2,
        };
        const diff =
          order[a.approvalStatus || 'pending'] - order[b.approvalStatus || 'pending'];
        if (diff !== 0) return diff;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'wholesalers');
  }
}

export async function updateWholesalerApprovalRemote(
  wholesalerUid: string,
  approvalStatus: WholesalerApprovalStatus
): Promise<void> {
  const path = `wholesalers/${wholesalerUid}`;
  try {
    await updateDoc(doc(db, 'wholesalers', wholesalerUid), {
      approvalStatus,
      active: approvalStatus === 'approved',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchAllUsersForAdmin(): Promise<AdminUserRecord[]> {
  try {
    const [membersSnap, profilesSnap, wholesalersSnap] = await Promise.all([
      getDocs(query(collection(db, 'members'), limit(300))),
      getDocs(query(collection(db, 'businessProfiles'), limit(300))),
      getDocs(query(collection(db, 'wholesalers'), limit(300))),
    ]);

    const memberMap = new Map<string, Record<string, unknown>>();
    membersSnap.docs.forEach((d) => memberMap.set(d.id, d.data() as Record<string, unknown>));

    const profileMap = new Map<string, Record<string, unknown>>();
    profilesSnap.docs.forEach((d) => profileMap.set(d.id, d.data() as Record<string, unknown>));

    const wholesalerMap = new Map<string, Wholesaler>();
    wholesalersSnap.docs.forEach((d) =>
      wholesalerMap.set(d.id, mapWholesalerDoc(d.id, d.data() as Record<string, unknown>))
    );

    const allUids = new Set<string>([
      ...memberMap.keys(),
      ...profileMap.keys(),
      ...wholesalerMap.keys(),
    ]);

    const records: AdminUserRecord[] = [];
    for (const uid of allUids) {
      const m = memberMap.get(uid);
      const p = profileMap.get(uid);
      const w = wholesalerMap.get(uid);
      const isOnlineWholesaler = Boolean(p?.isOnlineWholesaler || w);
      const displayName = String(m?.displayName || p?.businessName || w?.businessName || 'Unnamed User');
      const businessName = String(p?.businessName || w?.businessName || displayName);
      const email = String(p?.email || m?.email || '');
      const phone = String(p?.phone || w?.phone || '');
      const address = String(p?.address || w?.address || '');
      const accountActive = m ? m.active !== false : true;
      const approvalStatus: WholesalerApprovalStatus | 'not_requested' = isOnlineWholesaler
        ? w?.approvalStatus || (w?.active ? 'approved' : 'pending')
        : 'not_requested';
      const updatedAtRaw = w?.updatedAt || p?.updatedAt || m?.updatedAt;

      records.push({
        uid,
        email,
        displayName,
        businessName,
        phone,
        address,
        isOnlineWholesaler,
        accountActive,
        approvalStatus,
        wholesalerActive: Boolean(w?.active),
        updatedAt: normalizeTimestampField(updatedAtRaw),
      });
    }

    return records.sort((a, b) => {
      if (a.approvalStatus === 'pending' && b.approvalStatus !== 'pending') return -1;
      if (b.approvalStatus === 'pending' && a.approvalStatus !== 'pending') return 1;
      if (!a.accountActive && b.accountActive) return -1;
      if (!b.accountActive && a.accountActive) return 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'members');
  }
}

export async function setUserAccountActiveRemote(
  targetUid: string,
  active: boolean
): Promise<void> {
  const path = `members/${targetUid}`;
  try {
    await updateDoc(doc(db, 'members', targetUid), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchUserProductsForAdmin(ownerUid: string): Promise<Product[]> {
  const path = `tenants/${ownerUid}/products`;
  try {
    const snap = await getDocs(query(tenantCollectionRef(ownerUid, 'products'), limit(300)));
    return snap.docs
      .map((d) => normalizeDoc<Product>(d.data() as Record<string, unknown>, d.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function subscribeToMemberStatus(
  uid: string,
  onStatusChange: (active: boolean) => void
): () => void {
  return onSnapshot(
    doc(db, 'members', uid),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      onStatusChange(data.active !== false);
    },
    (err) => {
      console.warn('Member status listener error:', err);
    }
  );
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
    return snap.docs.map((d) => mapWholesalerDoc(d.id, d.data() as Record<string, unknown>));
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
      items: stripUndefinedDeep(order.items),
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

export function subscribeToOnlineOrdersForUser(
  uid: string,
  callbacks: {
    onOrdersUpdated: (orders: OnlineOrder[]) => void;
    onOrderAdded?: (order: OnlineOrder, role: 'buyer' | 'seller') => void;
    onOrderStatusChanged?: (
      order: OnlineOrder,
      previousStatus: OnlineOrderStatus,
      nextStatus: OnlineOrderStatus
    ) => void;
    onError?: (err: Error) => void;
  }
): () => void {
  const buyerMap = new Map<string, OnlineOrder>();
  const sellerMap = new Map<string, OnlineOrder>();
  const knownStatuses = new Map<string, OnlineOrderStatus>();
  let buyerInitialized = false;
  let sellerInitialized = false;

  const emitMerged = () => {
    const merged = new Map<string, OnlineOrder>();
    for (const [id, order] of buyerMap.entries()) merged.set(id, order);
    for (const [id, order] of sellerMap.entries()) merged.set(id, order);
    const list = Array.from(merged.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    callbacks.onOrdersUpdated(list);
  };

  const handleSnapshot = (
    snap: {
      docs: Array<{ id: string; data: () => Record<string, unknown> }>;
      docChanges: () => Array<{
        type: 'added' | 'modified' | 'removed';
        doc: { id: string; data: () => Record<string, unknown> };
      }>;
    },
    targetMap: Map<string, OnlineOrder>,
    role: 'buyer' | 'seller',
    isInitialized: () => boolean,
    markInitialized: () => void
  ) => {
    const nextMap = new Map<string, OnlineOrder>();
    for (const d of snap.docs) {
      const normalized = normalizeDoc<OnlineOrder>(d.data(), d.id);
      nextMap.set(d.id, normalized);
    }

    const ready = isInitialized();
    const changes = snap.docChanges();
    const prevKnown = new Map(knownStatuses);

    // Update target map & tracked statuses before emitting callbacks
    targetMap.clear();
    for (const [id, order] of nextMap.entries()) {
      targetMap.set(id, order);
      knownStatuses.set(id, order.status);
    }

    if (ready) {
      for (const change of changes) {
        const order = nextMap.get(change.doc.id);
        if (!order) continue;
        if (change.type === 'added' && !prevKnown.has(order.id)) {
          callbacks.onOrderAdded?.(order, role);
        } else if (change.type === 'modified') {
          const prevStatus = prevKnown.get(order.id);
          if (prevStatus && prevStatus !== order.status) {
            callbacks.onOrderStatusChanged?.(order, prevStatus, order.status);
          }
        }
      }
    } else {
      markInitialized();
    }

    emitMerged();
  };

  const buyerQuery = query(
    collection(db, 'onlineOrders'),
    where('buyerUid', '==', uid),
    limit(100)
  );
  const sellerQuery = query(
    collection(db, 'onlineOrders'),
    where('wholesalerUid', '==', uid),
    limit(100)
  );

  const unsubBuyer = onSnapshot(
    buyerQuery,
    (snap) =>
      handleSnapshot(
        snap,
        buyerMap,
        'buyer',
        () => buyerInitialized,
        () => {
          buyerInitialized = true;
        }
      ),
    (err) => {
      console.warn('Real-time buyer orders listener error:', err);
      callbacks.onError?.(err);
    }
  );

  const unsubSeller = onSnapshot(
    sellerQuery,
    (snap) =>
      handleSnapshot(
        snap,
        sellerMap,
        'seller',
        () => sellerInitialized,
        () => {
          sellerInitialized = true;
        }
      ),
    (err) => {
      console.warn('Real-time seller orders listener error:', err);
      callbacks.onError?.(err);
    }
  );

  return () => {
    unsubBuyer();
    unsubSeller();
  };
}

export function subscribeToDocumentsForUser(
  uid: string,
  callbacks: {
    onDocumentsUpdated: (docs: TradeDocument[]) => void;
    onDocumentAdded?: (doc: TradeDocument) => void;
    onError?: (err: Error) => void;
  }
): () => void {
  const seenIds = new Set<string>();
  let initialized = false;

  const docsQuery = query(tenantCollectionRef(uid, 'documents'), limit(300));
  return onSnapshot(
    docsQuery,
    (snap) => {
      const list = snap.docs
        .map((d) => normalizeDoc<TradeDocument>(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      if (initialized) {
        for (const change of snap.docChanges()) {
          if (change.type === 'added' && !seenIds.has(change.doc.id)) {
            const added = list.find((item) => item.id === change.doc.id);
            if (added) {
              callbacks.onDocumentAdded?.(added);
            }
          }
        }
      } else {
        initialized = true;
      }

      for (const item of list) seenIds.add(item.id);
      callbacks.onDocumentsUpdated(list);
    },
    (err) => {
      console.warn('Real-time documents listener error:', err);
      callbacks.onError?.(err);
    }
  );
}

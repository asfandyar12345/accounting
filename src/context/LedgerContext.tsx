import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildJournalForDocument,
  buildJournalForPayment,
  buildJournalForStockAdjustment,
  formatCurrency,
  getDocPrefix,
  round2,
  todayIso,
  uid,
} from '../lib/accountingEngine';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  signInWithGooglePopup,
  signOutAccount,
} from '../lib/firebase';
import {
  claimPhoneIndex,
  createOnlineOrderRemote,
  ensureTenantDocument,
  ensureWholesalerDocument,
  fetchAllUsersForAdmin,
  fetchAllWholesalersForAdmin,
  fetchBusinessProfile,
  fetchMyWholesalerStatus,
  fetchOnlineOrdersForUser,
  fetchUserProductsForAdmin,
  fetchWholesalerCatalog,
  fetchWholesalersDirectory,
  flushOutboxQueue,
  pullWorkspaceFromFirestore,
  saveBusinessProfileRemote,
  setUserAccountActiveRemote,
  subscribeToDocumentsForUser,
  subscribeToMemberStatus,
  subscribeToOnlineOrdersForUser,
  syncWholesalerCatalogItem,
  updateOnlineOrderStatusRemote,
  updateWholesalerApprovalRemote,
} from '../lib/firestoreSync';
import {
  DUPLICATE_ACCOUNT_PHONE_ERROR,
  DUPLICATE_CONTACT_PHONE_ERROR,
  INVALID_PHONE_ERROR,
  isValidPhoneNumber,
  normalizePhoneNumber,
} from '../lib/phoneUtils';
import {
  getDeviceId,
  loadConflicts,
  loadLocalSnapshot,
  loadNotifications,
  loadOutbox,
  nextProvisionalDocNumber,
  saveConflicts,
  saveLocalSnapshot,
  saveNotifications,
  saveOutbox,
} from '../lib/offlineStore';
import { buildEmptyWorkspace, buildSampleWorkspace } from '../lib/seedData';
import {
  ROLE_PERMISSIONS,
  type Account,
  type AdminUserRecord,
  type AppNotification,
  type AppSection,
  type AuditLog,
  type BusinessProfile,
  type Contact,
  type JournalEntry,
  type LineItem,
  type NotificationKind,
  type OnlineOrder,
  type OnlineOrderItem,
  type OnlineOrderStatus,
  type OrgMember,
  type OrgSettings,
  type OutboxMutation,
  type Payment,
  type PaymentMethod,
  type PaymentTerms,
  type Product,
  type ProductCategory,
  type RolePermissions,
  type StockAdjustment,
  type SyncCollection,
  type SyncConflict,
  type TaxRate,
  type TradeDocument,
  type UserRole,
  type Wholesaler,
  type WholesalerApprovalStatus,
  type WholesalerCatalogItem,
  type WorkspaceSnapshot,
} from '../types/accounting';

export type WorkspaceMode = 'unselected' | 'cloud' | 'sandbox';

interface ToastMessage {
  id: string;
  tone: 'success' | 'warning' | 'error' | 'info';
  text: string;
}

interface LedgerContextValue {
  mode: WorkspaceMode;
  authReady: boolean;
  profileChecked: boolean;
  accountSuspended: boolean;
  user: User | null;
  actorUid: string;
  role: UserRole;
  permissions: RolePermissions;
  data: WorkspaceSnapshot;
  isOnline: boolean;
  simulatedOffline: boolean;
  isSyncing: boolean;
  outbox: OutboxMutation[];
  conflicts: SyncConflict[];
  lastSyncedAt: string | null;
  toasts: ToastMessage[];
  pushToast: (tone: ToastMessage['tone'], text: string) => void;
  dismissToast: (id: string) => void;
  notifications: AppNotification[];
  unreadNotificationsCount: number;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  clearNotifications: () => void;
  onlineOrderTabRequest: { tab: 'new' | 'sent' | 'incoming'; seq: number } | null;
  requestOnlineOrderTab: (tab: 'new' | 'sent' | 'incoming') => void;
  pendingOrderInvoice: { order: OnlineOrder; contactId: string; seq: number } | null;
  requestInvoiceFromOrder: (order: OnlineOrder) => Contact | null;
  clearPendingOrderInvoice: () => void;
  setSimulatedOffline: (offline: boolean) => void;
  enterSandboxMode: (loadSample?: boolean) => void;
  signInGoogle: () => Promise<void>;
  signOutWorkspace: () => Promise<void>;
  setSandboxRole: (role: UserRole) => void;
  loadSampleData: () => void;
  clearWorkspaceData: () => void;
  triggerSync: () => Promise<void>;
  resolveConflict: (conflictId: string, resolution: 'local' | 'remote') => Promise<void>;
  simulateTestConflict: () => void;

  // Domain mutations
  updateSettings: (next: Partial<OrgSettings>) => void;
  saveBusinessProfile: (input: {
    businessName: string;
    email: string;
    phone?: string;
    address: string;
    isOnlineWholesaler: boolean;
    isLicensedPharmacist: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  isPlatformAdmin: boolean;
  myWholesalerStatus: Wholesaler | null;
  approvalRequests: Wholesaler[];
  adminUsers: AdminUserRecord[];
  refreshWholesalers: () => Promise<void>;
  refreshApprovalRequests: () => Promise<void>;
  refreshAdminUsers: () => Promise<void>;
  reviewWholesalerRegistration: (wholesalerUid: string, status: WholesalerApprovalStatus) => Promise<boolean>;
  setUserAccountActive: (targetUid: string, active: boolean) => Promise<boolean>;
  loadUserProductsForAdmin: (ownerUid: string) => Promise<Product[]>;
  loadSellerCatalog: (sellerUid: string) => Promise<WholesalerCatalogItem[]>;
  submitOnlineOrder: (input: {
    wholesaler: Wholesaler;
    buyerBusinessName: string;
    buyerPhone?: string;
    buyerAddress?: string;
    notes?: string;
    items: OnlineOrderItem[];
  }) => Promise<OnlineOrder | null>;
  updateOnlineOrderStatus: (orderId: string, status: OnlineOrderStatus) => Promise<void>;
  saveTaxRate: (rate: Omit<TaxRate, 'updatedAt' | 'updatedBy'>) => void;
  saveCategory: (cat: Omit<ProductCategory, 'updatedAt' | 'updatedBy'>) => void;
  saveProduct: (product: Omit<Product, 'id' | 'sku' | 'unit' | 'version' | 'updatedAt' | 'updatedBy' | 'deviceId'> & { id?: string; sku?: string; unit?: string }) => void;
  adjustStock: (productId: string, quantityDelta: number, reason: string, reference?: string) => void;
  saveContact: (contact: Omit<Contact, 'id' | 'version' | 'updatedAt' | 'updatedBy' | 'deviceId'> & { id?: string }) => { ok: boolean; error?: string };
  deleteContact: (contactId: string) => void;
  ensureCustomerFromOrder: (order: OnlineOrder) => Contact | null;
  createTradeDocument: (
    input: Omit<TradeDocument, 'id' | 'docNumber' | 'isProvisional' | 'version' | 'createdAt' | 'updatedAt' | 'createdBy' | 'deviceId'>,
    initialPayment?: { amount: number; method: PaymentMethod; accountId: string; reference?: string },
    options?: { docNumber?: string }
  ) => TradeDocument | null;
  updateTradeDocument: (
    docId: string,
    input: {
      contactId: string;
      contactName: string;
      contactPhone?: string;
      issueDate: string;
      subtotal: number;
      discountTotal: number;
      totalAmount: number;
      totalProfit: number;
      paymentTerms?: PaymentTerms;
      notes?: string;
      lineItems: LineItem[];
    }
  ) => TradeDocument | null;
  convertQuotationToInvoice: (quoteId: string) => TradeDocument | null;
  convertPurchaseOrderToBill: (poId: string) => TradeDocument | null;
  voidTradeDocument: (docId: string) => void;
  recordPayment: (input: {
    docId: string;
    amount: number;
    method: PaymentMethod;
    paymentDate: string;
    accountId: string;
    reference?: string;
    notes?: string;
  }) => void;
  saveAccount: (acc: Omit<Account, 'updatedAt' | 'updatedBy'>) => void;
  postManualJournal: (entry: {
    entryDate: string;
    description: string;
    lines: Array<{ accountId: string; debit: number; credit: number; memo?: string }>;
  }) => boolean;
  voidJournalEntry: (entryId: string) => void;
  updateMemberRole: (targetUid: string, nextRole: UserRole, active: boolean) => Promise<void>;
}

const LedgerContext = createContext<LedgerContextValue | null>(null);

function overlayPendingMutations(
  pulled: WorkspaceSnapshot,
  mutations: OutboxMutation[]
): WorkspaceSnapshot {
  if (mutations.length === 0) return pulled;
  const next: WorkspaceSnapshot = {
    ...pulled,
    products: [...pulled.products],
    contacts: [...pulled.contacts],
    categories: [...pulled.categories],
    taxRates: [...pulled.taxRates],
    accounts: [...pulled.accounts],
    documents: [...pulled.documents],
    payments: [...pulled.payments],
    stockAdjustments: [...pulled.stockAdjustments],
    journalEntries: [...pulled.journalEntries],
    counters: [...pulled.counters],
    auditLogs: [...pulled.auditLogs],
  };

  for (const mut of mutations) {
    if (mut.status === 'conflict' || mut.collection === 'onlineOrders') continue;
    if (mut.collection === 'settings') {
      if (mut.operation !== 'delete') {
        next.settings = { ...next.settings, ...(mut.payload as Partial<WorkspaceSnapshot['settings']>) };
      }
      continue;
    }

    const col = mut.collection;
    const applyTo = <T extends { id: string }>(arr: T[]): T[] => {
      if (mut.operation === 'delete') return arr.filter((item) => item.id !== mut.docId);
      const idx = arr.findIndex((item) => item.id === mut.docId);
      if (idx >= 0) {
        const copy = [...arr];
        copy[idx] = { ...copy[idx], ...(mut.payload as Partial<T>) };
        return copy;
      }
      return [{ ...(mut.payload as T), id: mut.docId }, ...arr];
    };

    switch (col) {
      case 'products':
        next.products = applyTo(next.products);
        break;
      case 'contacts':
        next.contacts = applyTo(next.contacts);
        break;
      case 'categories':
        next.categories = applyTo(next.categories);
        break;
      case 'taxRates':
        next.taxRates = applyTo(next.taxRates);
        break;
      case 'accounts':
        next.accounts = applyTo(next.accounts);
        break;
      case 'documents':
        next.documents = applyTo(next.documents);
        break;
      case 'payments':
        next.payments = applyTo(next.payments);
        break;
      case 'stockAdjustments':
        next.stockAdjustments = applyTo(next.stockAdjustments);
        break;
      case 'journalEntries':
        next.journalEntries = applyTo(next.journalEntries);
        break;
      case 'counters':
        next.counters = applyTo(next.counters);
        break;
      case 'auditLogs':
        next.auditLogs = applyTo(next.auditLogs);
        break;
    }
  }
  return next;
}

export function LedgerProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<WorkspaceMode>('unselected');
  const [authReady, setAuthReady] = useState(false);
  const [profileChecked, setProfileChecked] = useState(false);
  const [accountSuspended, setAccountSuspended] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [cloudRole, setCloudRole] = useState<UserRole>('Admin');
  const [sandboxRole, setSandboxRoleState] = useState<UserRole>('Admin');
  const [data, setData] = useState<WorkspaceSnapshot>(() => buildEmptyWorkspace());
  const [networkOnline, setNetworkOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [outbox, setOutbox] = useState<OutboxMutation[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [onlineOrderTabRequest, setOnlineOrderTabRequest] = useState<{
    tab: 'new' | 'sent' | 'incoming';
    seq: number;
  } | null>(null);
  const [pendingOrderInvoice, setPendingOrderInvoice] = useState<{
    order: OnlineOrder;
    contactId: string;
    seq: number;
  } | null>(null);
  const syncedOrderCustomerIdsRef = useRef<Set<string>>(new Set());
  const [myWholesalerStatus, setMyWholesalerStatus] = useState<Wholesaler | null>(null);
  const [approvalRequests, setApprovalRequests] = useState<Wholesaler[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);

  const isOnline = networkOnline && !simulatedOffline;
  const role: UserRole = mode === 'cloud' ? cloudRole : sandboxRole;
  const permissions = useMemo(() => ROLE_PERMISSIONS[role], [role]);
  const isPlatformAdmin = Boolean(
    mode === 'cloud' &&
      user?.emailVerified &&
      user?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
  const actorUid = mode === 'cloud' && user ? user.uid : 'local-sandbox';
  const storageScope = mode === 'cloud' && user ? user.uid : mode === 'sandbox' ? 'sandbox' : null;
  const hydratedScopeRef = useRef<string | null>(null);

  const dataRef = useRef(data);
  dataRef.current = data;
  const outboxRef = useRef(outbox);
  outboxRef.current = outbox;
  const conflictsRef = useRef(conflicts);
  conflictsRef.current = conflicts;

  const seenLocalOrderIdsRef = useRef<Set<string>>(new Set());
  const seenLocalOrderStatusesRef = useRef<Map<string, OnlineOrderStatus>>(new Map());
  const seenLocalDocIdsRef = useRef<Set<string>>(new Set());

  const pushToast = useCallback((tone: ToastMessage['tone'], text: string) => {
    const id = uid('toast');
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addNotification = useCallback(
    (input: {
      kind: NotificationKind;
      title: string;
      message: string;
      targetSection?: AppSection;
      targetTab?: 'sent' | 'incoming';
      toastTone?: ToastMessage['tone'];
      skipToast?: boolean;
    }) => {
      const entry: AppNotification = {
        id: uid('notif'),
        kind: input.kind,
        title: input.title,
        message: input.message,
        createdAt: new Date().toISOString(),
        read: false,
        targetSection: input.targetSection,
        targetTab: input.targetTab,
      };
      setNotifications((prev) => [entry, ...prev].slice(0, 50));
      if (!input.skipToast) {
        pushToast(input.toastTone || 'info', `${input.title}: ${input.message}`);
      }
    },
    [pushToast]
  );

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const markNotificationRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  const requestOnlineOrderTab = useCallback((tab: 'new' | 'sent' | 'incoming') => {
    setOnlineOrderTabRequest({ tab, seq: Date.now() });
  }, []);

  // Pre-auth ping removed to speed up initial startup

  // Network listeners
  useEffect(() => {
    const onOnline = () => setNetworkOnline(true);
    const onOffline = () => setNetworkOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Persist changes locally to user-scoped IndexedDB ONLY when that exact user's scope is hydrated
  useEffect(() => {
    if (storageScope && hydratedScopeRef.current === storageScope) {
      saveLocalSnapshot(storageScope, data);
    }
  }, [data, storageScope]);

  useEffect(() => {
    if (storageScope && hydratedScopeRef.current === storageScope) {
      saveOutbox(storageScope, outbox);
    }
  }, [outbox, storageScope]);

  useEffect(() => {
    if (storageScope && hydratedScopeRef.current === storageScope) {
      saveConflicts(storageScope, conflicts);
    }
  }, [conflicts, storageScope]);

  useEffect(() => {
    if (storageScope && hydratedScopeRef.current === storageScope) {
      saveNotifications(storageScope, notifications);
    }
  }, [notifications, storageScope]);

  // Auth gate & fast parallel per-user tenant bootstrap (prevents onboarding flash on new devices)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        setMyWholesalerStatus(null);
        setApprovalRequests([]);
        setAdminUsers([]);
        setNotifications([]);
        setAccountSuspended(false);
        setProfileChecked(true);
        seenLocalOrderIdsRef.current.clear();
        seenLocalOrderStatusesRef.current.clear();
        seenLocalDocIdsRef.current.clear();
        setAuthReady(true);
        return;
      }

      const isAdminAccount = Boolean(
        fbUser.emailVerified &&
          fbUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
      );

      // Immediately wipe previous user's state & hold authReady until profile check resolves
      hydratedScopeRef.current = null;
      setProfileChecked(false);
      setAuthReady(false);
      setAccountSuspended(false);
      const emptyForUser = buildEmptyWorkspace(fbUser.uid);
      setData(emptyForUser);
      setOutbox([]);
      setConflicts([]);
      setNotifications([]);
      setLastSyncedAt(null);
      setMyWholesalerStatus(null);
      setApprovalRequests([]);
      setAdminUsers([]);
      seenLocalOrderIdsRef.current.clear();
      seenLocalOrderStatusesRef.current.clear();
      seenLocalDocIdsRef.current.clear();
      setUser(fbUser);
      setCloudRole('Admin');
      setMode('cloud');

      try {
        // Single fast parallel batch: local cache + member status + business profile + tenant existence
        const mRef = doc(db, 'members', fbUser.uid);
        const tRef = doc(db, 'tenants', fbUser.uid);
        const [
          localSnap,
          localOutbox,
          localConflicts,
          localNotifications,
          mSnap,
          profile,
          tSnap,
        ] = await Promise.all([
          loadLocalSnapshot(fbUser.uid),
          loadOutbox(fbUser.uid),
          loadConflicts(fbUser.uid),
          loadNotifications(fbUser.uid),
          getDoc(mRef).catch(() => null),
          fetchBusinessProfile(fbUser.uid).catch(() => null),
          getDoc(tRef).catch(() => null),
        ]);

        if (auth.currentUser?.uid !== fbUser.uid) return;

        const baseFallback = localSnap || emptyForUser;
        const mData = mSnap?.exists() ? (mSnap.data() as Record<string, unknown>) : null;
        const tData = tSnap?.exists() ? (tSnap.data() as Record<string, unknown>) : null;
        const isSuspended = Boolean(mData && mData.active === false && !isAdminAccount);

        // Determine business profile without ever flashing onboarding for existing/old app users
        let resolvedProfile: BusinessProfile | undefined =
          profile || localSnap?.businessProfile || undefined;
        if (!resolvedProfile && (mData || tData)) {
          const nowIso = new Date().toISOString();
          resolvedProfile = {
            uid: fbUser.uid,
            businessName: String(
              tData?.businessName ||
                mData?.displayName ||
                baseFallback.settings.businessName ||
                fbUser.displayName ||
                'My Business'
            ),
            email: String(mData?.email || fbUser.email || ''),
            phone: baseFallback.settings.phone || '',
            address: baseFallback.settings.address || '-',
            isOnlineWholesaler: false,
            isLicensedPharmacist: true,
            agreedMedicalOnlyAt: nowIso,
            updatedAt: nowIso,
          };
        }

        hydratedScopeRef.current = fbUser.uid;
        setOutbox(localOutbox);
        setConflicts(localConflicts);
        setNotifications(localNotifications);
        setAccountSuspended(isSuspended);
        setData({
          ...baseFallback,
          businessProfile: resolvedProfile,
        });
        setProfileChecked(true);
        setAuthReady(true);

        // Run remaining setup & full cloud sync in the background so UI opens instantly
        void (async () => {
          try {
            if (!mSnap?.exists() && fbUser.emailVerified && fbUser.email) {
              await setDoc(mRef, {
                uid: fbUser.uid,
                email: fbUser.email,
                displayName: fbUser.displayName || fbUser.email.split('@')[0],
                role: 'Admin',
                active: true,
                updatedAt: serverTimestamp(),
              }).catch(() => {});
            }

            await ensureTenantDocument(
              fbUser.uid,
              resolvedProfile?.businessName ||
                baseFallback.settings.businessName ||
                fbUser.displayName ||
                'My Business'
            ).catch(() => {});

            if (resolvedProfile?.phone) {
              await claimPhoneIndex(fbUser.uid, resolvedProfile.phone).catch(() => {});
            }

            if (profile?.isOnlineWholesaler) {
              await ensureWholesalerDocument(profile).catch(() => {});
            }

            const [pulled, wholesalers, onlineOrders, ownWholesaler, pendingApprovals, allUsers] =
              await Promise.all([
                pullWorkspaceFromFirestore(fbUser.uid, baseFallback),
                fetchWholesalersDirectory().catch(() => [] as Wholesaler[]),
                fetchOnlineOrdersForUser(fbUser.uid).catch(() => [] as OnlineOrder[]),
                fetchMyWholesalerStatus(fbUser.uid).catch(() => null),
                isAdminAccount
                  ? fetchAllWholesalersForAdmin().catch(() => [] as Wholesaler[])
                  : Promise.resolve([] as Wholesaler[]),
                isAdminAccount
                  ? fetchAllUsersForAdmin().catch(() => [] as AdminUserRecord[])
                  : Promise.resolve([] as AdminUserRecord[]),
              ]);

            if (auth.currentUser?.uid !== fbUser.uid) return;

            setMyWholesalerStatus(ownWholesaler);
            setApprovalRequests(pendingApprovals);
            setAdminUsers(allUsers);
            setData((prev) => ({
              ...overlayPendingMutations(pulled, outboxRef.current),
              businessProfile: prev.businessProfile || resolvedProfile,
              wholesalers,
              onlineOrders:
                prev.onlineOrders && prev.onlineOrders.length > 0 && onlineOrders.length === 0
                  ? prev.onlineOrders
                  : onlineOrders,
            }));
            setLastSyncedAt(new Date().toISOString());
          } catch (bgErr) {
            console.warn('Background cloud sync fallback:', bgErr);
          }
        })();
      } catch (err) {
        console.warn('Cloud bootstrap fell back to this user\'s local offline cache:', err);
        hydratedScopeRef.current = fbUser.uid;
        setProfileChecked(true);
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  // Real-time account suspension/reopen listener (instant enforcement with no page refresh)
  useEffect(() => {
    if (mode !== 'cloud' || !user?.uid) return;
    const currentUid = user.uid;
    if (isPlatformAdmin) {
      setAccountSuspended(false);
      return;
    }
    const unsub = subscribeToMemberStatus(currentUid, (isActive) => {
      if (auth.currentUser?.uid !== currentUid) return;
      setAccountSuspended(!isActive);
    });
    return () => unsub();
  }, [mode, user?.uid, isPlatformAdmin]);

  const enqueueMutation = useCallback(
    (
      collection: SyncCollection,
      docId: string,
      operation: 'create' | 'update' | 'delete',
      payload: Record<string, unknown>,
      baseVersion?: number
    ) => {
      if (mode !== 'cloud') return;
      const mut: OutboxMutation = {
        id: uid('mut'),
        collection,
        docId,
        operation,
        payload,
        baseVersion,
        status: 'pending',
        attempts: 0,
        createdAt: new Date().toISOString(),
      };
      setOutbox((prev) => [...prev, mut]);
    },
    [mode]
  );

  const triggerSync = useCallback(async () => {
    if (mode !== 'cloud' || !user) {
      pushToast('info', 'Offline sandbox stores all data locally in IndexedDB.');
      return;
    }
    if (!isOnline) {
      pushToast('warning', 'Currently offline. Pending changes remain safely queued.');
      return;
    }
    if (isSyncing) return;

    setIsSyncing(true);
    try {
      const pending = outboxRef.current.filter((m) => m.status === 'pending' || m.status === 'failed');
      const attemptedIds = new Set(pending.map((m) => m.id));
      const flushResult = await flushOutboxQueue(pending, conflictsRef.current, user.uid);
      const newlyQueued = outboxRef.current.filter((m) => !attemptedIds.has(m.id));
      const nextOutbox = [...flushResult.remaining, ...newlyQueued];
      setOutbox(nextOutbox);
      setConflicts(flushResult.conflicts);

      const [pulled, wholesalers, onlineOrders] = await Promise.all([
        pullWorkspaceFromFirestore(user.uid, dataRef.current),
        fetchWholesalersDirectory().catch(() => dataRef.current.wholesalers || []),
        fetchOnlineOrdersForUser(user.uid).catch(() => dataRef.current.onlineOrders || []),
      ]);
      // Overlay any failed, pending, or mid-sync queued mutations so local edits never disappear
      const mergedPulled = overlayPendingMutations(pulled, nextOutbox);
      if (flushResult.reconciledDocNumbers.length > 0) {
        mergedPulled.documents = mergedPulled.documents.map((d) => {
          const match = flushResult.reconciledDocNumbers.find((r) => r.docId === d.id);
          return match
            ? { ...d, provisionalNumber: d.docNumber, docNumber: match.newNumber, isProvisional: false }
            : d;
        });
      }
      // Preserve any already-fetched per-seller catalog metadata
      const existingCatalogMap = new Map(
        (dataRef.current.wholesalers || []).map((w) => [w.ownerUid, w.catalog || []])
      );
      const mergedWholesalers = wholesalers.map((w) => ({
        ...w,
        catalog: existingCatalogMap.get(w.ownerUid) || [],
      }));
      setData({
        ...mergedPulled,
        businessProfile: dataRef.current.businessProfile,
        wholesalers: mergedWholesalers,
        onlineOrders,
      });
      setLastSyncedAt(new Date().toISOString());

      const failedCount = nextOutbox.filter((m) => m.status === 'failed').length;
      if (flushResult.conflicts.length > conflictsRef.current.length) {
        pushToast('warning', 'Sync paused on version conflict(s). Review in Sync Center.');
      } else if (failedCount > 0) {
        pushToast('warning', `${failedCount} change(s) could not sync to Cloud yet and remain saved locally.`);
      } else {
        pushToast(
          'success',
          flushResult.syncedCount > 0
            ? `Synced ${flushResult.syncedCount} change(s) to your private Cloud workspace.`
            : 'Workspace is up to date.'
        );
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setIsSyncing(false);
    }
  }, [mode, user, isOnline, isSyncing, pushToast]);

  // Auto-flush when coming back online in cloud mode
  useEffect(() => {
    if (mode === 'cloud' && isOnline && outbox.some((m) => m.status === 'pending') && !isSyncing) {
      const timer = setTimeout(() => {
        triggerSync();
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [mode, isOnline, outbox.length, isSyncing, triggerSync]);

  const appendAuditLog = useCallback(
    (action: string, entityType: string, entityId: string, summary: string) => {
      const entry: AuditLog = {
        id: uid('log'),
        action,
        entityType,
        entityId,
        summary,
        actorUid,
        actorRole: role,
        createdAt: new Date().toISOString(),
      };
      setData((prev) => ({
        ...prev,
        auditLogs: [entry, ...prev.auditLogs].slice(0, 200),
      }));
      enqueueMutation('auditLogs', entry.id, 'create', entry as unknown as Record<string, unknown>);
    },
    [actorUid, role, enqueueMutation]
  );

  const allocateLocalDocNumber = useCallback(
    (counterId: string, prefix: string): string => {
      if (!isOnline && mode === 'cloud') {
        return nextProvisionalDocNumber(prefix, storageScope || 'cloud');
      }
      const existing = dataRef.current.counters.find((c) => c.id === counterId);
      const seq = existing ? existing.nextSeq : 1;
      const now = new Date().toISOString();
      const updatedCounter = { id: counterId, prefix, nextSeq: seq + 1, updatedAt: now, updatedBy: actorUid };
      setData((prev) => {
        const has = prev.counters.some((c) => c.id === counterId);
        return {
          ...prev,
          counters: has
            ? prev.counters.map((c) => (c.id === counterId ? updatedCounter : c))
            : [...prev.counters, updatedCounter],
        };
      });
      enqueueMutation('counters', counterId, existing ? 'update' : 'create', updatedCounter);
      const year = new Date().getFullYear();
      return `${prefix}-${year}-${String(seq).padStart(4, '0')}`;
    },
    [isOnline, mode, actorUid, storageScope, enqueueMutation]
  );

  const enterSandboxMode = useCallback(
    async (loadSample = true) => {
      hydratedScopeRef.current = null;
      setMode('sandbox');
      setSandboxRoleState('Admin');
      const [localSnap, localOutbox, localConflicts] = await Promise.all([
        loadLocalSnapshot('sandbox'),
        loadOutbox('sandbox'),
        loadConflicts('sandbox'),
      ]);
      hydratedScopeRef.current = 'sandbox';
      setOutbox(localOutbox);
      setConflicts(localConflicts);
      if (localSnap) {
        setData(localSnap);
      } else if (loadSample) {
        const sample = buildSampleWorkspace('local-sandbox');
        setData(sample);
        pushToast('success', 'Loaded sample business dataset locally in IndexedDB.');
      } else {
        setData(buildEmptyWorkspace('local-sandbox'));
      }
    },
    [pushToast]
  );

  const signInGoogle = useCallback(async () => {
    try {
      await signInWithGooglePopup();
      pushToast('success', 'Signed in with Google.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  }, [pushToast]);

  const signOutWorkspace = useCallback(async () => {
    hydratedScopeRef.current = null;
    if (mode === 'cloud') await signOutAccount();
    setMode('unselected');
    setUser(null);
    setData(buildEmptyWorkspace());
    setOutbox([]);
    setConflicts([]);
    setNotifications([]);
    setLastSyncedAt(null);
    setMyWholesalerStatus(null);
    setApprovalRequests([]);
    setAdminUsers([]);
    setAccountSuspended(false);
    setProfileChecked(true);
    seenLocalOrderIdsRef.current.clear();
    seenLocalOrderStatusesRef.current.clear();
    seenLocalDocIdsRef.current.clear();
  }, [mode]);

  const loadSampleData = useCallback(() => {
    const sample = buildSampleWorkspace(actorUid);
    setData(sample);
    if (mode === 'cloud') {
      enqueueMutation('settings', 'default', 'create', sample.settings as unknown as Record<string, unknown>);
      sample.categories.forEach((c) => enqueueMutation('categories', c.id, 'create', c as unknown as Record<string, unknown>));
      sample.products.forEach((p) => enqueueMutation('products', p.id, 'create', p as unknown as Record<string, unknown>));
      sample.contacts.forEach((c) => enqueueMutation('contacts', c.id, 'create', c as unknown as Record<string, unknown>));
      sample.accounts.forEach((a) => enqueueMutation('accounts', a.id, 'create', a as unknown as Record<string, unknown>));
      sample.taxRates.forEach((t) => enqueueMutation('taxRates', t.id, 'create', t as unknown as Record<string, unknown>));
      sample.documents.forEach((d) => enqueueMutation('documents', d.id, 'create', d as unknown as Record<string, unknown>));
      sample.payments.forEach((p) => enqueueMutation('payments', p.id, 'create', p as unknown as Record<string, unknown>));
      sample.journalEntries.forEach((j) => enqueueMutation('journalEntries', j.id, 'create', j as unknown as Record<string, unknown>));
    }
    pushToast('success', 'Sample business data loaded (balanced ledger verified).');
  }, [actorUid, mode, enqueueMutation, pushToast]);

  const clearWorkspaceData = useCallback(() => {
    const empty = buildEmptyWorkspace(actorUid);
    setData({
      ...empty,
      businessProfile: dataRef.current.businessProfile,
      wholesalers: dataRef.current.wholesalers || [],
      onlineOrders: dataRef.current.onlineOrders || [],
    });
    setOutbox([]);
    setConflicts([]);
    pushToast('info', 'Local workspace reset to empty Chart of Accounts.');
  }, [actorUid, pushToast]);

  const resolveConflict = useCallback(
    async (conflictId: string, resolution: 'local' | 'remote') => {
      const target = conflictsRef.current.find((c) => c.id === conflictId);
      if (!target) return;

      if (resolution === 'remote') {
        setData((prev) => {
          if (target.collection === 'products') {
            return {
              ...prev,
              products: prev.products.map((p) =>
                p.id === target.docId ? (target.remoteData as unknown as Product) : p
              ),
            };
          }
          if (target.collection === 'documents') {
            return {
              ...prev,
              documents: prev.documents.map((d) =>
                d.id === target.docId ? (target.remoteData as unknown as TradeDocument) : d
              ),
            };
          }
          return prev;
        });
        setOutbox((prev) => prev.filter((m) => m.id !== target.mutationId));
      } else {
        const nextVersion = Number(target.remoteData.version || 1) + 1;
        setOutbox((prev) =>
          prev.map((m) =>
            m.id === target.mutationId
              ? {
                  ...m,
                  status: 'pending',
                  baseVersion: undefined,
                  payload: { ...m.payload, version: nextVersion },
                }
              : m
          )
        );
      }

      setConflicts((prev) => prev.filter((c) => c.id !== conflictId));
      pushToast('success', `Conflict resolved using ${resolution === 'local' ? 'local edits' : 'remote version'}.`);
    },
    [pushToast]
  );

  const simulateTestConflict = useCallback(() => {
    const sampleProduct = dataRef.current.products[0];
    if (!sampleProduct) {
      pushToast('warning', 'Add a product first to simulate a sync conflict.');
      return;
    }
    const mutId = uid('mut-cnf');
    const localCopy = { ...sampleProduct, salePrice: round2(sampleProduct.salePrice + 5), stockQty: sampleProduct.stockQty - 2, version: sampleProduct.version + 1 };
    const remoteCopy = { ...sampleProduct, salePrice: round2(sampleProduct.salePrice + 12), stockQty: sampleProduct.stockQty - 5, version: sampleProduct.version + 2, deviceId: 'DEV-ANDROID' };
    setConflicts((prev) => [
      {
        id: uid('cnf'),
        mutationId: mutId,
        collection: 'products',
        docId: sampleProduct.id,
        label: sampleProduct.name,
        localData: localCopy as unknown as Record<string, unknown>,
        remoteData: remoteCopy as unknown as Record<string, unknown>,
        detectedAt: new Date().toISOString(),
      },
      ...prev,
    ]);
    pushToast('warning', `Conflict detected on ${sampleProduct.name}. Resolve it in Sync Center.`);
  }, [pushToast]);

  const updateSettings = useCallback(
    (next: Partial<OrgSettings>) => {
      const updated: OrgSettings = {
        ...dataRef.current.settings,
        ...next,
        updatedAt: new Date().toISOString(),
        updatedBy: actorUid,
      };
      setData((prev) => ({ ...prev, settings: updated }));
      enqueueMutation('settings', 'default', 'update', updated as unknown as Record<string, unknown>);
      appendAuditLog('UPDATE_SETTINGS', 'settings', 'default', `Updated settings for ${updated.businessName}`);
      pushToast('success', 'Business settings saved.');
    },
    [actorUid, enqueueMutation, appendAuditLog, pushToast]
  );

  const saveBusinessProfile = useCallback(
    async (input: {
      businessName: string;
      email: string;
      phone?: string;
      address: string;
      isOnlineWholesaler: boolean;
      isLicensedPharmacist: boolean;
    }): Promise<{ ok: boolean; error?: string }> => {
      const resolvedEmail =
        mode === 'cloud' && user?.email ? user.email.trim() : input.email.trim();
      const resolvedPhone = (input.phone || '').trim();

      if (!input.businessName.trim() || !resolvedEmail || !input.address.trim()) {
        const msg = 'Business name, email, and address are required.';
        pushToast('error', msg);
        return { ok: false, error: msg };
      }
      if (!input.isLicensedPharmacist) {
        const msg = 'Please confirm the licensed pharmacist category A/B agreement.';
        pushToast('error', msg);
        return { ok: false, error: msg };
      }
      if (input.isOnlineWholesaler && !resolvedPhone) {
        const msg = 'WhatsApp number is required for online/wholesaler listings.';
        pushToast('error', msg);
        return { ok: false, error: msg };
      }
      if (resolvedPhone && !isValidPhoneNumber(resolvedPhone)) {
        pushToast('error', INVALID_PHONE_ERROR);
        return { ok: false, error: INVALID_PHONE_ERROR };
      }

      const now = new Date().toISOString();
      const prevProfile = dataRef.current.businessProfile;
      const prevPhone = prevProfile?.phone || dataRef.current.settings.phone || '';
      const profile: BusinessProfile = {
        uid: actorUid,
        businessName: input.businessName.trim(),
        email: resolvedEmail,
        phone: resolvedPhone,
        address: input.address.trim(),
        isOnlineWholesaler: Boolean(input.isOnlineWholesaler),
        isLicensedPharmacist: true,
        agreedMedicalOnlyAt: prevProfile?.agreedMedicalOnlyAt || now,
        updatedAt: now,
      };

      // Validate global phone uniqueness and persist remotely BEFORE updating local state
      // so duplicate phone registrations stay blocked on the registration/settings form.
      let remoteSaved = false;
      if (mode === 'cloud' && isOnline && user) {
        try {
          await saveBusinessProfileRemote(profile, prevPhone);
          remoteSaved = true;
        } catch (err) {
          const message = err instanceof Error ? err.message : '';
          if (message === DUPLICATE_ACCOUNT_PHONE_ERROR) {
            pushToast('error', DUPLICATE_ACCOUNT_PHONE_ERROR);
            return { ok: false, error: DUPLICATE_ACCOUNT_PHONE_ERROR };
          }
          pushToast('warning', message || 'Saved locally; cloud profile sync pending.');
        }
      }

      const alreadyApproved = Boolean(
        isPlatformAdmin || myWholesalerStatus?.approvalStatus === 'approved' || myWholesalerStatus?.active
      );
      const nextApprovalStatus: WholesalerApprovalStatus = alreadyApproved ? 'approved' : 'pending';
      const selfWholesaler: Wholesaler = {
        ownerUid: actorUid,
        businessName: profile.businessName,
        phone: profile.phone,
        address: profile.address,
        active: profile.isOnlineWholesaler && alreadyApproved,
        approvalStatus: nextApprovalStatus,
        updatedAt: now,
      };

      setData((prev) => {
        const others = (prev.wholesalers || []).filter((w) => w.ownerUid !== actorUid);
        const includeSelf = profile.isOnlineWholesaler && alreadyApproved;
        return {
          ...prev,
          businessProfile: profile,
          settings: {
            ...prev.settings,
            businessName: profile.businessName,
            email: profile.email,
            phone: profile.phone,
            address: profile.address,
            updatedAt: now,
            updatedBy: actorUid,
          },
          wholesalers: includeSelf ? [selfWholesaler, ...others] : others,
        };
      });

      if (profile.isOnlineWholesaler) {
        setMyWholesalerStatus(selfWholesaler);
      } else if (myWholesalerStatus) {
        setMyWholesalerStatus({
          ...myWholesalerStatus,
          businessName: profile.businessName,
          phone: profile.phone,
          address: profile.address,
          active: false,
          approvalStatus:
            myWholesalerStatus.approvalStatus === 'rejected' ? 'rejected' : 'pending',
          updatedAt: now,
        });
      }

      if (remoteSaved && mode === 'cloud' && isOnline && user) {
        try {
          if (profile.isOnlineWholesaler) {
            const products = dataRef.current.products;
            await Promise.all(
              products.slice(0, 100).map((p) => syncWholesalerCatalogItem(user.uid, p, true))
            );
          }
          const [refreshedOwn, refreshedDirectory, refreshedAll] = await Promise.all([
            fetchMyWholesalerStatus(user.uid).catch(() => null),
            fetchWholesalersDirectory().catch(() => null),
            isPlatformAdmin ? fetchAllWholesalersForAdmin().catch(() => null) : Promise.resolve(null),
          ]);
          if (refreshedOwn) setMyWholesalerStatus(refreshedOwn);
          if (refreshedDirectory) {
            setData((prev) => ({ ...prev, wholesalers: refreshedDirectory }));
          }
          if (refreshedAll) setApprovalRequests(refreshedAll);
        } catch {
          // Non-fatal follow-up refresh error
        }
      }

      if (profile.isOnlineWholesaler && !isPlatformAdmin && !alreadyApproved) {
        pushToast('info', 'Wholesaler registration submitted for administrator approval.');
      } else {
        pushToast('success', 'Business registration saved.');
      }
      return { ok: true };
    },
    [actorUid, mode, isOnline, user, isPlatformAdmin, myWholesalerStatus, pushToast]
  );

  const refreshApprovalRequests = useCallback(async () => {
    if (!isPlatformAdmin || mode !== 'cloud' || !isOnline) return;
    try {
      const items = await fetchAllWholesalersForAdmin();
      setApprovalRequests(items);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to load wholesaler approvals.');
    }
  }, [isPlatformAdmin, mode, isOnline, pushToast]);

  const refreshAdminUsers = useCallback(async () => {
    if (!isPlatformAdmin || mode !== 'cloud' || !isOnline) return;
    try {
      const [users, items] = await Promise.all([
        fetchAllUsersForAdmin(),
        fetchAllWholesalersForAdmin().catch(() => [] as Wholesaler[]),
      ]);
      setAdminUsers(users);
      setApprovalRequests(items);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to load users list.');
    }
  }, [isPlatformAdmin, mode, isOnline, pushToast]);

  const reviewWholesalerRegistration = useCallback(
    async (wholesalerUid: string, status: WholesalerApprovalStatus): Promise<boolean> => {
      if (!isPlatformAdmin) {
        pushToast('error', 'Only the administrator can approve or reject wholesaler registrations.');
        return false;
      }
      if (mode !== 'cloud' || !isOnline) {
        pushToast('warning', 'You must be online to review wholesaler registrations.');
        return false;
      }
      try {
        await updateWholesalerApprovalRemote(wholesalerUid, status);
        const now = new Date().toISOString();
        setApprovalRequests((prev) =>
          prev.map((item) =>
            item.ownerUid === wholesalerUid
              ? { ...item, approvalStatus: status, active: status === 'approved', updatedAt: now }
              : item
          )
        );
        setAdminUsers((prev) =>
          prev.map((u) =>
            u.uid === wholesalerUid
              ? {
                  ...u,
                  approvalStatus: status,
                  wholesalerActive: status === 'approved',
                  updatedAt: now,
                }
              : u
          )
        );
        if (wholesalerUid === actorUid) {
          setMyWholesalerStatus((prev) =>
            prev
              ? { ...prev, approvalStatus: status, active: status === 'approved', updatedAt: now }
              : prev
          );
        }
        const refreshedDirectory = await fetchWholesalersDirectory().catch(() => null);
        if (refreshedDirectory) {
          setData((prev) => ({ ...prev, wholesalers: refreshedDirectory }));
        }
        pushToast(
          'success',
          status === 'approved'
            ? 'Wholesaler approved and activated in Online Order.'
            : status === 'rejected'
            ? 'Wholesaler registration rejected.'
            : 'Wholesaler moved back to pending approval.'
        );
        return true;
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Failed to update approval status.');
        return false;
      }
    },
    [isPlatformAdmin, mode, isOnline, actorUid, pushToast]
  );

  const setUserAccountActive = useCallback(
    async (targetUid: string, active: boolean): Promise<boolean> => {
      if (!isPlatformAdmin) {
        pushToast('error', 'Only the administrator can suspend or reopen accounts.');
        return false;
      }
      if (mode !== 'cloud' || !isOnline) {
        pushToast('warning', 'You must be online to change account status.');
        return false;
      }
      try {
        await setUserAccountActiveRemote(targetUid, active);
        const now = new Date().toISOString();
        setAdminUsers((prev) =>
          prev.map((u) => (u.uid === targetUid ? { ...u, accountActive: active, updatedAt: now } : u))
        );
        pushToast(
          'success',
          active ? 'Account reopened successfully.' : 'Account suspended.'
        );
        return true;
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Failed to update account status.');
        return false;
      }
    },
    [isPlatformAdmin, mode, isOnline, pushToast]
  );

  const loadUserProductsForAdmin = useCallback(
    async (ownerUid: string): Promise<Product[]> => {
      if (!isPlatformAdmin) return [];
      return fetchUserProductsForAdmin(ownerUid);
    },
    [isPlatformAdmin]
  );

  const refreshWholesalers = useCallback(async () => {
    if (mode !== 'cloud' || !isOnline) {
      pushToast('info', 'Showing locally stored wholesaler directory.');
      return;
    }
    try {
      const [wholesalers, onlineOrders] = await Promise.all([
        fetchWholesalersDirectory(),
        user ? fetchOnlineOrdersForUser(user.uid) : Promise.resolve(dataRef.current.onlineOrders || []),
      ]);
      setData((prev) => ({
        ...prev,
        wholesalers,
        onlineOrders,
      }));
      pushToast('success', 'Seller directory and orders refreshed.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to refresh sellers.');
    }
  }, [mode, isOnline, user, pushToast]);

  const loadSellerCatalog = useCallback(
    async (sellerUid: string): Promise<WholesalerCatalogItem[]> => {
      if (!sellerUid) return [];
      // Own business products are read directly from this tenant's live products
      if (sellerUid === actorUid) return [];
      if (mode !== 'cloud' || !isOnline) {
        const existing = (dataRef.current.wholesalers || []).find((w) => w.ownerUid === sellerUid);
        return (existing?.catalog || []).filter((c) => c.ownerUid === sellerUid && c.active);
      }
      try {
        const items = await fetchWholesalerCatalog(sellerUid);
        setData((prev) => ({
          ...prev,
          wholesalers: (prev.wholesalers || []).map((w) =>
            w.ownerUid === sellerUid ? { ...w, catalog: items } : w
          ),
        }));
        return items;
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Unable to load seller products.');
        return [];
      }
    },
    [actorUid, mode, isOnline, pushToast]
  );

  const submitOnlineOrder = useCallback(
    async (input: {
      wholesaler: Wholesaler;
      buyerBusinessName: string;
      buyerPhone?: string;
      buyerAddress?: string;
      notes?: string;
      items: OnlineOrderItem[];
    }): Promise<OnlineOrder | null> => {
      if (input.items.length === 0) {
        pushToast('error', 'Enter a quantity for at least one product.');
        return null;
      }
      const trimmedBuyerPhone = (input.buyerPhone || '').trim();
      if (trimmedBuyerPhone && !isValidPhoneNumber(trimmedBuyerPhone)) {
        pushToast('error', INVALID_PHONE_ERROR);
        return null;
      }
      const totalAmount = round2(input.items.reduce((s, item) => s + item.lineTotal, 0));
      const now = new Date().toISOString();
      const orderNumber = `ORD-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
      const order: OnlineOrder = {
        id: uid('ord'),
        orderNumber,
        buyerUid: actorUid,
        buyerBusinessName: input.buyerBusinessName.trim(),
        buyerPhone: trimmedBuyerPhone,
        buyerAddress: (input.buyerAddress || '').trim(),
        wholesalerUid: input.wholesaler.ownerUid,
        wholesalerName: input.wholesaler.businessName,
        wholesalerPhone: input.wholesaler.phone || '',
        wholesalerAddress: input.wholesaler.address || '',
        items: input.items,
        totalAmount,
        status: 'pending',
        notes: (input.notes || '').trim(),
        createdAt: now,
        updatedAt: now,
      };

      seenLocalOrderIdsRef.current.add(order.id);
      setData((prev) => ({
        ...prev,
        onlineOrders: [order, ...(prev.onlineOrders || []).filter((o) => o.id !== order.id)],
      }));

      if (mode === 'cloud' && isOnline && user) {
        try {
          await createOnlineOrderRemote(order);
        } catch (err) {
          pushToast('warning', err instanceof Error ? err.message : 'Order saved locally; cloud delivery failed.');
          return order;
        }
      }

      const currency = dataRef.current.settings.currency || 'PKR';
      addNotification({
        kind: 'new_order',
        title: 'New order placed',
        message: `${order.orderNumber} to ${order.wholesalerName} (${formatCurrency(order.totalAmount, currency)})`,
        targetSection: 'online_orders',
        targetTab: 'sent',
        toastTone: 'success',
      });
      return order;
    },
    [actorUid, mode, isOnline, user, pushToast, addNotification]
  );

  const updateOnlineOrderStatus = useCallback(
    async (orderId: string, status: OnlineOrderStatus) => {
      const target = (dataRef.current.onlineOrders || []).find((o) => o.id === orderId);
      const prevStatus = target?.status;
      const now = new Date().toISOString();
      seenLocalOrderStatusesRef.current.set(orderId, status);
      setData((prev) => ({
        ...prev,
        onlineOrders: (prev.onlineOrders || []).map((o) =>
          o.id === orderId ? { ...o, status, updatedAt: now } : o
        ),
      }));
      if (mode === 'cloud' && isOnline && user) {
        try {
          await updateOnlineOrderStatusRemote(orderId, status);
        } catch (err) {
          seenLocalOrderStatusesRef.current.delete(orderId);
          if (prevStatus) {
            setData((prev) => ({
              ...prev,
              onlineOrders: (prev.onlineOrders || []).map((o) =>
                o.id === orderId ? { ...o, status: prevStatus } : o
              ),
            }));
          }
          pushToast('error', err instanceof Error ? err.message : 'Failed to update order status in cloud.');
          return;
        }
      }
      const orderLabel = target?.orderNumber || 'Order';
      const statusLabel = status.charAt(0).toUpperCase() + status.slice(1);
      addNotification({
        kind: 'order_status',
        title: 'Order status updated',
        message: `${orderLabel} is now ${statusLabel}.`,
        targetSection: 'online_orders',
        targetTab: target?.wholesalerUid === actorUid ? 'incoming' : 'sent',
        toastTone: 'success',
      });
    },
    [mode, isOnline, user, actorUid, pushToast, addNotification]
  );

  // Real-time Firestore listeners for instant order & document updates + live notifications
  useEffect(() => {
    if (mode !== 'cloud' || !authReady || !user?.uid) return;
    const currentUid = user.uid;

    const unsubOrders = subscribeToOnlineOrdersForUser(currentUid, {
      onOrdersUpdated: (orders) => {
        if (auth.currentUser?.uid !== currentUid) return;
        setData((prev) => ({ ...prev, onlineOrders: orders }));
      },
      onOrderAdded: (order, orderRole) => {
        if (auth.currentUser?.uid !== currentUid) return;
        if (seenLocalOrderIdsRef.current.has(order.id)) return;
        const currency = dataRef.current.settings.currency || 'PKR';
        if (orderRole === 'seller') {
          ensureCustomerFromOrder(order);
          addNotification({
            kind: 'new_order',
            title: 'New order received',
            message: `${order.orderNumber} from ${order.buyerBusinessName} (${formatCurrency(order.totalAmount, currency)})`,
            targetSection: 'online_orders',
            targetTab: 'incoming',
            toastTone: 'info',
          });
        } else {
          addNotification({
            kind: 'new_order',
            title: 'New order placed',
            message: `${order.orderNumber} to ${order.wholesalerName} (${formatCurrency(order.totalAmount, currency)})`,
            targetSection: 'online_orders',
            targetTab: 'sent',
            toastTone: 'info',
          });
        }
      },
      onOrderStatusChanged: (order, previousStatus, nextStatus) => {
        if (auth.currentUser?.uid !== currentUid) return;
        const localStatus = seenLocalOrderStatusesRef.current.get(order.id);
        if (localStatus === nextStatus) {
          seenLocalOrderStatusesRef.current.delete(order.id);
          return;
        }
        const prevLabel = previousStatus.charAt(0).toUpperCase() + previousStatus.slice(1);
        const nextLabel = nextStatus.charAt(0).toUpperCase() + nextStatus.slice(1);
        addNotification({
          kind: 'order_status',
          title: 'Order status updated',
          message: `${order.orderNumber}: ${prevLabel} → ${nextLabel}`,
          targetSection: 'online_orders',
          targetTab: order.wholesalerUid === currentUid ? 'incoming' : 'sent',
          toastTone: 'info',
        });
      },
    });

    const unsubDocs = subscribeToDocumentsForUser(currentUid, {
      onDocumentsUpdated: (remoteDocs) => {
        if (auth.currentUser?.uid !== currentUid) return;
        const docMutations = outboxRef.current.filter(
          (m) => m.collection === 'documents' && m.status !== 'conflict'
        );
        setData((prev) => {
          const merged = overlayPendingMutations(
            { ...prev, documents: remoteDocs },
            docMutations
          );
          return { ...prev, documents: merged.documents };
        });
      },
      onDocumentAdded: (docRecord) => {
        if (auth.currentUser?.uid !== currentUid) return;
        if (seenLocalDocIdsRef.current.has(docRecord.id)) return;
        const currency = dataRef.current.settings.currency || 'PKR';
        const label = docRecord.docType.replace('_', ' ');
        const capLabel = label.charAt(0).toUpperCase() + label.slice(1);
        addNotification({
          kind: 'new_document',
          title: `New ${capLabel} created`,
          message: `${docRecord.docNumber} for ${docRecord.contactName} (${formatCurrency(docRecord.totalAmount, currency)})`,
          targetSection:
            docRecord.docType === 'bill' ||
            docRecord.docType === 'purchase_order' ||
            docRecord.docType === 'purchase_return'
              ? 'purchases'
              : 'sales',
          toastTone: 'info',
        });
      },
    });

    return () => {
      unsubOrders();
      unsubDocs();
    };
  }, [mode, authReady, user?.uid, addNotification]);

  const saveTaxRate = useCallback(
    (rate: Omit<TaxRate, 'updatedAt' | 'updatedBy'>) => {
      const exists = dataRef.current.taxRates.some((t) => t.id === rate.id);
      const record: TaxRate = { ...rate, updatedAt: new Date().toISOString(), updatedBy: actorUid };
      setData((prev) => {
        const mapped = prev.taxRates.map((t) => (rate.isDefault && t.id !== rate.id ? { ...t, isDefault: false } : t));
        return {
          ...prev,
          taxRates: exists ? mapped.map((t) => (t.id === rate.id ? record : t)) : [...mapped, record],
        };
      });
      enqueueMutation('taxRates', record.id, exists ? 'update' : 'create', record as unknown as Record<string, unknown>);
      pushToast('success', `Saved tax rate ${record.name} (${record.rate}%).`);
    },
    [actorUid, enqueueMutation, pushToast]
  );

  const saveCategory = useCallback(
    (cat: Omit<ProductCategory, 'updatedAt' | 'updatedBy'>) => {
      const exists = dataRef.current.categories.some((c) => c.id === cat.id);
      const record: ProductCategory = { ...cat, updatedAt: new Date().toISOString(), updatedBy: actorUid };
      setData((prev) => ({
        ...prev,
        categories: exists ? prev.categories.map((c) => (c.id === cat.id ? record : c)) : [...prev.categories, record],
      }));
      enqueueMutation('categories', record.id, exists ? 'update' : 'create', record as unknown as Record<string, unknown>);
      pushToast('success', `Saved category ${record.name}.`);
    },
    [actorUid, enqueueMutation, pushToast]
  );

  const saveProduct = useCallback(
    (input: Omit<Product, 'id' | 'sku' | 'unit' | 'version' | 'updatedAt' | 'updatedBy' | 'deviceId'> & { id?: string; sku?: string; unit?: string }) => {
      const id = input.id || uid('prod');
      const existing = dataRef.current.products.find((p) => p.id === id);
      const category = dataRef.current.categories.find((c) => c.id === input.categoryId);
      const record: Product = {
        ...input,
        id,
        name: input.name.trim().slice(0, 140),
        sku: (input.sku?.trim() || existing?.sku || 'ITEM').slice(0, 48),
        unit: (input.unit?.trim() || existing?.unit || 'pcs').slice(0, 20),
        categoryId: (input.categoryId || existing?.categoryId || 'cat-general').slice(0, 128),
        categoryName: (category?.name || input.categoryName || existing?.categoryName || 'General').slice(0, 80),
        costPrice: Math.max(0, Number(input.costPrice) || 0),
        salePrice: Math.max(0, Number(input.salePrice) || 0),
        discountPercent: Math.min(100, Math.max(0, Number(input.discountPercent) || 0)),
        stockQty: Number(input.stockQty) || 0,
        reorderLevel: Math.max(0, Number(input.reorderLevel) || 0),
        version: Math.max(1, Math.trunc(existing ? existing.version + 1 : 1)),
        deviceId: getDeviceId(),
        updatedAt: new Date().toISOString(),
        updatedBy: actorUid,
      };
      setData((prev) => ({
        ...prev,
        products: existing ? prev.products.map((p) => (p.id === id ? record : p)) : [record, ...prev.products],
      }));
      enqueueMutation('products', record.id, existing ? 'update' : 'create', record as unknown as Record<string, unknown>, existing?.version);
      if (mode === 'cloud' && isOnline && user && dataRef.current.businessProfile?.isOnlineWholesaler) {
        syncWholesalerCatalogItem(user.uid, record, true).catch(() => {});
      }
      appendAuditLog(existing ? 'UPDATE_PRODUCT' : 'CREATE_PRODUCT', 'product', record.id, `${existing ? 'Updated' : 'Created'} ${record.name}`);
      pushToast('success', `${existing ? 'Updated' : 'Added'} product ${record.name}.`);
    },
    [actorUid, mode, isOnline, user, enqueueMutation, appendAuditLog, pushToast]
  );

  const adjustStock = useCallback(
    (productId: string, quantityDelta: number, reason: string, reference = '') => {
      const prod = dataRef.current.products.find((p) => p.id === productId);
      if (!prod) return;
      const newQty = round2(prod.stockQty + quantityDelta);
      const now = new Date().toISOString();
      const updatedProd: Product = {
        ...prod,
        stockQty: newQty,
        version: prod.version + 1,
        deviceId: getDeviceId(),
        updatedAt: now,
        updatedBy: actorUid,
      };
      const adj: StockAdjustment = {
        id: uid('adj'),
        productId: prod.id,
        productSku: prod.sku,
        productName: prod.name,
        quantityDelta,
        previousQty: prod.stockQty,
        newQty,
        reason,
        reference,
        createdAt: now,
        createdBy: actorUid,
      };
      const jeNum = allocateLocalDocNumber('journal', 'JE');
      const je = buildJournalForStockAdjustment(prod, quantityDelta, reason, dataRef.current.accounts, jeNum, actorUid, adj.id);

      setData((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === prod.id ? updatedProd : p)),
        stockAdjustments: [adj, ...prev.stockAdjustments],
        journalEntries: je ? [je, ...prev.journalEntries] : prev.journalEntries,
      }));
      enqueueMutation('products', prod.id, 'update', { stockQty: newQty, version: updatedProd.version, deviceId: updatedProd.deviceId, updatedAt: now, updatedBy: actorUid }, prod.version);
      if (mode === 'cloud' && isOnline && user && dataRef.current.businessProfile?.isOnlineWholesaler) {
        syncWholesalerCatalogItem(user.uid, updatedProd, true).catch(() => {});
      }
      enqueueMutation('stockAdjustments', adj.id, 'create', adj as unknown as Record<string, unknown>);
      if (je) enqueueMutation('journalEntries', je.id, 'create', je as unknown as Record<string, unknown>);
      appendAuditLog('STOCK_ADJUST', 'product', prod.id, `Adjusted ${prod.name} by ${quantityDelta >= 0 ? '+' : ''}${quantityDelta} (${reason})`);
      pushToast('success', `Stock updated: ${prod.name} now at ${newQty}.`);
    },
    [actorUid, mode, isOnline, user, allocateLocalDocNumber, enqueueMutation, appendAuditLog, pushToast]
  );

  const saveContact = useCallback(
    (
      input: Omit<Contact, 'id' | 'version' | 'updatedAt' | 'updatedBy' | 'deviceId'> & { id?: string }
    ): { ok: boolean; error?: string } => {
      const id = input.id || uid('cnt');
      const trimmedPhone = (input.phone || '').trim();
      if (trimmedPhone && !isValidPhoneNumber(trimmedPhone)) {
        pushToast('error', INVALID_PHONE_ERROR);
        return { ok: false, error: INVALID_PHONE_ERROR };
      }
      const normalizedPhone = normalizePhoneNumber(trimmedPhone);

      if (normalizedPhone) {
        const duplicate = dataRef.current.contacts.find(
          (c) => c.id !== id && normalizePhoneNumber(c.phone) === normalizedPhone
        );
        if (duplicate) {
          pushToast('error', DUPLICATE_CONTACT_PHONE_ERROR);
          return { ok: false, error: DUPLICATE_CONTACT_PHONE_ERROR };
        }
      }

      const existing = dataRef.current.contacts.find((c) => c.id === id);
      const record: Contact = {
        ...input,
        id,
        phone: trimmedPhone,
        version: existing ? existing.version + 1 : 1,
        deviceId: getDeviceId(),
        updatedAt: new Date().toISOString(),
        updatedBy: actorUid,
      };
      dataRef.current = {
        ...dataRef.current,
        contacts: existing
          ? dataRef.current.contacts.map((c) => (c.id === id ? record : c))
          : [record, ...dataRef.current.contacts],
      };
      setData((prev) => ({
        ...prev,
        contacts: existing ? prev.contacts.map((c) => (c.id === id ? record : c)) : [record, ...prev.contacts],
      }));
      enqueueMutation('contacts', record.id, existing ? 'update' : 'create', record as unknown as Record<string, unknown>, existing?.version);
      pushToast('success', `Saved ${record.type === 'supplier' ? 'vendor' : record.type} ${record.name}.`);
      return { ok: true };
    },
    [actorUid, enqueueMutation, pushToast]
  );

  const deleteContact = useCallback(
    (contactId: string) => {
      const target = dataRef.current.contacts.find((c) => c.id === contactId);
      if (!target) return;
      dataRef.current = {
        ...dataRef.current,
        contacts: dataRef.current.contacts.filter((c) => c.id !== contactId),
      };
      setData((prev) => ({
        ...prev,
        contacts: prev.contacts.filter((c) => c.id !== contactId),
      }));
      enqueueMutation('contacts', contactId, 'delete', {});
      const label = target.type === 'supplier' ? 'vendor' : target.type === 'both' ? 'contact' : 'customer';
      appendAuditLog('DELETE_CONTACT', 'contact', contactId, `Deleted ${label} ${target.name}`);
      pushToast('info', `Deleted ${label} ${target.name}.`);
    },
    [enqueueMutation, appendAuditLog, pushToast]
  );

  const ensureCustomerFromOrder = useCallback(
    (order: OnlineOrder): Contact | null => {
      const buyerName = (order.buyerBusinessName || '').trim();
      if (!buyerName) return null;

      const buyerPhone = (order.buyerPhone || '').trim();
      const buyerAddress = (order.buyerAddress || '').trim();
      const buyerPhoneNorm = normalizePhoneNumber(buyerPhone);
      const safeUid = (order.buyerUid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
      const deterministicId = safeUid ? `cnt-ord-${safeUid}` : '';

      const contacts = dataRef.current.contacts;
      const existing = contacts.find((c) => {
        if (deterministicId && c.id === deterministicId) return true;
        if (c.name.trim().toLowerCase() === buyerName.toLowerCase()) return true;
        if (buyerPhoneNorm.length >= 7) {
          const cNorm = normalizePhoneNumber(c.phone);
          if (cNorm && cNorm === buyerPhoneNorm) return true;
        }
        return false;
      });

      const now = new Date().toISOString();
      if (existing) {
        const nextType: Contact['type'] = existing.type === 'supplier' ? 'both' : existing.type;
        const phoneTakenByOther =
          Boolean(buyerPhoneNorm) &&
          contacts.some((c) => c.id !== existing.id && normalizePhoneNumber(c.phone) === buyerPhoneNorm);
        const nextPhone = existing.phone?.trim()
          ? existing.phone
          : phoneTakenByOther
          ? existing.phone || ''
          : buyerPhone;
        const nextAddress = existing.address?.trim() ? existing.address : buyerAddress;
        const changed =
          nextType !== existing.type ||
          nextPhone !== (existing.phone || '') ||
          nextAddress !== (existing.address || '');

        if (!changed) return existing;

        const updated: Contact = {
          ...existing,
          type: nextType,
          phone: nextPhone,
          address: nextAddress,
          version: existing.version + 1,
          deviceId: getDeviceId(),
          updatedAt: now,
          updatedBy: actorUid,
        };
        dataRef.current = {
          ...dataRef.current,
          contacts: dataRef.current.contacts.map((c) => (c.id === updated.id ? updated : c)),
        };
        setData((prev) => ({
          ...prev,
          contacts: prev.contacts.map((c) => (c.id === updated.id ? updated : c)),
        }));
        enqueueMutation(
          'contacts',
          updated.id,
          'update',
          updated as unknown as Record<string, unknown>,
          existing.version
        );
        return updated;
      }

      const newContact: Contact = {
        id: deterministicId || uid('cnt'),
        type: 'customer',
        name: buyerName,
        phone: buyerPhone,
        address: buyerAddress,
        openingBalance: 0,
        active: true,
        version: 1,
        deviceId: getDeviceId(),
        updatedAt: now,
        updatedBy: actorUid,
      };
      dataRef.current = {
        ...dataRef.current,
        contacts: [newContact, ...dataRef.current.contacts],
      };
      setData((prev) => ({
        ...prev,
        contacts: prev.contacts.some((c) => c.id === newContact.id)
          ? prev.contacts
          : [newContact, ...prev.contacts],
      }));
      enqueueMutation(
        'contacts',
        newContact.id,
        'create',
        newContact as unknown as Record<string, unknown>
      );
      return newContact;
    },
    [actorUid, enqueueMutation]
  );

  // Backfill any incoming orders into the global customer list after workspace loads
  useEffect(() => {
    if (!authReady || (mode === 'cloud' && !profileChecked)) return;
    const incoming = (data.onlineOrders || []).filter((o) => o.wholesalerUid === actorUid);
    if (incoming.length === 0) return;
    incoming.forEach((order) => {
      if (syncedOrderCustomerIdsRef.current.has(order.id)) return;
      syncedOrderCustomerIdsRef.current.add(order.id);
      ensureCustomerFromOrder(order);
    });
  }, [authReady, mode, profileChecked, data.onlineOrders, actorUid, ensureCustomerFromOrder]);

  const clearPendingOrderInvoice = useCallback(() => {
    setPendingOrderInvoice(null);
  }, []);

  const requestInvoiceFromOrder = useCallback(
    (order: OnlineOrder): Contact | null => {
      const customer = ensureCustomerFromOrder(order);
      if (order.status === 'pending') {
        void updateOnlineOrderStatus(order.id, 'confirmed');
      }
      setPendingOrderInvoice({
        order,
        contactId: customer?.id || 'cnt-default-customer',
        seq: Date.now(),
      });
      return customer;
    },
    [ensureCustomerFromOrder, updateOnlineOrderStatus]
  );

  const createTradeDocument = useCallback(
    (
      input: Omit<TradeDocument, 'id' | 'docNumber' | 'isProvisional' | 'version' | 'createdAt' | 'updatedAt' | 'createdBy' | 'deviceId'>,
      initialPayment?: { amount: number; method: PaymentMethod; accountId: string; reference?: string },
      options?: { docNumber?: string }
    ): TradeDocument | null => {
      const prefix = getDocPrefix(
        input.docType,
        dataRef.current.settings.invoicePrefix,
        dataRef.current.settings.quotePrefix,
        dataRef.current.settings.billPrefix
      );
      const customDocNumber = options?.docNumber?.trim();
      const isProvisional = customDocNumber ? false : !isOnline && mode === 'cloud';
      const docNumber = customDocNumber || allocateLocalDocNumber(input.docType, prefix);
      const now = new Date().toISOString();

      const isNonPosting = input.docType === 'quotation' || input.docType === 'purchase_order';
      const validInitAmt =
        !isNonPosting && initialPayment && initialPayment.amount > 0
          ? round2(Math.min(initialPayment.amount, input.totalAmount))
          : 0;
      const resolvedStatus = isNonPosting
        ? input.status
        : validInitAmt >= input.totalAmount - 0.01 && input.totalAmount > 0
        ? 'paid'
        : validInitAmt > 0
        ? 'partial'
        : input.status;

      const docRecord: TradeDocument = {
        ...input,
        taxInclusive: false,
        taxTotal: 0,
        amountPaid: validInitAmt,
        status: resolvedStatus,
        id: uid('doc'),
        docNumber,
        isProvisional,
        version: 1,
        deviceId: getDeviceId(),
        createdAt: now,
        updatedAt: now,
        createdBy: actorUid,
      };

      const jeNum = !isNonPosting ? allocateLocalDocNumber('journal', 'JE') : '';
      const je = !isNonPosting
        ? buildJournalForDocument(docRecord, dataRef.current.accounts, dataRef.current.products, jeNum, actorUid)
        : null;

      let initPaymentRecord: Payment | null = null;
      let initPaymentJe: JournalEntry | null = null;
      if (validInitAmt > 0 && initialPayment) {
        initPaymentRecord = {
          id: uid('pay'),
          paymentType: docRecord.docType === 'bill' || docRecord.docType === 'purchase_return' ? 'paid' : 'received',
          docId: docRecord.id,
          docNumber: docRecord.docNumber,
          contactId: docRecord.contactId,
          contactName: docRecord.contactName,
          amount: validInitAmt,
          method: initialPayment.method,
          reference: initialPayment.reference || (input.paymentTerms === 'cash' ? 'Cash payment' : 'Partial payment'),
          paymentDate: docRecord.issueDate,
          accountId: initialPayment.accountId,
          notes: '',
          createdAt: now,
          createdBy: actorUid,
        };
        const payJeNum = allocateLocalDocNumber('journal', 'JE');
        initPaymentJe = buildJournalForPayment(initPaymentRecord, dataRef.current.accounts, payJeNum, actorUid);
      }

      // Calculate inventory movements
      const stockDeltaByProduct = new Map<string, number>();
      if (!isNonPosting) {
        const sign = docRecord.docType === 'invoice' || docRecord.docType === 'purchase_return' ? -1 : 1;
        for (const li of docRecord.lineItems) {
          if (!li.productId) continue;
          stockDeltaByProduct.set(li.productId, (stockDeltaByProduct.get(li.productId) || 0) + sign * li.quantity);
        }
      }

      const newAdjustments: StockAdjustment[] = [];
      const updatedProducts = dataRef.current.products.map((prod) => {
        if (!prod.trackInventory) return prod;
        const delta = stockDeltaByProduct.get(prod.id);
        if (!delta) return prod;
        const newQty = round2(prod.stockQty + delta);
        const adj: StockAdjustment = {
          id: uid('adj'),
          productId: prod.id,
          productSku: prod.sku,
          productName: prod.name,
          quantityDelta: delta,
          previousQty: prod.stockQty,
          newQty,
          reason: `${docRecord.docType.replace('_', ' ')} ${docRecord.docNumber}`,
          reference: docRecord.docNumber,
          createdAt: now,
          createdBy: actorUid,
        };
        newAdjustments.push(adj);
        return { ...prod, stockQty: newQty, version: prod.version + 1, deviceId: getDeviceId(), updatedAt: now, updatedBy: actorUid };
      });

      const newJournalEntries = [initPaymentJe, je].filter((entry): entry is JournalEntry => Boolean(entry));

      setData((prev) => ({
        ...prev,
        documents: [docRecord, ...prev.documents],
        payments: initPaymentRecord ? [initPaymentRecord, ...prev.payments] : prev.payments,
        products: updatedProducts,
        stockAdjustments: [...newAdjustments, ...prev.stockAdjustments],
        journalEntries: newJournalEntries.length > 0 ? [...newJournalEntries, ...prev.journalEntries] : prev.journalEntries,
      }));

      enqueueMutation('documents', docRecord.id, 'create', docRecord as unknown as Record<string, unknown>);
      if (je) enqueueMutation('journalEntries', je.id, 'create', je as unknown as Record<string, unknown>);
      if (initPaymentRecord) enqueueMutation('payments', initPaymentRecord.id, 'create', initPaymentRecord as unknown as Record<string, unknown>);
      if (initPaymentJe) enqueueMutation('journalEntries', initPaymentJe.id, 'create', initPaymentJe as unknown as Record<string, unknown>);
      newAdjustments.forEach((adj) => {
        const p = updatedProducts.find((item) => item.id === adj.productId);
        if (p) {
          enqueueMutation('products', p.id, 'update', { stockQty: p.stockQty, version: p.version, deviceId: p.deviceId, updatedAt: now, updatedBy: actorUid }, p.version - 1);
          if (mode === 'cloud' && isOnline && user && dataRef.current.businessProfile?.isOnlineWholesaler) {
            syncWholesalerCatalogItem(user.uid, p, true).catch(() => {});
          }
        }
        enqueueMutation('stockAdjustments', adj.id, 'create', adj as unknown as Record<string, unknown>);
      });

      seenLocalDocIdsRef.current.add(docRecord.id);
      appendAuditLog('CREATE_DOCUMENT', docRecord.docType, docRecord.id, `Created ${docRecord.docNumber} for ${docRecord.contactName} (${docRecord.totalAmount.toFixed(2)})`);
      const currency = dataRef.current.settings.currency || 'PKR';
      const label = docRecord.docType.replace('_', ' ');
      const capLabel = label.charAt(0).toUpperCase() + label.slice(1);
      addNotification({
        kind: 'new_document',
        title: `New ${capLabel} created`,
        message: `${docRecord.docNumber} for ${docRecord.contactName} (${formatCurrency(docRecord.totalAmount, currency)})`,
        targetSection:
          docRecord.docType === 'bill' ||
          docRecord.docType === 'purchase_order' ||
          docRecord.docType === 'purchase_return'
            ? 'purchases'
            : 'sales',
        skipToast: true,
      });
      pushToast(
        isProvisional ? 'warning' : 'success',
        isProvisional
          ? `Saved offline with provisional number ${docNumber}. Will reconcile on sync.`
          : isNonPosting
          ? `Created ${capLabel} ${docNumber}.`
          : `Created ${docNumber} and posted balanced ledger entry.`
      );
      return docRecord;
    },
    [isOnline, mode, user, actorUid, allocateLocalDocNumber, enqueueMutation, appendAuditLog, pushToast, addNotification]
  );

  const updateTradeDocument = useCallback(
    (
      docId: string,
      input: {
        contactId: string;
        contactName: string;
        contactPhone?: string;
        issueDate: string;
        subtotal: number;
        discountTotal: number;
        totalAmount: number;
        totalProfit: number;
        paymentTerms?: PaymentTerms;
        notes?: string;
        lineItems: LineItem[];
      }
    ): TradeDocument | null => {
      const target = dataRef.current.documents.find((d) => d.id === docId);
      if (!target) return null;

      const now = new Date().toISOString();
      const deviceId = getDeviceId();
      const isNonPosting = target.docType === 'quotation' || target.docType === 'purchase_order';
      const shouldReconcilePosting = !isNonPosting && target.status !== 'void';

      const nextStatus: TradeDocument['status'] =
        isNonPosting || target.status === 'void'
          ? target.status
          : target.amountPaid >= input.totalAmount - 0.01 && input.totalAmount > 0
          ? 'paid'
          : target.amountPaid > 0
          ? 'partial'
          : 'sent';

      const nextVersion = target.version + 1;
      const updatedDoc: TradeDocument = {
        ...target,
        contactId: input.contactId,
        contactName: input.contactName,
        contactPhone: input.contactPhone ?? target.contactPhone ?? '',
        issueDate: input.issueDate,
        dueDate: input.issueDate,
        taxInclusive: false,
        subtotal: input.subtotal,
        taxTotal: 0,
        discountTotal: input.discountTotal,
        totalAmount: input.totalAmount,
        totalProfit: input.totalProfit,
        paymentTerms: isNonPosting ? undefined : input.paymentTerms ?? target.paymentTerms,
        notes: input.notes ?? target.notes ?? '',
        lineItems: input.lineItems,
        status: nextStatus,
        version: nextVersion,
        deviceId,
        updatedAt: now,
      };

      const newAdjustments: StockAdjustment[] = [];
      let updatedProducts = dataRef.current.products;
      const voidedJeIds: string[] = [];
      let replacementJe: JournalEntry | null = null;

      if (shouldReconcilePosting) {
        const sign = target.docType === 'invoice' || target.docType === 'purchase_return' ? -1 : 1;
        const oldDeltaByProduct = new Map<string, number>();
        for (const li of target.lineItems) {
          if (!li.productId) continue;
          oldDeltaByProduct.set(li.productId, (oldDeltaByProduct.get(li.productId) || 0) + sign * li.quantity);
        }
        const newDeltaByProduct = new Map<string, number>();
        for (const li of updatedDoc.lineItems) {
          if (!li.productId) continue;
          newDeltaByProduct.set(li.productId, (newDeltaByProduct.get(li.productId) || 0) + sign * li.quantity);
        }
        const affectedProductIds = new Set<string>([
          ...Array.from(oldDeltaByProduct.keys()),
          ...Array.from(newDeltaByProduct.keys()),
        ]);

        updatedProducts = dataRef.current.products.map((prod) => {
          if (!prod.trackInventory || !affectedProductIds.has(prod.id)) return prod;
          const netDelta = round2((newDeltaByProduct.get(prod.id) || 0) - (oldDeltaByProduct.get(prod.id) || 0));
          if (netDelta === 0) return prod;
          const newQty = round2(prod.stockQty + netDelta);
          const adj: StockAdjustment = {
            id: uid('adj'),
            productId: prod.id,
            productSku: prod.sku,
            productName: prod.name,
            quantityDelta: netDelta,
            previousQty: prod.stockQty,
            newQty,
            reason: `Edited ${updatedDoc.docType.replace('_', ' ')} ${updatedDoc.docNumber}`,
            reference: updatedDoc.docNumber,
            createdAt: now,
            createdBy: actorUid,
          };
          newAdjustments.push(adj);
          return {
            ...prod,
            stockQty: newQty,
            version: prod.version + 1,
            deviceId,
            updatedAt: now,
            updatedBy: actorUid,
          };
        });

        dataRef.current.journalEntries.forEach((je) => {
          if (je.referenceId === target.id && je.referenceType === target.docType && je.status === 'posted') {
            voidedJeIds.push(je.id);
          }
        });

        const jeNum = allocateLocalDocNumber('journal', 'JE');
        replacementJe = buildJournalForDocument(
          updatedDoc,
          dataRef.current.accounts,
          updatedProducts,
          jeNum,
          actorUid
        );
      }

      setData((prev) => ({
        ...prev,
        documents: prev.documents.map((d) => (d.id === docId ? updatedDoc : d)),
        products: shouldReconcilePosting ? updatedProducts : prev.products,
        stockAdjustments:
          newAdjustments.length > 0 ? [...newAdjustments, ...prev.stockAdjustments] : prev.stockAdjustments,
        journalEntries: shouldReconcilePosting
          ? [
              ...(replacementJe ? [replacementJe] : []),
              ...prev.journalEntries.map((je) =>
                voidedJeIds.includes(je.id) ? { ...je, status: 'void' as const } : je
              ),
            ]
          : prev.journalEntries,
      }));

      const docUpdatePayload: Record<string, unknown> = {
        status: updatedDoc.status,
        contactId: updatedDoc.contactId,
        contactName: updatedDoc.contactName,
        contactPhone: updatedDoc.contactPhone || '',
        issueDate: updatedDoc.issueDate,
        dueDate: updatedDoc.dueDate,
        subtotal: updatedDoc.subtotal,
        taxTotal: 0,
        discountTotal: updatedDoc.discountTotal,
        totalAmount: updatedDoc.totalAmount,
        amountPaid: updatedDoc.amountPaid,
        totalProfit: updatedDoc.totalProfit,
        notes: updatedDoc.notes || '',
        lineItems: updatedDoc.lineItems,
        version: updatedDoc.version,
        deviceId: updatedDoc.deviceId,
        updatedAt: updatedDoc.updatedAt,
      };
      if (updatedDoc.paymentTerms !== undefined) {
        docUpdatePayload.paymentTerms = updatedDoc.paymentTerms;
      }

      enqueueMutation('documents', updatedDoc.id, 'update', docUpdatePayload, target.version);

      if (shouldReconcilePosting) {
        voidedJeIds.forEach((jeId) => {
          enqueueMutation('journalEntries', jeId, 'update', { status: 'void' });
        });
        if (replacementJe) {
          enqueueMutation('journalEntries', replacementJe.id, 'create', replacementJe as unknown as Record<string, unknown>);
        }
        newAdjustments.forEach((adj) => {
          const p = updatedProducts.find((item) => item.id === adj.productId);
          if (p) {
            enqueueMutation(
              'products',
              p.id,
              'update',
              { stockQty: p.stockQty, version: p.version, deviceId: p.deviceId, updatedAt: now, updatedBy: actorUid },
              p.version - 1
            );
            if (mode === 'cloud' && isOnline && user && dataRef.current.businessProfile?.isOnlineWholesaler) {
              syncWholesalerCatalogItem(user.uid, p, true).catch(() => {});
            }
          }
          enqueueMutation('stockAdjustments', adj.id, 'create', adj as unknown as Record<string, unknown>);
        });
      }

      appendAuditLog(
        'UPDATE_DOCUMENT',
        updatedDoc.docType,
        updatedDoc.id,
        `Updated ${updatedDoc.docNumber} for ${updatedDoc.contactName} (${updatedDoc.totalAmount.toFixed(2)})`
      );
      pushToast('success', `Updated ${updatedDoc.docNumber}.`);
      return updatedDoc;
    },
    [isOnline, mode, user, actorUid, allocateLocalDocNumber, enqueueMutation, appendAuditLog, pushToast]
  );

  const convertQuotationToInvoice = useCallback(
    (quoteId: string): TradeDocument | null => {
      const qt = dataRef.current.documents.find((d) => d.id === quoteId && d.docType === 'quotation');
      if (!qt) return null;
      const invoice = createTradeDocument({
        docType: 'invoice',
        status: 'sent',
        contactId: qt.contactId,
        contactName: qt.contactName,
        contactPhone: qt.contactPhone,
        issueDate: todayIso(),
        dueDate: qt.dueDate >= todayIso() ? qt.dueDate : todayIso(),
        taxInclusive: false,
        subtotal: qt.subtotal,
        taxTotal: 0,
        discountTotal: qt.discountTotal,
        totalAmount: qt.totalAmount,
        totalProfit: qt.totalProfit,
        amountPaid: 0,
        notes: `Converted from ${qt.docNumber}. ${qt.notes || ''}`.trim(),
        lineItems: qt.lineItems,
        linkedDocId: qt.id,
      });
      if (invoice) {
        setData((prev) => ({
          ...prev,
          documents: prev.documents.map((d) =>
            d.id === qt.id ? { ...d, status: 'converted', linkedDocId: invoice.id, version: d.version + 1 } : d
          ),
        }));
      }
      return invoice;
    },
    [createTradeDocument]
  );

  const convertPurchaseOrderToBill = useCallback(
    (poId: string): TradeDocument | null => {
      const po = dataRef.current.documents.find((d) => d.id === poId && d.docType === 'purchase_order');
      if (!po || po.status === 'converted' || po.status === 'void') return null;

      const today = todayIso();
      const bill = createTradeDocument({
        docType: 'bill',
        status: 'sent',
        contactId: po.contactId,
        contactName: po.contactName,
        contactPhone: po.contactPhone,
        issueDate: today,
        dueDate: today,
        taxInclusive: false,
        subtotal: po.subtotal,
        taxTotal: 0,
        discountTotal: po.discountTotal,
        totalAmount: po.totalAmount,
        totalProfit: po.totalProfit,
        amountPaid: 0,
        paymentTerms: 'unpaid',
        notes: `Converted from ${po.docNumber}. ${po.notes || ''}`.trim(),
        lineItems: po.lineItems.map((li) => ({ ...li })),
        linkedDocId: po.id,
      });

      if (bill) {
        const now = new Date().toISOString();
        const nextVersion = po.version + 1;
        setData((prev) => ({
          ...prev,
          documents: prev.documents.map((d) =>
            d.id === po.id
              ? { ...d, status: 'converted', linkedDocId: bill.id, version: nextVersion, updatedAt: now }
              : d
          ),
        }));
        enqueueMutation(
          'documents',
          po.id,
          'update',
          { status: 'converted', linkedDocId: bill.id, version: nextVersion, updatedAt: now },
          po.version
        );
        appendAuditLog(
          'CONVERT_PO_TO_BILL',
          'purchase_order',
          po.id,
          `Converted ${po.docNumber} to unpaid Purchase Bill ${bill.docNumber}`
        );
        pushToast('success', `Converted ${po.docNumber} to unpaid Purchase Bill ${bill.docNumber}.`);
      }

      return bill;
    },
    [createTradeDocument, enqueueMutation, appendAuditLog, pushToast]
  );

  const voidTradeDocument = useCallback(
    (docId: string) => {
      const target = dataRef.current.documents.find((d) => d.id === docId);
      if (!target || target.status === 'void') return;
      const now = new Date().toISOString();
      setData((prev) => ({
        ...prev,
        documents: prev.documents.map((d) =>
          d.id === docId ? { ...d, status: 'void', version: d.version + 1, updatedAt: now } : d
        ),
        journalEntries: prev.journalEntries.map((je) =>
          je.referenceId === docId ? { ...je, status: 'void' } : je
        ),
      }));
      enqueueMutation('documents', docId, 'update', { status: 'void', version: target.version + 1, updatedAt: now }, target.version);
      appendAuditLog('VOID_DOCUMENT', target.docType, docId, `Voided ${target.docNumber}`);
      pushToast('info', `${target.docNumber} marked void and linked journal reversed.`);
    },
    [enqueueMutation, appendAuditLog, pushToast]
  );

  const recordPayment = useCallback(
    (input: {
      docId: string;
      amount: number;
      method: PaymentMethod;
      paymentDate: string;
      accountId: string;
      reference?: string;
      notes?: string;
    }) => {
      const target = dataRef.current.documents.find((d) => d.id === input.docId);
      if (!target) return;
      const remaining = round2(target.totalAmount - target.amountPaid);
      const amt = round2(Math.min(Math.max(0, input.amount), remaining > 0 ? remaining : input.amount));
      if (amt <= 0) return;

      const now = new Date().toISOString();
      const payment: Payment = {
        id: uid('pay'),
        paymentType: target.docType === 'bill' ? 'paid' : 'received',
        docId: target.id,
        docNumber: target.docNumber,
        contactId: target.contactId,
        contactName: target.contactName,
        amount: amt,
        method: input.method,
        reference: input.reference || '',
        paymentDate: input.paymentDate,
        accountId: input.accountId,
        notes: input.notes || '',
        createdAt: now,
        createdBy: actorUid,
      };
      const newPaid = round2(target.amountPaid + amt);
      const newStatus = newPaid >= target.totalAmount - 0.01 ? 'paid' : 'partial';
      const jeNum = allocateLocalDocNumber('journal', 'JE');
      const je = buildJournalForPayment(payment, dataRef.current.accounts, jeNum, actorUid);

      setData((prev) => ({
        ...prev,
        payments: [payment, ...prev.payments],
        documents: prev.documents.map((d) =>
          d.id === target.id ? { ...d, amountPaid: newPaid, status: newStatus, version: d.version + 1, updatedAt: now } : d
        ),
        journalEntries: je ? [je, ...prev.journalEntries] : prev.journalEntries,
      }));
      enqueueMutation('payments', payment.id, 'create', payment as unknown as Record<string, unknown>);
      enqueueMutation('documents', target.id, 'update', { amountPaid: newPaid, status: newStatus, version: target.version + 1, updatedAt: now }, target.version);
      if (je) enqueueMutation('journalEntries', je.id, 'create', je as unknown as Record<string, unknown>);
      appendAuditLog('RECORD_PAYMENT', 'payment', payment.id, `Recorded ${amt.toFixed(2)} ${payment.paymentType} for ${target.docNumber}`);
      pushToast('success', `Payment of ${amt.toFixed(2)} applied to ${target.docNumber}.`);
    },
    [actorUid, allocateLocalDocNumber, enqueueMutation, appendAuditLog, pushToast]
  );

  const saveAccount = useCallback(
    (acc: Omit<Account, 'updatedAt' | 'updatedBy'>) => {
      const exists = dataRef.current.accounts.some((a) => a.id === acc.id);
      const record: Account = { ...acc, updatedAt: new Date().toISOString(), updatedBy: actorUid };
      setData((prev) => ({
        ...prev,
        accounts: exists
          ? prev.accounts.map((a) => (a.id === acc.id ? record : a))
          : [...prev.accounts, record].sort((a, b) => a.code.localeCompare(b.code)),
      }));
      enqueueMutation('accounts', record.id, exists ? 'update' : 'create', record as unknown as Record<string, unknown>);
      pushToast('success', `Saved account ${record.code} · ${record.name}.`);
    },
    [actorUid, enqueueMutation, pushToast]
  );

  const postManualJournal = useCallback(
    (entry: {
      entryDate: string;
      description: string;
      lines: Array<{ accountId: string; debit: number; credit: number; memo?: string }>;
    }): boolean => {
      const cleaned = entry.lines
        .map((l) => {
          const acc = dataRef.current.accounts.find((a) => a.id === l.accountId);
          if (!acc) return null;
          return {
            accountId: acc.id,
            accountCode: acc.code,
            accountName: acc.name,
            debit: round2(Number(l.debit) || 0),
            credit: round2(Number(l.credit) || 0),
            memo: l.memo,
          };
        })
        .filter((l): l is NonNullable<typeof l> => Boolean(l && (l.debit > 0 || l.credit > 0)));

      if (cleaned.length < 2) {
        pushToast('error', 'A journal entry requires at least 2 non-zero lines.');
        return false;
      }
      const totalDebit = round2(cleaned.reduce((s, l) => s + l.debit, 0));
      const totalCredit = round2(cleaned.reduce((s, l) => s + l.credit, 0));
      if (Math.abs(totalDebit - totalCredit) > 0.01) {
        pushToast('error', `Unbalanced entry: Debits (${totalDebit.toFixed(2)}) must equal Credits (${totalCredit.toFixed(2)}).`);
        return false;
      }

      const jeNum = allocateLocalDocNumber('journal', 'JE');
      const je: JournalEntry = {
        id: uid('je'),
        entryNumber: jeNum,
        entryDate: entry.entryDate,
        description: entry.description,
        referenceType: 'manual',
        status: 'posted',
        totalDebit,
        totalCredit,
        lines: cleaned,
        createdAt: new Date().toISOString(),
        createdBy: actorUid,
      };
      setData((prev) => ({ ...prev, journalEntries: [je, ...prev.journalEntries] }));
      enqueueMutation('journalEntries', je.id, 'create', je as unknown as Record<string, unknown>);
      appendAuditLog('POST_JOURNAL', 'journalEntry', je.id, `Posted manual journal ${je.entryNumber} (${totalDebit.toFixed(2)})`);
      pushToast('success', `Posted balanced journal entry ${je.entryNumber}.`);
      return true;
    },
    [actorUid, allocateLocalDocNumber, enqueueMutation, appendAuditLog, pushToast]
  );

  const voidJournalEntry = useCallback(
    (entryId: string) => {
      setData((prev) => ({
        ...prev,
        journalEntries: prev.journalEntries.map((je) => (je.id === entryId ? { ...je, status: 'void' } : je)),
      }));
      enqueueMutation('journalEntries', entryId, 'update', { status: 'void' });
      pushToast('info', 'Journal entry voided.');
    },
    [enqueueMutation, pushToast]
  );

  const updateMemberRole = useCallback(
    async (_targetUid: string, _nextRole: UserRole, _active: boolean) => {
      pushToast('info', 'Each account owns its own isolated business workspace.');
    },
    [pushToast]
  );

  const value: LedgerContextValue = {
    mode,
    authReady,
    profileChecked,
    accountSuspended,
    user,
    actorUid,
    role,
    permissions,
    data,
    isOnline,
    simulatedOffline,
    isSyncing,
    outbox,
    conflicts,
    lastSyncedAt,
    toasts,
    pushToast,
    dismissToast,
    notifications,
    unreadNotificationsCount,
    markNotificationRead,
    markAllNotificationsRead,
    clearNotifications,
    onlineOrderTabRequest,
    requestOnlineOrderTab,
    pendingOrderInvoice,
    requestInvoiceFromOrder,
    clearPendingOrderInvoice,
    setSimulatedOffline,
    enterSandboxMode,
    signInGoogle,
    signOutWorkspace,
    setSandboxRole: setSandboxRoleState,
    loadSampleData,
    clearWorkspaceData,
    triggerSync,
    resolveConflict,
    simulateTestConflict,
    updateSettings,
    saveBusinessProfile,
    isPlatformAdmin,
    myWholesalerStatus,
    approvalRequests,
    adminUsers,
    refreshWholesalers,
    refreshApprovalRequests,
    refreshAdminUsers,
    reviewWholesalerRegistration,
    setUserAccountActive,
    loadUserProductsForAdmin,
    loadSellerCatalog,
    submitOnlineOrder,
    updateOnlineOrderStatus,
    saveTaxRate,
    saveCategory,
    saveProduct,
    adjustStock,
    saveContact,
    deleteContact,
    ensureCustomerFromOrder,
    createTradeDocument,
    updateTradeDocument,
    convertQuotationToInvoice,
    convertPurchaseOrderToBill,
    voidTradeDocument,
    recordPayment,
    saveAccount,
    postManualJournal,
    voidJournalEntry,
    updateMemberRole,
  };

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
}

export function useLedger() {
  const ctx = useContext(LedgerContext);
  if (!ctx) throw new Error('useLedger must be used within LedgerProvider');
  return ctx;
}

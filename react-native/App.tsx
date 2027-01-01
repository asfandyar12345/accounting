import NetInfo from '@react-native-community/netinfo';
import {
  BarChart3,
  BookOpen,
  FileText,
  LayoutDashboard,
  Package,
  RefreshCw,
} from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  buildJournalForDocument,
  calculateDocumentTotals,
  computeBalanceSummary,
  computeDocProfit,
  formatMoney,
  todayIso,
  uid,
} from './src/engine/accountingEngine';
import {
  deleteConflict,
  enqueueOutbox,
  getOrCreateDeviceId,
  listConflicts,
  listDocuments,
  listOutbox,
  listProducts,
  nextProvisionalNumber,
  upsertAccount,
  upsertDocument,
  upsertJournalEntry,
  upsertProduct,
} from './src/db/sqliteStore';
import {
  configureGoogleSignIn,
  replayOutboxToFirestore,
  signInWithGoogle,
} from './src/services/firebaseSync';
import {
  exportInventoryExcelNative,
  printInvoiceNative,
  shareInvoiceOnWhatsApp,
} from './src/services/shareAndExport';
import type {
  Account,
  JournalEntry,
  OrgSettings,
  Product,
  SyncConflict,
  TradeDocument,
  UserRole,
} from './src/types/accounting';

type TabKey = 'dashboard' | 'inventory' | 'invoices' | 'reports' | 'sync';

const DEFAULT_SETTINGS: OrgSettings = {
  businessName: 'Northstar Trade Supply',
  currency: 'USD',
  defaultTaxInclusive: false,
  invoicePrefix: 'INV',
  quotePrefix: 'QT',
  billPrefix: 'BILL',
};

const SEED_ACCOUNTS: Account[] = [
  { id: '1010', code: '1010', name: 'Cash on Hand', type: 'asset', subType: 'Cash', openingBalance: 4500 },
  { id: '1020', code: '1020', name: 'Operating Bank', type: 'asset', subType: 'Bank', openingBalance: 28000 },
  { id: '1100', code: '1100', name: 'Accounts Receivable', type: 'asset', subType: 'Current Asset', openingBalance: 0 },
  { id: '1200', code: '1200', name: 'Inventory Asset', type: 'asset', subType: 'Current Asset', openingBalance: 9500 },
  { id: '2000', code: '2000', name: 'Accounts Payable', type: 'liability', subType: 'Current Liability', openingBalance: 0 },
  { id: '3000', code: '3000', name: "Owner's Equity", type: 'equity', subType: 'Equity', openingBalance: 42000 },
  { id: '4000', code: '4000', name: 'Sales Revenue', type: 'revenue', subType: 'Operating Revenue', openingBalance: 0 },
  { id: '5000', code: '5000', name: 'Cost of Goods Sold', type: 'expense', subType: 'COGS', openingBalance: 0 },
];

export default function App() {
  const { width } = useWindowDimensions();
  const isDesktop = Platform.OS === 'windows' || width >= 768;

  const [tab, setTab] = useState<TabKey>('dashboard');
  const [role, setRole] = useState<UserRole>('Admin');
  const [signedInUid, setSignedInUid] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [statusMsg, setStatusMsg] = useState('Offline SQLite ready');
  const [products, setProducts] = useState<Product[]>([]);
  const [documents, setDocuments] = useState<TradeDocument[]>([]);
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [outboxCount, setOutboxCount] = useState(0);

  const reloadLocal = () => {
    setProducts(listProducts());
    setDocuments(listDocuments());
    setConflicts(listConflicts());
    setOutboxCount(listOutbox().length);
  };

  useEffect(() => {
    configureGoogleSignIn();
    SEED_ACCOUNTS.forEach(upsertAccount);
    if (listProducts().length === 0) {
      const deviceId = getOrCreateDeviceId();
      const now = new Date().toISOString();
      upsertProduct({
        id: 'prod-1', sku: 'HW-1001', name: 'Stainless Ball Valve 2"', categoryId: 'cat-hw',
        unit: 'pcs', costPrice: 48, salePrice: 89, taxRate: 10, stockQty: 42, reorderLevel: 15,
        trackInventory: true, version: 1, deviceId, updatedAt: now,
      });
      upsertProduct({
        id: 'prod-2', sku: 'EL-2010', name: 'DIN Rail Power Supply 24V', categoryId: 'cat-el',
        unit: 'pcs', costPrice: 65, salePrice: 128, taxRate: 10, stockQty: 6, reorderLevel: 12,
        trackInventory: true, version: 1, deviceId, updatedAt: now,
      });
    }
    reloadLocal();
    const unsub = NetInfo.addEventListener((state) => {
      setIsOnline(Boolean(state.isConnected && state.isInternetReachable !== false));
    });
    return () => unsub();
  }, []);

  const summary = useMemo(() => computeBalanceSummary(SEED_ACCOUNTS, journals), [journals]);
  const lowStock = useMemo(() => products.filter((p) => p.trackInventory && p.stockQty <= p.reorderLevel), [products]);

  const handleQuickInvoice = () => {
    const p = products[0];
    if (!p) return;
    const deviceId = getOrCreateDeviceId();
    const totals = calculateDocumentTotals(
      [{ productId: p.id, sku: p.sku, description: p.name, quantity: 2, unitPrice: p.salePrice, costPrice: p.costPrice, discount: 0 }],
      false
    );
    const docNumber = isOnline ? `INV-${new Date().getFullYear()}-${String(documents.length + 1).padStart(4, '0')}` : nextProvisionalNumber('INV');
    const doc: TradeDocument = {
      id: uid('doc'),
      docType: 'invoice',
      docNumber,
      isProvisional: !isOnline,
      status: 'sent',
      contactId: 'cnt-1',
      contactName: 'Cascade Manufacturing LLC',
      contactPhone: '12065550112',
      issueDate: todayIso(),
      dueDate: todayIso(),
      taxInclusive: false,
      ...totals,
      amountPaid: 0,
      version: 1,
      deviceId,
      updatedAt: new Date().toISOString(),
    };
    upsertDocument(doc);
    const je = buildJournalForDocument(doc, SEED_ACCOUNTS, products, `JE-${documents.length + 1}`);
    if (je) {
      upsertJournalEntry(je);
      setJournals((prev) => [je, ...prev]);
    }
    enqueueOutbox({
      id: uid('mut'),
      collectionName: 'documents',
      docId: doc.id,
      operation: 'create',
      payloadJson: JSON.stringify(doc),
      status: 'pending',
      attempts: 0,
      createdAt: new Date().toISOString(),
    });
    reloadLocal();
    setStatusMsg(`Saved ${docNumber} to SQLite${isOnline ? ' and queued for sync.' : ' (provisional offline ID).'}`);
  };

  const handleGoogleLogin = async () => {
    try {
      const cred = await signInWithGoogle();
      setSignedInUid(cred.user.uid);
      setStatusMsg(`Signed in as ${cred.user.email}`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Sign-In failed');
    }
  };

  const handleSyncNow = async () => {
    if (!signedInUid) {
      setStatusMsg('Sign in with Google first to sync with Firestore.');
      return;
    }
    try {
      const count = await replayOutboxToFirestore(signedInUid);
      reloadLocal();
      setStatusMsg(`Synced ${count} outbox mutation(s) to Firestore.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Sync failed');
    }
  };

  const navItems: Array<{ id: TabKey; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'inventory', label: 'Inventory', icon: Package },
    { id: 'invoices', label: 'Invoices', icon: FileText },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'sync', label: 'Sync', icon: RefreshCw },
  ];

  const renderContent = () => {
    if (tab === 'dashboard') {
      return (
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.title}>Financial Overview</Text>
          <Text style={styles.subtitle}>
            {DEFAULT_SETTINGS.businessName} · {isOnline ? 'Online' : 'Offline SQLite'} · {role}
          </Text>
          <View style={[styles.kpiGrid, isDesktop && styles.kpiRow]}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Net Sales</Text>
              <Text style={styles.kpiValue}>{formatMoney(summary.revenue)}</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Cash Position</Text>
              <Text style={styles.kpiValue}>{formatMoney(summary.cash)}</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Total Assets</Text>
              <Text style={styles.kpiValue}>{formatMoney(summary.assets)}</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Low Stock</Text>
              <Text style={[styles.kpiValue, { color: '#b45309' }]}>{lowStock.length} items</Text>
            </View>
          </View>
          <Pressable style={styles.primaryBtn} onPress={handleQuickInvoice}>
            <Text style={styles.primaryBtnText}>Create Invoice (Auto-Posts Dr/Cr)</Text>
          </Pressable>
          <Text style={styles.statusNote}>{statusMsg}</Text>
        </ScrollView>
      );
    }

    if (tab === 'inventory') {
      return (
        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.headerRow}>
            <Text style={styles.title}>Inventory ({products.length})</Text>
            <Pressable
              style={styles.secondaryBtn}
              onPress={async () => {
                const file = await exportInventoryExcelNative(products);
                setStatusMsg(`Excel saved: ${file}`);
              }}
            >
              <Text style={styles.secondaryBtnText}>Export Excel</Text>
            </Pressable>
          </View>
          {products.map((p) => {
            const isLow = p.trackInventory && p.stockQty <= p.reorderLevel;
            return (
              <View key={p.id} style={styles.listRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{p.name}</Text>
                  <Text style={styles.rowMeta}>
                    Purchase {formatMoney(p.costPrice)} · Sale {formatMoney(p.salePrice)}
                  </Text>
                </View>
                <Text style={[styles.qtyText, isLow && { color: '#b45309' }]}>
                  {p.stockQty} {isLow ? '(Low)' : ''}
                </Text>
              </View>
            );
          })}
        </ScrollView>
      );
    }

    if (tab === 'invoices') {
      return (
        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.headerRow}>
            <Text style={styles.title}>Invoices ({documents.length})</Text>
            <Pressable style={styles.primaryBtnCompact} onPress={handleQuickInvoice}>
              <Text style={styles.primaryBtnText}>+ New</Text>
            </Pressable>
          </View>
          {documents.length === 0 ? (
            <Text style={styles.emptyText}>No invoices yet. Tap + New to post an invoice offline or online.</Text>
          ) : (
            documents.map((d) => {
              const profit = d.totalProfit ?? computeDocProfit(d, products);
              return (
                <View key={d.id} style={styles.docCard}>
                  <View style={styles.headerRow}>
                    <Text style={styles.rowTitle}>{d.docNumber} {d.isProvisional ? '· Offline' : ''}</Text>
                    <Text style={styles.monoAmount}>{formatMoney(d.totalAmount)}</Text>
                  </View>
                  <View style={styles.headerRow}>
                    <Text style={styles.rowMeta}>{d.contactName} · {d.issueDate}</Text>
                    <Text style={[styles.rowMeta, { color: profit >= 0 ? '#15803d' : '#b91c1c', fontWeight: '600' }]}>
                      Profit: {formatMoney(profit)}
                    </Text>
                  </View>
                  <View style={styles.actionRow}>
                    <Pressable onPress={() => printInvoiceNative(d, DEFAULT_SETTINGS)} style={styles.secondaryBtn}>
                      <Text style={styles.secondaryBtnText}>Print A4</Text>
                    </Pressable>
                    <Pressable onPress={() => shareInvoiceOnWhatsApp(d, DEFAULT_SETTINGS)} style={styles.whatsappBtn}>
                      <Text style={styles.primaryBtnText}>WhatsApp PDF</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      );
    }

    if (tab === 'reports') {
      return (
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.title}>Financial Statements</Text>
          <View style={styles.listRow}><Text style={styles.rowTitle}>Total Assets</Text><Text style={styles.monoAmount}>{formatMoney(summary.assets)}</Text></View>
          <View style={styles.listRow}><Text style={styles.rowTitle}>Total Liabilities</Text><Text style={styles.monoAmount}>{formatMoney(summary.liabilities)}</Text></View>
          <View style={styles.listRow}><Text style={styles.rowTitle}>Total Equity (incl. Net Income)</Text><Text style={styles.monoAmount}>{formatMoney(summary.equity)}</Text></View>
          <View style={styles.listRow}><Text style={styles.rowTitle}>Net Income (P&L)</Text><Text style={styles.monoAmount}>{formatMoney(summary.netIncome)}</Text></View>
          <View style={styles.listRow}>
            <Text style={styles.rowTitle}>Accounting Equation Check</Text>
            <Text style={[styles.monoAmount, { color: summary.isBalanced ? '#15803d' : '#b91c1c' }]}>
              {summary.isBalanced ? 'Balanced (A = L + E)' : 'Check Entries'}
            </Text>
          </View>
        </ScrollView>
      );
    }

    return (
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.title}>Sync Center & RBAC</Text>
        <Text style={styles.subtitle}>
          Platform: {Platform.OS} · Pending Outbox: {outboxCount} · Conflicts: {conflicts.length}
        </Text>
        <View style={styles.actionRow}>
          <Pressable style={styles.primaryBtnCompact} onPress={handleGoogleLogin}>
            <Text style={styles.primaryBtnText}>{signedInUid ? 'Google Connected' : 'Sign in with Google'}</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={handleSyncNow}>
            <Text style={styles.secondaryBtnText}>Sync Now</Text>
          </Pressable>
        </View>
        <View style={styles.actionRow}>
          {(['Admin', 'Accountant', 'Salesperson', 'Viewer'] as UserRole[]).map((r) => (
            <Pressable key={r} onPress={() => setRole(r)} style={[styles.secondaryBtn, role === r && styles.roleActive]}>
              <Text style={[styles.secondaryBtnText, role === r && { color: '#0f766e' }]}>{r}</Text>
            </Pressable>
          ))}
        </View>
        {conflicts.map((c) => (
          <View key={c.id} style={styles.docCard}>
            <Text style={styles.rowTitle}>Conflict: {c.label}</Text>
            <Pressable onPress={() => { deleteConflict(c.id); reloadLocal(); }} style={styles.secondaryBtn}>
              <Text style={styles.secondaryBtnText}>Accept Remote</Text>
            </Pressable>
          </View>
        ))}
        <Text style={styles.statusNote}>{statusMsg}</Text>
      </ScrollView>
    );
  };

  return (
    <SafeAreaView style={styles.root}>
      <View style={[styles.shell, isDesktop && styles.shellDesktop]}>
        {isDesktop && (
          <View style={styles.rail}>
            <View style={styles.brandRow}>
              <BookOpen size={20} color="#0f766e" />
              <Text style={styles.brandText}>LedgerCore</Text>
            </View>
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <Pressable key={item.id} onPress={() => setTab(item.id)} style={[styles.railItem, active && styles.railActive]}>
                  <Icon size={18} color={active ? '#0f766e' : '#475569'} />
                  <Text style={[styles.railText, active && { color: '#0f766e', fontWeight: '600' }]}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}

        <View style={{ flex: 1 }}>{renderContent()}</View>

        {!isDesktop && (
          <View style={styles.bottomBar}>
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <Pressable key={item.id} onPress={() => setTab(item.id)} style={styles.tabBtn}>
                  <Icon size={20} color={active ? '#0f766e' : '#64748b'} />
                  <Text style={[styles.tabLabel, active && { color: '#0f766e', fontWeight: '600' }]}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f8fafc' },
  shell: { flex: 1, flexDirection: 'column' },
  shellDesktop: { flexDirection: 'row' },
  rail: { width: 220, backgroundColor: '#ffffff', borderRightWidth: 1, borderColor: '#e2e8f0', padding: 16, gap: 6 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 18, marginBottom: 8, borderBottomWidth: 1, borderColor: '#e2e8f0' },
  brandText: { fontSize: 17, fontWeight: '700', color: '#0f172a' },
  railItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8 },
  railActive: { backgroundColor: '#f0fdfa' },
  railText: { fontSize: 14, color: '#475569' },
  body: { padding: 20, gap: 14 },
  title: { fontSize: 22, fontWeight: '700', color: '#0f172a' },
  subtitle: { fontSize: 13, color: '#64748b' },
  kpiGrid: { gap: 10 },
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap' },
  kpiCard: { flex: 1, minWidth: 150, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, padding: 16 },
  kpiLabel: { fontSize: 12, color: '#64748b' },
  kpiValue: { fontSize: 18, fontWeight: '700', color: '#0f172a', marginTop: 6 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  listRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, padding: 14 },
  docCard: { backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, padding: 14, gap: 8 },
  rowTitle: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  rowMeta: { fontSize: 12, color: '#64748b', marginTop: 2 },
  qtyText: { fontSize: 13, fontWeight: '600', color: '#0f172a' },
  monoAmount: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  primaryBtn: { backgroundColor: '#0f766e', paddingVertical: 12, paddingHorizontal: 18, borderRadius: 8, alignItems: 'center' },
  primaryBtnCompact: { backgroundColor: '#0f766e', paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8 },
  whatsappBtn: { backgroundColor: '#047857', paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8 },
  primaryBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '600' },
  secondaryBtn: { backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#cbd5e1', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  roleActive: { borderColor: '#0f766e', backgroundColor: '#f0fdfa' },
  secondaryBtnText: { color: '#334155', fontSize: 12, fontWeight: '600' },
  statusNote: { fontSize: 12, color: '#475569', marginTop: 4 },
  emptyText: { fontSize: 13, color: '#64748b', paddingVertical: 20, textAlign: 'center' },
  bottomBar: { flexDirection: 'row', backgroundColor: '#ffffff', borderTopWidth: 1, borderColor: '#e2e8f0', paddingVertical: 8 },
  tabBtn: { flex: 1, alignItems: 'center', gap: 3 },
  tabLabel: { fontSize: 11, color: '#64748b' },
});

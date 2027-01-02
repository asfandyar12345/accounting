import {
  BarChart3,
  BookOpen,
  BookOpenCheck,
  ClipboardList,
  CloudOff,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { AuthGate } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NotificationBell } from './components/NotificationBell';
import { OnboardingForm } from './components/OnboardingForm';
import { SuspendedScreen } from './components/SuspendedScreen';
import { LedgerProvider, useLedger } from './context/LedgerContext';
import type { AppSection } from './types/accounting';

const AccountingView = lazy(() =>
  import('./components/AccountingView').then((m) => ({ default: m.AccountingView }))
);
const ApprovalsView = lazy(() =>
  import('./components/ApprovalsView').then((m) => ({ default: m.ApprovalsView }))
);
const ContactsView = lazy(() =>
  import('./components/ContactsView').then((m) => ({ default: m.ContactsView }))
);
const DocumentsView = lazy(() =>
  import('./components/DocumentsView').then((m) => ({ default: m.DocumentsView }))
);
const InventoryView = lazy(() =>
  import('./components/InventoryView').then((m) => ({ default: m.InventoryView }))
);
const OnlineOrderView = lazy(() =>
  import('./components/OnlineOrderView').then((m) => ({ default: m.OnlineOrderView }))
);
const ReportsView = lazy(() =>
  import('./components/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const SyncView = lazy(() =>
  import('./components/SyncView').then((m) => ({ default: m.SyncView }))
);

const NAV_ITEMS: Array<{ id: AppSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'online_orders', label: 'Online Order', icon: ClipboardList },
  { id: 'sales', label: 'Sales & Invoices', icon: FileText },
  { id: 'purchases', label: 'Purchases & Bills', icon: ShoppingCart },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'vendors', label: 'Vendors', icon: Truck },
  { id: 'accounting', label: 'Accounting', icon: BookOpen },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'sync', label: 'Sync Center', icon: RefreshCw },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function WorkspaceShell() {
  const {
    mode,
    authReady,
    profileChecked,
    accountSuspended,
    user,
    actorUid,
    data,
    isOnline,
    outbox,
    conflicts,
    toasts,
    dismissToast,
    signOutWorkspace,
    isPlatformAdmin,
    adminUsers,
  } = useLedger();

  const [section, setSection] = useState<AppSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const visibleNavItems = useMemo(
    () =>
      isPlatformAdmin
        ? [
            ...NAV_ITEMS.slice(0, NAV_ITEMS.length - 1),
            { id: 'approvals' as AppSection, label: 'Approval', icon: ShieldCheck },
            NAV_ITEMS[NAV_ITEMS.length - 1],
          ]
        : NAV_ITEMS,
    [isPlatformAdmin]
  );

  useEffect(() => {
    if (section === 'approvals' && !isPlatformAdmin) {
      setSection('dashboard');
    }
  }, [section, isPlatformAdmin]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Loading workspace…
      </div>
    );
  }

  if (mode === 'unselected') {
    return <AuthGate />;
  }

  if (mode === 'cloud' && accountSuspended && !isPlatformAdmin) {
    return <SuspendedScreen />;
  }

  if (mode === 'cloud' && !profileChecked) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Loading workspace…
      </div>
    );
  }

  if (!data.businessProfile) {
    return <OnboardingForm />;
  }

  const activeNav = visibleNavItems.find((n) => n.id === section) || visibleNavItems[0];
  const pendingCount = outbox.filter((m) => m.status === 'pending').length;
  const pendingApprovalsCount = isPlatformAdmin
    ? adminUsers.filter(
        (u) => u.isOnlineWholesaler && u.approvalStatus === 'pending'
      ).length
    : 0;
  const pendingIncomingOrdersCount = (data.onlineOrders || []).filter(
    (o) => o.wholesalerUid === actorUid && o.status === 'pending'
  ).length;

  const navigate = (next: AppSection) => {
    setSection(next);
    setMobileNavOpen(false);
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 bg-white border-r border-slate-200 shrink-0 no-print">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <BookOpenCheck className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-slate-900 whitespace-nowrap">
            LedgerCore
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {item.id === 'online_orders' && pendingIncomingOrdersCount > 0 && (
                  <span className="font-mono tabular-nums text-[11px] font-semibold text-teal-700">
                    {pendingIncomingOrdersCount}
                  </span>
                )}
                {item.id === 'approvals' && pendingApprovalsCount > 0 && (
                  <span className="font-mono tabular-nums text-[11px] font-semibold text-amber-700">
                    {pendingApprovalsCount}
                  </span>
                )}
                {item.id === 'sync' && (conflicts.length > 0 || pendingCount > 0) && (
                  <span
                    className={`font-mono tabular-nums text-[11px] font-semibold ${
                      conflicts.length > 0 ? 'text-red-700' : 'text-amber-700'
                    }`}
                  >
                    {conflicts.length > 0 ? conflicts.length : pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3 text-xs">
          <div className="text-slate-600">
            <span className="font-medium text-slate-900 truncate block">
              {data.businessProfile?.businessName || (mode === 'cloud' ? user?.displayName || user?.email : 'Offline Sandbox')}
            </span>
          </div>
          <button
            onClick={signOutWorkspace}
            className="w-full py-1.5 px-3 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            {mode === 'cloud' ? 'Sign Out' : 'Switch Mode'}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative w-64 max-w-[85vw] bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
              <span className="font-display font-bold text-base text-slate-900">LedgerCore</span>
              <button onClick={() => setMobileNavOpen(false)} className="text-slate-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      section === item.id ? 'bg-teal-50 text-teal-800' : 'text-slate-600'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {item.id === 'online_orders' && pendingIncomingOrdersCount > 0 && (
                      <span className="font-mono tabular-nums text-[11px] font-semibold text-teal-700">
                        {pendingIncomingOrdersCount}
                      </span>
                    )}
                    {item.id === 'approvals' && pendingApprovalsCount > 0 && (
                      <span className="font-mono tabular-nums text-[11px] font-semibold text-amber-700">
                        {pendingApprovalsCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                onClick={signOutWorkspace}
                className="w-full py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg"
              >
                {mode === 'cloud' ? 'Sign Out' : 'Switch Mode'}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 max-w-full">
        <header className="h-14 sm:h-16 bg-white border-b border-slate-200 px-3 sm:px-8 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 -ml-1 text-slate-600 hover:text-slate-900 shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm text-slate-400 hidden sm:inline">Workspace /</span>
            <span className="text-sm font-semibold text-slate-900 truncate">{activeNav.label}</span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <NotificationBell onNavigate={navigate} />
            <button
              onClick={() => navigate('sync')}
              className={`text-[11px] sm:text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                conflicts.length > 0
                  ? 'text-red-700'
                  : !isOnline
                  ? 'text-amber-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {!isOnline && <CloudOff className="w-3.5 h-3.5" />}
              {conflicts.length > 0
                ? `${conflicts.length} Conflict`
                : !isOnline
                ? 'Offline'
                : pendingCount > 0
                ? `${pendingCount} Pending`
                : mode === 'cloud'
                ? 'Synced'
                : 'Local'}
            </button>
            {section !== 'sales' && (
              <button
                onClick={() => navigate('sales')}
                className="px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                New Invoice
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-8 max-w-[1440px] w-full min-w-0 mx-auto">
          <Suspense
            fallback={
              <div className="py-12 text-center text-sm text-slate-400">Loading…</div>
            }
          >
            {section === 'dashboard' && <DashboardView onNavigate={navigate} />}
            {section === 'inventory' && <InventoryView />}
            {section === 'online_orders' && <OnlineOrderView onNavigate={navigate} />}
            {section === 'sales' && <DocumentsView key="sales" mode="sales" />}
            {section === 'purchase_orders' && (
              <DocumentsView key="purchase_orders" mode="purchases" defaultFilter="purchase_order" />
            )}
            {section === 'purchases' && <DocumentsView key="purchases" mode="purchases" />}
            {section === 'customers' && <ContactsView mode="customer" />}
            {section === 'vendors' && <ContactsView mode="supplier" />}
            {section === 'contacts' && <ContactsView mode="all" />}
            {section === 'accounting' && <AccountingView />}
            {section === 'reports' && <ReportsView />}
            {section === 'sync' && <SyncView />}
            {section === 'approvals' && isPlatformAdmin && <ApprovalsView />}
            {section === 'settings' && <SettingsView />}
          </Suspense>
        </main>
      </div>

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-3 left-3 right-3 sm:bottom-4 sm:left-auto sm:right-4 z-50 space-y-2 sm:max-w-sm sm:w-full no-print">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`px-4 py-3 rounded-lg border text-sm flex items-start justify-between gap-3 bg-white ${
                t.tone === 'error'
                  ? 'border-red-200 text-red-900'
                  : t.tone === 'warning'
                  ? 'border-amber-200 text-amber-900'
                  : t.tone === 'success'
                  ? 'border-emerald-200 text-emerald-900'
                  : 'border-slate-200 text-slate-800'
              }`}
            >
              <span>{t.text}</span>
              <button onClick={() => dismissToast(t.id)} className="text-slate-400 hover:text-slate-700 shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LedgerProvider>
        <WorkspaceShell />
      </LedgerProvider>
    </ErrorBoundary>
  );
}

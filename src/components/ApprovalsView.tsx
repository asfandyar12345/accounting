import {
  Ban,
  CheckCircle2,
  Clock,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Store,
  User,
  X,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import { formatCurrency } from '../lib/accountingEngine';
import type {
  AdminUserRecord,
  Product,
  WholesalerApprovalStatus,
} from '../types/accounting';

type FilterTab = 'all' | 'pending' | 'sellers' | 'regular' | 'suspended';

export function ApprovalsView() {
  const {
    adminUsers,
    refreshAdminUsers,
    reviewWholesalerRegistration,
    setUserAccountActive,
    loadUserProductsForAdmin,
    isPlatformAdmin,
    actorUid,
    data,
  } = useLedger();

  const currency = data.settings.currency || 'PKR';

  const [filter, setFilter] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  // Selected user products inspection modal
  const [selectedUser, setSelectedUser] = useState<AdminUserRecord | null>(null);
  const [userProducts, setUserProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [productSearch, setProductSearch] = useState('');

  const counts = useMemo(() => {
    const pending = adminUsers.filter(
      (u) => u.isOnlineWholesaler && u.approvalStatus === 'pending'
    ).length;
    const sellers = adminUsers.filter((u) => u.isOnlineWholesaler).length;
    const regular = adminUsers.filter((u) => !u.isOnlineWholesaler).length;
    const suspended = adminUsers.filter((u) => !u.accountActive).length;
    return { all: adminUsers.length, pending, sellers, regular, suspended };
  }, [adminUsers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return adminUsers.filter((u) => {
      if (filter === 'pending' && !(u.isOnlineWholesaler && u.approvalStatus === 'pending')) {
        return false;
      }
      if (filter === 'sellers' && !u.isOnlineWholesaler) return false;
      if (filter === 'regular' && u.isOnlineWholesaler) return false;
      if (filter === 'suspended' && u.accountActive) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.businessName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q)
      );
    });
  }, [adminUsers, filter, search]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return userProducts;
    return userProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.categoryName || '').toLowerCase().includes(q)
    );
  }, [userProducts, productSearch]);

  if (!isPlatformAdmin) {
    return null;
  }

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshAdminUsers();
    } finally {
      setRefreshing(false);
    }
  };

  const handleReview = async (ownerUid: string, nextStatus: WholesalerApprovalStatus) => {
    setBusyUid(ownerUid);
    try {
      await reviewWholesalerRegistration(ownerUid, nextStatus);
    } finally {
      setBusyUid(null);
    }
  };

  const handleToggleAccount = async (userRec: AdminUserRecord) => {
    setBusyUid(userRec.uid);
    try {
      await setUserAccountActive(userRec.uid, !userRec.accountActive);
    } finally {
      setBusyUid(null);
    }
  };

  const handleInspectUserProducts = async (userRec: AdminUserRecord) => {
    setSelectedUser(userRec);
    setUserProducts([]);
    setProductsError(null);
    setProductSearch('');
    setLoadingProducts(true);
    try {
      const items = await loadUserProductsForAdmin(userRec.uid);
      setUserProducts(items);
    } catch (err) {
      setProductsError(err instanceof Error ? err.message : 'Unable to load products.');
    } finally {
      setLoadingProducts(false);
    }
  };

  const tabs: Array<{ id: FilterTab; label: string; count: number }> = [
    { id: 'all', label: 'All Users', count: counts.all },
    { id: 'pending', label: 'Pending Sellers', count: counts.pending },
    { id: 'sellers', label: 'Online Sellers', count: counts.sellers },
    { id: 'regular', label: 'Standard Users', count: counts.regular },
    { id: 'suspended', label: 'Suspended', count: counts.suspended },
  ];

  const renderSellerStatus = (item: AdminUserRecord) => {
    if (!item.isOnlineWholesaler) {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
          <User className="w-3.5 h-3.5 text-slate-400" />
          Standard User
        </span>
      );
    }
    if (item.approvalStatus === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
          <Store className="w-3.5 h-3.5" />
          Seller Approved
        </span>
      );
    }
    if (item.approvalStatus === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
          <XCircle className="w-3.5 h-3.5" />
          Seller Rejected
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
        <Clock className="w-3.5 h-3.5" />
        Seller Pending
      </span>
    );
  };

  const renderAccountBadge = (active: boolean) =>
    active ? (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Active
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
        <Ban className="w-3.5 h-3.5" />
        Suspended
      </span>
    );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-teal-700" />
            Approval & Users
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage all registered accounts, approve online sellers, or tap a name to view their product prices.
          </p>
        </div>
        <button
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setFilter(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors inline-flex items-center gap-1.5 ${
                filter === t.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {t.label}
              <span
                className={`font-mono tabular-nums text-[11px] ${
                  filter === t.id ? 'text-slate-300' : 'text-slate-400'
                }`}
              >
                {t.count}
              </span>
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, WhatsApp number…"
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
          />
        </div>
      </div>

      {/* Users Table / Cards */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-sm font-medium text-slate-700">No users match this filter</p>
            <p className="text-xs text-slate-500">
              Try switching tabs or clearing your search query.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="px-5 py-3 text-left">User / Business</th>
                    <th className="px-5 py-3 text-left">Contact</th>
                    <th className="px-5 py-3 text-left">Seller Status</th>
                    <th className="px-5 py-3 text-left">Account</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((item) => {
                    const isSelf = item.uid === actorUid;
                    const isBusy = busyUid === item.uid;
                    return (
                      <tr key={item.uid} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            onClick={() => handleInspectUserProducts(item)}
                            className="text-left group"
                            title="Tap to view user's products and prices"
                          >
                            <div className="font-medium text-teal-800 group-hover:underline">
                              {item.businessName}
                              {isSelf && (
                                <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                                  (You)
                                </span>
                              )}
                            </div>
                            {item.displayName !== item.businessName && (
                              <div className="text-xs text-slate-500">{item.displayName}</div>
                            )}
                          </button>
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-600">
                          <div className="truncate max-w-[200px]">{item.email || '—'}</div>
                          <div className="font-mono text-slate-500 mt-0.5">
                            {item.phone || '—'}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          {renderSellerStatus(item)}
                        </td>
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          {renderAccountBadge(item.accountActive)}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {item.isOnlineWholesaler && item.approvalStatus !== 'approved' && (
                              <button
                                onClick={() => handleReview(item.uid, 'approved')}
                                disabled={isBusy}
                                className="px-2.5 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
                              >
                                Approve
                              </button>
                            )}
                            {item.isOnlineWholesaler && item.approvalStatus === 'approved' && (
                              <button
                                onClick={() => handleReview(item.uid, 'pending')}
                                disabled={isBusy}
                                className="px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 disabled:opacity-50"
                              >
                                Revoke
                              </button>
                            )}
                            {item.isOnlineWholesaler && item.approvalStatus !== 'rejected' && (
                              <button
                                onClick={() => handleReview(item.uid, 'rejected')}
                                disabled={isBusy}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                              >
                                Reject
                              </button>
                            )}
                            {!isSelf && (
                              item.accountActive ? (
                                <button
                                  onClick={() => handleToggleAccount(item)}
                                  disabled={isBusy}
                                  className="px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50 inline-flex items-center gap-1"
                                >
                                  <Ban className="w-3 h-3" />
                                  Suspend
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleToggleAccount(item)}
                                  disabled={isBusy}
                                  className="px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50 inline-flex items-center gap-1"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  Reopen
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Cards */}
            <div className="lg:hidden divide-y divide-slate-100">
              {filtered.map((item) => {
                const isSelf = item.uid === actorUid;
                const isBusy = busyUid === item.uid;
                return (
                  <div key={item.uid} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleInspectUserProducts(item)}
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="font-medium text-teal-800 underline decoration-teal-300 truncate">
                          {item.businessName}
                          {isSelf && (
                            <span className="ml-1 text-[11px] font-normal text-slate-400 no-underline">
                              (You)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 truncate mt-0.5">
                          {item.email || '—'}
                          {item.phone ? ` · ${item.phone}` : ''}
                        </div>
                      </button>
                      {renderAccountBadge(item.accountActive)}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {renderSellerStatus(item)}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.isOnlineWholesaler && item.approvalStatus !== 'approved' && (
                          <button
                            onClick={() => handleReview(item.uid, 'approved')}
                            disabled={isBusy}
                            className="px-2.5 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg disabled:opacity-50"
                          >
                            Approve
                          </button>
                        )}
                        {item.isOnlineWholesaler && item.approvalStatus === 'approved' && (
                          <button
                            onClick={() => handleReview(item.uid, 'pending')}
                            disabled={isBusy}
                            className="px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg disabled:opacity-50"
                          >
                            Revoke
                          </button>
                        )}
                        {item.isOnlineWholesaler && item.approvalStatus !== 'rejected' && (
                          <button
                            onClick={() => handleReview(item.uid, 'rejected')}
                            disabled={isBusy}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg disabled:opacity-50"
                          >
                            Reject
                          </button>
                        )}
                        {!isSelf && (
                          item.accountActive ? (
                            <button
                              onClick={() => handleToggleAccount(item)}
                              disabled={isBusy}
                              className="px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              <Ban className="w-3 h-3" />
                              Suspend
                            </button>
                          ) : (
                            <button
                              onClick={() => handleToggleAccount(item)}
                              disabled={isBusy}
                              className="px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Reopen
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* User Products Price Inspection Modal */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 sm:p-4">
          <div className="w-full h-full sm:h-auto sm:max-h-[85vh] sm:max-w-3xl bg-white sm:rounded-xl flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2 truncate">
                  <Package className="w-4 h-4 text-teal-700 shrink-0" />
                  <span className="truncate">{selectedUser.businessName} — Products</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {selectedUser.email || selectedUser.displayName}
                  {!loadingProducts ? ` · ${userProducts.length} product(s)` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 shrink-0"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 sm:px-6 py-3 border-b border-slate-100 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Filter products by name…"
                  className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {loadingProducts ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  Loading products…
                </div>
              ) : productsError ? (
                <div className="p-6 text-center text-xs text-red-700">{productsError}</div>
              ) : filteredProducts.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  {userProducts.length === 0
                    ? 'This user has not added any products yet.'
                    : 'No products match your search.'}
                </div>
              ) : (
                <table className="w-full text-xs sm:text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500 uppercase tracking-wider sticky top-0">
                    <tr>
                      <th className="px-4 sm:px-6 py-2.5 text-left">Product</th>
                      <th className="px-3 sm:px-4 py-2.5 text-right whitespace-nowrap">
                        Purchase Price
                      </th>
                      <th className="px-3 sm:px-4 py-2.5 text-right whitespace-nowrap">
                        Sale Price
                      </th>
                      <th className="px-4 sm:px-6 py-2.5 text-right whitespace-nowrap hidden sm:table-cell">
                        Stock
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredProducts.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 sm:px-6 py-3">
                          <div className="font-medium text-slate-900">{p.name}</div>
                          {p.discountPercent ? (
                            <div className="text-[11px] text-slate-500">
                              Disc: {p.discountPercent}%
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 sm:px-4 py-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatCurrency(p.costPrice, currency)}
                        </td>
                        <td className="px-3 sm:px-4 py-3 text-right font-mono tabular-nums font-semibold text-teal-800 whitespace-nowrap">
                          {formatCurrency(p.salePrice, currency)}
                        </td>
                        <td className="px-4 sm:px-6 py-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap hidden sm:table-cell">
                          {p.trackInventory ? p.stockQty : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

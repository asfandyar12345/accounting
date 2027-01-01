import { CheckCircle2, Clock, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import type { WholesalerApprovalStatus } from '../types/accounting';

type FilterTab = 'all' | WholesalerApprovalStatus;

export function ApprovalsView() {
  const {
    approvalRequests,
    refreshApprovalRequests,
    reviewWholesalerRegistration,
    isPlatformAdmin,
  } = useLedger();

  const [filter, setFilter] = useState<FilterTab>('pending');
  const [refreshing, setRefreshing] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const counts = useMemo(() => {
    const pending = approvalRequests.filter(
      (w) => (w.approvalStatus || (w.active ? 'approved' : 'pending')) === 'pending'
    ).length;
    const approved = approvalRequests.filter(
      (w) => (w.approvalStatus || (w.active ? 'approved' : 'pending')) === 'approved'
    ).length;
    const rejected = approvalRequests.filter((w) => w.approvalStatus === 'rejected').length;
    return { all: approvalRequests.length, pending, approved, rejected };
  }, [approvalRequests]);

  const filtered = useMemo(() => {
    if (filter === 'all') return approvalRequests;
    return approvalRequests.filter((w) => {
      const status: WholesalerApprovalStatus =
        w.approvalStatus || (w.active ? 'approved' : 'pending');
      return status === filter;
    });
  }, [approvalRequests, filter]);

  if (!isPlatformAdmin) {
    return null;
  }

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshApprovalRequests();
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

  const tabs: Array<{ id: FilterTab; label: string; count: number }> = [
    { id: 'pending', label: 'Pending', count: counts.pending },
    { id: 'approved', label: 'Approved', count: counts.approved },
    { id: 'rejected', label: 'Rejected', count: counts.rejected },
    { id: 'all', label: 'All', count: counts.all },
  ];

  const renderStatus = (status: WholesalerApprovalStatus) => {
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Approved
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
          <XCircle className="w-3.5 h-3.5" />
          Rejected
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
        <Clock className="w-3.5 h-3.5" />
        Pending
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-teal-700" />
            Approval
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Review and authorize wholesaler registrations before they appear in Online Order.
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

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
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

      {/* Registrations List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-sm font-medium text-slate-700">
              No {filter === 'all' ? '' : filter} wholesaler registrations
            </p>
            <p className="text-xs text-slate-500">
              New businesses that opt in as online wholesalers will appear here for approval.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="px-5 py-3 text-left">Business</th>
                    <th className="px-5 py-3 text-left">Phone</th>
                    <th className="px-5 py-3 text-left">Address</th>
                    <th className="px-5 py-3 text-left">Status</th>
                    <th className="px-5 py-3 text-left">Updated</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((item) => {
                    const status: WholesalerApprovalStatus =
                      item.approvalStatus || (item.active ? 'approved' : 'pending');
                    const isBusy = busyUid === item.ownerUid;
                    return (
                      <tr key={item.ownerUid} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <div className="font-medium text-slate-900">{item.businessName}</div>
                        </td>
                        <td className="px-5 py-3.5 font-mono text-xs text-slate-700 whitespace-nowrap">
                          {item.phone || '—'}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-600 max-w-xs truncate">
                          {item.address || '—'}
                        </td>
                        <td className="px-5 py-3.5 whitespace-nowrap">{renderStatus(status)}</td>
                        <td className="px-5 py-3.5 font-mono text-xs text-slate-500 whitespace-nowrap">
                          {item.updatedAt ? item.updatedAt.slice(0, 16).replace('T', ' ') : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {status !== 'approved' && (
                              <button
                                onClick={() => handleReview(item.ownerUid, 'approved')}
                                disabled={isBusy}
                                className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
                              >
                                Approve
                              </button>
                            )}
                            {status === 'approved' && (
                              <button
                                onClick={() => handleReview(item.ownerUid, 'pending')}
                                disabled={isBusy}
                                className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 disabled:opacity-50"
                              >
                                Revoke
                              </button>
                            )}
                            {status !== 'rejected' && (
                              <button
                                onClick={() => handleReview(item.ownerUid, 'rejected')}
                                disabled={isBusy}
                                className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50"
                              >
                                Reject
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {filtered.map((item) => {
                const status: WholesalerApprovalStatus =
                  item.approvalStatus || (item.active ? 'approved' : 'pending');
                const isBusy = busyUid === item.ownerUid;
                return (
                  <div key={item.ownerUid} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">
                          {item.businessName}
                        </div>
                        <div className="text-xs font-mono text-slate-600 mt-0.5">
                          {item.phone || '—'}
                        </div>
                      </div>
                      {renderStatus(status)}
                    </div>
                    <p className="text-xs text-slate-600">{item.address || '—'}</p>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] font-mono text-slate-400">
                        {item.updatedAt ? item.updatedAt.slice(0, 10) : '—'}
                      </span>
                      <div className="flex items-center gap-2">
                        {status !== 'approved' && (
                          <button
                            onClick={() => handleReview(item.ownerUid, 'approved')}
                            disabled={isBusy}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg disabled:opacity-50"
                          >
                            Approve
                          </button>
                        )}
                        {status === 'approved' && (
                          <button
                            onClick={() => handleReview(item.ownerUid, 'pending')}
                            disabled={isBusy}
                            className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg disabled:opacity-50"
                          >
                            Revoke
                          </button>
                        )}
                        {status !== 'rejected' && (
                          <button
                            onClick={() => handleReview(item.ownerUid, 'rejected')}
                            disabled={isBusy}
                            className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg disabled:opacity-50"
                          >
                            Reject
                          </button>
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
    </div>
  );
}

import { ArrowRight, PackageX } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useLedger } from '../context/LedgerContext';
import {
  computeBalanceSheet,
  docTypeLabel,
  formatCurrency,
  round2,
} from '../lib/accountingEngine';
import type { AppSection } from '../types/accounting';

interface Props {
  onNavigate: (section: AppSection) => void;
}

export function DashboardView({ onNavigate }: Props) {
  const { data } = useLedger();
  const currency = data.settings.currency || 'PKR';

  const [monthKey, setMonthKey] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });

  useEffect(() => {
    const checkMonth = () => {
      const now = new Date();
      const next = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      setMonthKey((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(checkMonth, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const bs = useMemo(
    () => computeBalanceSheet(data.accounts, data.journalEntries),
    [data.accounts, data.journalEntries]
  );

  const metrics = useMemo(() => {
    const cashIds = new Set(['acc-1010', 'acc-1020']);
    const cashPosition = round2(
      bs.assets
        .filter((a) => cashIds.has(a.accountId) || a.subType.toLowerCase().includes('cash') || a.subType.toLowerCase().includes('bank'))
        .reduce((s, a) => s + a.balance, 0)
    );
    const receivables = round2(
      data.documents
        .filter((d) => d.docType === 'invoice' && d.status !== 'void')
        .reduce((s, d) => s + Math.max(0, d.totalAmount - d.amountPaid), 0)
    );
    const payables = round2(
      data.documents
        .filter((d) => d.docType === 'bill' && d.status !== 'void')
        .reduce((s, d) => s + Math.max(0, d.totalAmount - d.amountPaid), 0)
    );
    const lowStock = data.products.filter((p) => p.trackInventory && p.stockQty <= p.reorderLevel);
    const inventoryValue = round2(
      data.products.filter((p) => p.trackInventory).reduce((s, p) => s + p.stockQty * p.costPrice, 0)
    );
    return { cashPosition, receivables, payables, lowStock, inventoryValue };
  }, [bs.assets, data.documents, data.products]);

  const currentMonthMeta = useMemo(() => {
    const [yearStr, monthStr] = monthKey.split('-');
    const year = Number(yearStr);
    const monthIndex = Number(monthStr) - 1;
    const refDate = new Date(year, monthIndex, 1);
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const label = refDate.toLocaleString('en-US', { month: 'long', year: 'numeric' });
    return { prefix: monthKey, daysInMonth, label };
  }, [monthKey]);

  const { chartData, monthlyTotals } = useMemo(() => {
    const { prefix, daysInMonth } = currentMonthMeta;
    const totalDays = daysInMonth;
    const buckets: Array<{ day: string; date: string; sales: number; purchases: number }> = [];
    for (let d = 1; d <= totalDays; d++) {
      const dayStr = String(d).padStart(2, '0');
      buckets.push({
        day: dayStr,
        date: `${prefix}-${dayStr}`,
        sales: 0,
        purchases: 0,
      });
    }
    let hasActivity = false;
    let sales = 0;
    let purchases = 0;
    let invoiceCount = 0;
    let billCount = 0;
    for (const doc of data.documents) {
      if (doc.status === 'void' || doc.status === 'draft') continue;
      if (!doc.issueDate.startsWith(prefix)) continue;
      const dayNum = Number(doc.issueDate.slice(8, 10));
      if (!Number.isFinite(dayNum) || dayNum < 1 || dayNum > totalDays) continue;
      const bucket = buckets[dayNum - 1];
      if (doc.docType === 'invoice') {
        bucket.sales = round2(bucket.sales + doc.totalAmount);
        sales = round2(sales + doc.totalAmount);
        invoiceCount += 1;
        hasActivity = true;
      } else if (doc.docType === 'sales_return') {
        bucket.sales = round2(Math.max(0, bucket.sales - doc.totalAmount));
        sales = round2(Math.max(0, sales - doc.totalAmount));
        hasActivity = true;
      } else if (doc.docType === 'bill') {
        bucket.purchases = round2(bucket.purchases + doc.totalAmount);
        purchases = round2(purchases + doc.totalAmount);
        billCount += 1;
        hasActivity = true;
      } else if (doc.docType === 'purchase_return') {
        bucket.purchases = round2(Math.max(0, bucket.purchases - doc.totalAmount));
        purchases = round2(Math.max(0, purchases - doc.totalAmount));
        hasActivity = true;
      }
    }
    return {
      chartData: { buckets, hasActivity },
      monthlyTotals: { sales, purchases, invoiceCount, billCount },
    };
  }, [data.documents, currentMonthMeta]);

  const recentDocs = useMemo(
    () =>
      [...data.documents]
        .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.docNumber.localeCompare(a.docNumber))
        .slice(0, 6),
    [data.documents]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Financial Overview
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {data.settings.businessName} · Currency {currency} · Trial Balance{' '}
            <span className={bs.isBalanced ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
              {bs.isBalanced ? 'Balanced' : 'Out of Balance'}
            </span>
          </p>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 overflow-hidden">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Monthly Sales</p>
          <p className="mt-2 font-mono tabular-nums text-xl font-semibold text-slate-900">
            {formatCurrency(monthlyTotals.sales, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {currentMonthMeta.label} · {monthlyTotals.invoiceCount}{' '}
            {monthlyTotals.invoiceCount === 1 ? 'invoice' : 'invoices'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Monthly Purchase</p>
          <p className="mt-2 font-mono tabular-nums text-xl font-semibold text-slate-900">
            {formatCurrency(monthlyTotals.purchases, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {currentMonthMeta.label} · {monthlyTotals.billCount}{' '}
            {monthlyTotals.billCount === 1 ? 'bill' : 'bills'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Cash Position</p>
          <p className="mt-2 font-mono tabular-nums text-xl font-semibold text-slate-900">
            {formatCurrency(metrics.cashPosition, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Cash + Operating Bank</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Receivables (AR)</p>
          <p className="mt-2 font-mono tabular-nums text-xl font-semibold text-amber-700">
            {formatCurrency(metrics.receivables, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Open customer invoices</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Payables (AP)</p>
          <p className="mt-2 font-mono tabular-nums text-xl font-semibold text-slate-900">
            {formatCurrency(metrics.payables, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Inventory {formatCurrency(metrics.inventoryValue, currency)}
          </p>
        </div>
      </div>

      {/* Main Split: Trend Chart + Stock Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-4 sm:p-6 flex flex-col min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Sales vs. Purchases</h2>
              <p className="text-xs text-slate-500 mt-0.5">Daily totals for {currentMonthMeta.label}</p>
            </div>
            <button
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              View Statements
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="mt-6 h-64 w-full">
            {!chartData.hasActivity ? (
              <div className="h-full flex flex-col items-center justify-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg px-4 text-center">
                Post sales invoices or supplier bills in {currentMonthMeta.label} to view daily totals.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData.buckets} barGap={1} barCategoryGap="18%" margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="day"
                    tick={{ fontSize: 10, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    interval="preserveStartEnd"
                    minTickGap={6}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.date || ''}
                    formatter={(val) => formatCurrency(Number(val || 0), currency)}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar dataKey="sales" name="Sales" fill="#0f766e" radius={[3, 3, 0, 0]} maxBarSize={14} />
                  <Bar dataKey="purchases" name="Purchases" fill="#94a3b8" radius={[3, 3, 0, 0]} maxBarSize={14} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 sm:p-6 flex flex-col min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">Low-Stock Alerts</h2>
            <span className="text-xs font-mono tabular-nums text-amber-700 font-medium">
              {metrics.lowStock.length} flagged
            </span>
          </div>

          <div className="mt-4 flex-1 divide-y divide-slate-100">
            {metrics.lowStock.length === 0 ? (
              <div className="h-full min-h-[160px] flex flex-col items-center justify-center text-center text-sm text-slate-500">
                <PackageX className="w-6 h-6 text-slate-300 mb-2" />
                All tracked items are above reorder thresholds.
              </div>
            ) : (
              metrics.lowStock.slice(0, 6).map((p) => (
                <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{p.name}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      Reorder at {p.reorderLevel}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-mono tabular-nums font-semibold text-red-700">
                      {p.stockQty}
                    </p>
                    <p className="text-xs text-amber-700">Reorder</p>
                  </div>
                </div>
              ))
            )}
          </div>

          <button
            onClick={() => onNavigate('inventory')}
            className="mt-4 w-full py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
          >
            Manage Inventory
          </button>
        </div>
      </div>

      {/* Recent Activity Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">Recent Sales & Purchases</h2>
          <button
            onClick={() => onNavigate('sales')}
            className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
          >
            Open Sales
          </button>
        </div>

        <div className="sm:hidden divide-y divide-slate-100">
          {recentDocs.length === 0 ? (
            <p className="py-8 px-4 text-center text-sm text-slate-500">
              No quotations, invoices, or supplier bills recorded yet.
            </p>
          ) : (
            recentDocs.map((doc) => (
              <div key={doc.id} className="p-3.5 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-medium text-slate-900">{doc.docNumber}</p>
                    <p className="text-xs text-slate-600 truncate">{doc.contactName}</p>
                  </div>
                  <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 shrink-0">
                    {formatCurrency(doc.totalAmount, currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span>{docTypeLabel(doc.docType)} · {doc.issueDate}</span>
                  <span
                    className={
                      doc.status === 'paid' || doc.status === 'converted'
                        ? 'font-medium text-emerald-700 capitalize'
                        : doc.status === 'partial'
                        ? 'font-medium text-amber-700 capitalize'
                        : doc.status === 'void'
                        ? 'font-medium text-red-700 capitalize'
                        : 'font-medium text-slate-600 capitalize'
                    }
                  >
                    {doc.status}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="py-2.5 px-6">Number</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Contact</th>
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-6 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentDocs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-6 text-center text-slate-500">
                    No quotations, invoices, or supplier bills recorded yet.
                  </td>
                </tr>
              ) : (
                recentDocs.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-6 font-mono tabular-nums font-medium text-slate-900">
                      {doc.docNumber}
                      {doc.isProvisional && (
                        <span className="ml-2 text-xs font-sans text-amber-700">Offline</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{docTypeLabel(doc.docType)}</td>
                    <td className="py-3 px-4 text-slate-900">{doc.contactName}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500">{doc.issueDate}</td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          doc.status === 'paid' || doc.status === 'converted'
                            ? 'text-xs font-medium text-emerald-700 capitalize'
                            : doc.status === 'partial'
                            ? 'text-xs font-medium text-amber-700 capitalize'
                            : doc.status === 'void'
                            ? 'text-xs font-medium text-red-700 capitalize'
                            : 'text-xs font-medium text-slate-600 capitalize'
                        }
                      >
                        {doc.status}
                      </span>
                    </td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(doc.totalAmount, currency)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

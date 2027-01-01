import {
  BrainCircuit,
  Download,
  FileDown,
  Loader2,
  MessageCircle,
  Printer,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import {
  computeBalanceSheet,
  computeCashFlowStatement,
  computeProfitAndLoss,
  computeTrialBalance,
  formatCurrency,
  todayIso,
} from '../lib/accountingEngine';
import {
  downloadReportPdf,
  exportSheetToExcel,
  generateReportPdf,
  sharePdfViaWhatsApp,
} from '../lib/exportUtils';

export function ReportsView() {
  const { data } = useLedger();
  const currency = data.settings.currency || 'USD';

  const [report, setReport] = useState<'pnl' | 'balance' | 'cashflow' | 'audit'>('balance');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState(todayIso());
  const [shareNote, setShareNote] = useState('');

  // High-thinking financial audit review state
  const [auditPrompt, setAuditPrompt] = useState(
    'Review our receivables, inventory reorder exposure, and profit margins. Highlight the top 3 reconciliation checks or cash flow priorities.'
  );
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditResult, setAuditResult] = useState<{
    answer: string;
    thoughtSummary: string;
    modelUsed: string;
  } | null>(null);
  const [auditError, setAuditError] = useState('');

  const bs = useMemo(
    () => computeBalanceSheet(data.accounts, data.journalEntries, toDate || undefined),
    [data.accounts, data.journalEntries, toDate]
  );
  const pnl = useMemo(
    () => computeProfitAndLoss(data.accounts, data.journalEntries, fromDate || undefined, toDate || undefined),
    [data.accounts, data.journalEntries, fromDate, toDate]
  );
  const cf = useMemo(
    () => computeCashFlowStatement(data.accounts, data.journalEntries, fromDate || undefined, toDate || undefined),
    [data.accounts, data.journalEntries, fromDate, toDate]
  );
  const tb = useMemo(
    () => computeTrialBalance(data.accounts, data.journalEntries, toDate || undefined),
    [data.accounts, data.journalEntries, toDate]
  );

  const buildActiveReportPayload = () => {
    if (report === 'balance') {
      const rows: Array<Array<string | number>> = [
        ...bs.assets.filter((a) => Math.abs(a.balance) > 0.005).map((a) => ['Asset', `${a.code} · ${a.name}`, formatCurrency(a.balance, currency)]),
        ...bs.liabilities.filter((l) => Math.abs(l.balance) > 0.005).map((l) => ['Liability', `${l.code} · ${l.name}`, formatCurrency(l.balance, currency)]),
        ...bs.equity.filter((e) => Math.abs(e.balance) > 0.005).map((e) => ['Equity', `${e.code} · ${e.name}`, formatCurrency(e.balance, currency)]),
        ['Equity', 'Current Period Earnings', formatCurrency(bs.currentPeriodEarnings, currency)],
      ];
      return {
        title: 'Balance Sheet',
        subtitle: `As of ${toDate || todayIso()}`,
        headers: ['Section', 'Account', 'Amount'],
        rows,
        summary: [
          ['Total Assets', formatCurrency(bs.totalAssets, currency)],
          ['Total Liabilities', formatCurrency(bs.totalLiabilities, currency)],
          ['Total Equity', formatCurrency(bs.totalEquity, currency)],
          ['Liabilities + Equity', formatCurrency(bs.liabilitiesAndEquity, currency)],
        ] as Array<[string, string]>,
      };
    }

    if (report === 'pnl') {
      const rows: Array<Array<string | number>> = [
        ...pnl.revenueRows.map((r) => ['Revenue', `${r.code} · ${r.name}`, formatCurrency(r.amount, currency)]),
        ...pnl.cogsRows.map((r) => ['Cost of Goods Sold', `${r.code} · ${r.name}`, formatCurrency(r.amount, currency)]),
        ...pnl.expenseRows.map((r) => ['Operating Expense', `${r.code} · ${r.name}`, formatCurrency(r.amount, currency)]),
      ];
      return {
        title: 'Profit and Loss Statement',
        subtitle: `${fromDate || 'Inception'} to ${toDate || todayIso()}`,
        headers: ['Category', 'Account', 'Amount'],
        rows,
        summary: [
          ['Total Revenue', formatCurrency(pnl.totalRevenue, currency)],
          ['Gross Profit', formatCurrency(pnl.grossProfit, currency)],
          ['Operating Expenses', formatCurrency(pnl.totalExpenses, currency)],
          ['Net Income', formatCurrency(pnl.netIncome, currency)],
        ] as Array<[string, string]>,
      };
    }

    const rows: Array<Array<string | number>> = [
      ...cf.operating.map((i) => ['Operating', i.label, formatCurrency(i.amount, currency)]),
      ...cf.investing.map((i) => ['Investing', i.label, formatCurrency(i.amount, currency)]),
      ...cf.financing.map((i) => ['Financing', i.label, formatCurrency(i.amount, currency)]),
    ];
    return {
      title: 'Cash Flow Statement',
      subtitle: `${fromDate || 'Inception'} to ${toDate || todayIso()}`,
      headers: ['Activity', 'Description', 'Amount'],
      rows,
      summary: [
        ['Opening Cash', formatCurrency(cf.openingCash, currency)],
        ['Operating Net', formatCurrency(cf.operatingTotal, currency)],
        ['Net Change', formatCurrency(cf.netChange, currency)],
        ['Closing Cash', formatCurrency(cf.closingCash, currency)],
      ] as Array<[string, string]>,
    };
  };

  const handleExportPdf = () => {
    const p = buildActiveReportPayload();
    downloadReportPdf(p.title, p.subtitle, p.headers, p.rows, data.settings, p.summary);
  };

  const handleExportExcel = () => {
    exportSheetToExcel(`Financial_Statements_${toDate || todayIso()}`, [
      {
        name: 'Balance Sheet',
        rows: [
          ...bs.assets.map((a) => ({ Section: 'Asset', Code: a.code, Account: a.name, Balance: a.balance })),
          ...bs.liabilities.map((l) => ({ Section: 'Liability', Code: l.code, Account: l.name, Balance: l.balance })),
          ...bs.equity.map((e) => ({ Section: 'Equity', Code: e.code, Account: e.name, Balance: e.balance })),
          { Section: 'Equity', Code: 'NET', Account: 'Current Period Earnings', Balance: bs.currentPeriodEarnings },
        ],
      },
      {
        name: 'Profit & Loss',
        rows: [
          ...pnl.revenueRows.map((r) => ({ Section: 'Revenue', Code: r.code, Account: r.name, Amount: r.amount })),
          ...pnl.cogsRows.map((r) => ({ Section: 'COGS', Code: r.code, Account: r.name, Amount: r.amount })),
          ...pnl.expenseRows.map((r) => ({ Section: 'Expense', Code: r.code, Account: r.name, Amount: r.amount })),
        ],
      },
      {
        name: 'Cash Flow',
        rows: [
          ...cf.operating.map((i) => ({ Activity: 'Operating', Description: i.label, Amount: i.amount })),
          ...cf.investing.map((i) => ({ Activity: 'Investing', Description: i.label, Amount: i.amount })),
          ...cf.financing.map((i) => ({ Activity: 'Financing', Description: i.label, Amount: i.amount })),
        ],
      },
    ]);
  };

  const handleWhatsAppReport = async () => {
    const p = buildActiveReportPayload();
    const pdf = generateReportPdf(p.title, p.subtitle, p.headers, p.rows, data.settings, p.summary);
    const summaryText = p.summary.map(([k, v]) => `${k}: ${v}`).join('\n');
    const result = await sharePdfViaWhatsApp(
      pdf,
      `${p.title}_${toDate || todayIso()}`,
      `${data.settings.businessName} — ${p.title} (${p.subtitle})\n${summaryText}`
    );
    setShareNote(
      result === 'native_share'
        ? `Opened share sheet with ${p.title} PDF.`
        : `Downloaded ${p.title} PDF and opened WhatsApp.`
    );
    setTimeout(() => setShareNote(''), 5000);
  };

  const runAuditReview = async () => {
    setAuditLoading(true);
    setAuditError('');
    try {
      const financialSummary = {
        businessName: data.settings.businessName,
        currency,
        asOfDate: toDate,
        trialBalanceBalanced: tb.isBalanced,
        balanceSheet: {
          totalAssets: bs.totalAssets,
          totalLiabilities: bs.totalLiabilities,
          totalEquity: bs.totalEquity,
          currentPeriodEarnings: bs.currentPeriodEarnings,
        },
        profitAndLoss: {
          totalRevenue: pnl.totalRevenue,
          totalCogs: pnl.totalCogs,
          grossProfit: pnl.grossProfit,
          totalExpenses: pnl.totalExpenses,
          netIncome: pnl.netIncome,
        },
        cashFlow: {
          openingCash: cf.openingCash,
          operatingTotal: cf.operatingTotal,
          closingCash: cf.closingCash,
        },
        lowStockItems: data.products
          .filter((p) => p.trackInventory && p.stockQty <= p.reorderLevel)
          .map((p) => ({ name: p.name, stockQty: p.stockQty, reorderLevel: p.reorderLevel })),
        openInvoices: data.documents
          .filter((d) => d.docType === 'invoice' && d.status !== 'void' && d.totalAmount - d.amountPaid > 0.01)
          .map((d) => ({ number: d.docNumber, customer: d.contactName, dueDate: d.dueDate, balance: d.totalAmount - d.amountPaid })),
      };

      const res = await fetch('/api/audit/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: auditPrompt, financialSummary }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
      setAuditResult(json);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : String(err));
    } finally {
      setAuditLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Financial Reports</h1>
          <p className="mt-1 text-sm text-slate-500">
            Live statements computed from double-entry journals · Export PDF, Excel, print, or share on WhatsApp
          </p>
        </div>

        {report !== 'audit' && (
          <div className="flex items-center gap-2 flex-wrap">
            <button onClick={handleExportPdf} className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5">
              <FileDown className="w-3.5 h-3.5" />
              PDF
            </button>
            <button onClick={handleExportExcel} className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5" />
              Excel
            </button>
            <button onClick={() => window.print()} className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5">
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button onClick={handleWhatsAppReport} className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 inline-flex items-center gap-1.5">
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp PDF
            </button>
          </div>
        )}
      </div>

      {shareNote && (
        <div className="no-print px-4 py-2.5 text-sm bg-teal-50 text-teal-900 border border-teal-200 rounded-lg">
          {shareNote}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg max-w-full overflow-x-auto">
          {[
            { id: 'balance', label: 'Balance Sheet' },
            { id: 'pnl', label: 'Profit & Loss' },
            { id: 'cashflow', label: 'Cash Flow' },
            { id: 'audit', label: 'Audit Review' },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setReport(item.id as typeof report)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                report === item.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs flex-wrap">
          {report !== 'balance' && (
            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono max-w-full" />
          )}
          <span className="text-slate-400">{report === 'balance' ? 'As of' : 'to'}</span>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono max-w-full" />
        </div>
      </div>

      {/* Balance Sheet */}
      {report === 'balance' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-8 space-y-6 sm:space-y-8 print-surface">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Balance Sheet</h2>
              <p className="text-xs text-slate-500 mt-0.5">{data.settings.businessName} · As of {toDate}</p>
            </div>
            <span className={`text-xs font-medium ${bs.isBalanced ? 'text-emerald-700' : 'text-red-700'}`}>
              {bs.isBalanced ? 'Balanced (A = L + E)' : 'Check Trial Balance'}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
            <section>
              <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-200">Assets</h3>
              <div className="divide-y divide-slate-100 text-sm">
                {bs.assets.filter((a) => Math.abs(a.balance) > 0.005).map((a) => (
                  <div key={a.accountId} className="py-2.5 flex justify-between">
                    <span className="text-slate-700">{a.code} · {a.name}</span>
                    <span className="font-mono tabular-nums text-slate-900">{formatCurrency(a.balance, currency)}</span>
                  </div>
                ))}
              </div>
              <div className="pt-3 mt-2 border-t border-slate-300 flex justify-between font-semibold text-sm">
                <span>Total Assets</span>
                <span className="font-mono tabular-nums">{formatCurrency(bs.totalAssets, currency)}</span>
              </div>
            </section>

            <section className="space-y-6">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-200">Liabilities</h3>
                <div className="divide-y divide-slate-100 text-sm">
                  {bs.liabilities.filter((l) => Math.abs(l.balance) > 0.005).map((l) => (
                    <div key={l.accountId} className="py-2.5 flex justify-between">
                      <span className="text-slate-700">{l.code} · {l.name}</span>
                      <span className="font-mono tabular-nums text-slate-900">{formatCurrency(l.balance, currency)}</span>
                    </div>
                  ))}
                </div>
                <div className="pt-2.5 border-t border-slate-200 flex justify-between font-medium text-sm">
                  <span>Total Liabilities</span>
                  <span className="font-mono tabular-nums">{formatCurrency(bs.totalLiabilities, currency)}</span>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-200">Equity</h3>
                <div className="divide-y divide-slate-100 text-sm">
                  {bs.equity.filter((e) => Math.abs(e.balance) > 0.005).map((e) => (
                    <div key={e.accountId} className="py-2.5 flex justify-between">
                      <span className="text-slate-700">{e.code} · {e.name}</span>
                      <span className="font-mono tabular-nums text-slate-900">{formatCurrency(e.balance, currency)}</span>
                    </div>
                  ))}
                  <div className="py-2.5 flex justify-between">
                    <span className="text-slate-700">Current Period Earnings</span>
                    <span className="font-mono tabular-nums text-slate-900">{formatCurrency(bs.currentPeriodEarnings, currency)}</span>
                  </div>
                </div>
                <div className="pt-2.5 border-t border-slate-200 flex justify-between font-medium text-sm">
                  <span>Total Equity</span>
                  <span className="font-mono tabular-nums">{formatCurrency(bs.totalEquity, currency)}</span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-300 flex justify-between font-semibold text-sm">
                <span>Total Liabilities & Equity</span>
                <span className="font-mono tabular-nums">{formatCurrency(bs.liabilitiesAndEquity, currency)}</span>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Profit & Loss */}
      {report === 'pnl' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-8 space-y-6 print-surface">
          <div className="border-b border-slate-200 pb-4">
            <h2 className="text-xl font-semibold text-slate-900">Profit and Loss Statement</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {data.settings.businessName} · {fromDate || 'Inception'} to {toDate}
            </p>
          </div>

          <section>
            <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-200">Revenue</h3>
            <div className="divide-y divide-slate-100 text-sm">
              {pnl.revenueRows.map((r) => (
                <div key={r.code} className="py-2.5 flex justify-between">
                  <span className="text-slate-700">{r.code} · {r.name}</span>
                  <span className="font-mono tabular-nums">{formatCurrency(r.amount, currency)}</span>
                </div>
              ))}
            </div>
            <div className="pt-2.5 border-t border-slate-200 flex justify-between font-semibold text-sm">
              <span>Total Revenue</span>
              <span className="font-mono tabular-nums">{formatCurrency(pnl.totalRevenue, currency)}</span>
            </div>
          </section>

          <section>
            <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-200">Cost of Goods Sold</h3>
            <div className="divide-y divide-slate-100 text-sm">
              {pnl.cogsRows.map((r) => (
                <div key={r.code} className="py-2.5 flex justify-between">
                  <span className="text-slate-700">{r.code} · {r.name}</span>
                  <span className="font-mono tabular-nums">{formatCurrency(r.amount, currency)}</span>
                </div>
              ))}
            </div>
            <div className="pt-2.5 border-t border-slate-200 flex justify-between font-semibold text-sm bg-slate-50 px-3 py-2 rounded mt-2">
              <span>Gross Profit</span>
              <span className="font-mono tabular-nums">{formatCurrency(pnl.grossProfit, currency)}</span>
            </div>
          </section>

          <section>
            <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-200">Operating Expenses</h3>
            <div className="divide-y divide-slate-100 text-sm">
              {pnl.expenseRows.map((r) => (
                <div key={r.code} className="py-2.5 flex justify-between">
                  <span className="text-slate-700">{r.code} · {r.name}</span>
                  <span className="font-mono tabular-nums">{formatCurrency(r.amount, currency)}</span>
                </div>
              ))}
            </div>
            <div className="pt-3 mt-4 border-t border-slate-300 flex justify-between text-base font-semibold">
              <span>Net Income</span>
              <span className={`font-mono tabular-nums ${pnl.netIncome >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                {formatCurrency(pnl.netIncome, currency)}
              </span>
            </div>
          </section>
        </div>
      )}

      {/* Cash Flow Statement */}
      {report === 'cashflow' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-8 space-y-6 print-surface">
          <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Cash Flow Statement</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {data.settings.businessName} · Direct method from cash & bank postings
              </p>
            </div>
            <div className="sm:text-right font-mono tabular-nums text-xs text-slate-600">
              Opening Cash: <span className="font-semibold text-slate-900">{formatCurrency(cf.openingCash, currency)}</span>
            </div>
          </div>

          {[
            { title: 'Operating Activities', items: cf.operating, total: cf.operatingTotal },
            { title: 'Investing Activities', items: cf.investing, total: cf.investingTotal },
            { title: 'Financing Activities', items: cf.financing, total: cf.financingTotal },
          ].map((section) => (
            <section key={section.title}>
              <h3 className="text-sm font-semibold text-slate-900 pb-2 border-b border-slate-200">{section.title}</h3>
              <div className="divide-y divide-slate-100 text-sm">
                {section.items.length === 0 ? (
                  <p className="py-2.5 text-slate-400 text-xs">No cash movements recorded.</p>
                ) : (
                  section.items.map((item, i) => (
                    <div key={i} className="py-2 flex justify-between gap-4">
                      <span className="text-slate-700 truncate">{item.label}</span>
                      <span className={`font-mono tabular-nums shrink-0 ${item.amount >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                        {formatCurrency(item.amount, currency)}
                      </span>
                    </div>
                  ))
                )}
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between font-medium text-sm">
                <span>Net {section.title}</span>
                <span className="font-mono tabular-nums">{formatCurrency(section.total, currency)}</span>
              </div>
            </section>
          ))}

          <div className="pt-4 border-t border-slate-300 flex justify-between text-base font-semibold">
            <span>Closing Cash Position</span>
            <span className="font-mono tabular-nums text-slate-900">{formatCurrency(cf.closingCash, currency)}</span>
          </div>
        </div>
      )}

      {/* High-Thinking Audit Review */}
      {report === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-start gap-3">
            <BrainCircuit className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Deep-Thinking Audit & Reconciliation Review</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Runs server-side reasoning over your live Trial Balance, Balance Sheet, AR aging, and low-stock alerts.
              </p>
            </div>
          </div>

          <textarea
            rows={3}
            value={auditPrompt}
            onChange={(e) => setAuditPrompt(e.target.value)}
            className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
          />

          <button
            onClick={runAuditReview}
            disabled={auditLoading || !auditPrompt.trim()}
            className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 inline-flex items-center gap-2 disabled:opacity-50"
          >
            {auditLoading && <Loader2 className="w-4 h-4 animate-spin" />}
            Run Financial Audit
          </button>

          {auditError && (
            <div className="p-4 text-sm bg-red-50 border border-red-200 text-red-800 rounded-lg">
              {auditError}
            </div>
          )}

          {auditResult && (
            <div className="space-y-4 pt-4 border-t border-slate-200">
              {auditResult.thoughtSummary && (
                <details className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-600">
                  <summary className="font-medium text-slate-700 cursor-pointer">Reasoning Trace</summary>
                  <p className="mt-2 whitespace-pre-wrap leading-relaxed">{auditResult.thoughtSummary}</p>
                </details>
              )}
              <div className="prose prose-sm max-w-none text-slate-800 whitespace-pre-wrap leading-relaxed">
                {auditResult.answer}
              </div>
              <p className="text-[11px] text-slate-400">Model: {auditResult.modelUsed}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

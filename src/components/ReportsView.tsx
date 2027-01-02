import {
  BrainCircuit,
  Download,
  FileDown,
  Loader2,
  MessageCircle,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import {
  computeBalanceSheet,
  computeCashFlowStatement,
  computeDocProfit,
  computeProfitAndLoss,
  computeTrialBalance,
  docTypeLabel,
  formatCurrency,
  round2,
  todayIso,
} from '../lib/accountingEngine';
import {
  downloadReportPdf,
  exportSheetToExcel,
  generateReportPdf,
  sharePdfViaWhatsApp,
} from '../lib/exportUtils';
import type { OrgSettings, Product, TradeDocument } from '../types/accounting';

type ReportTab =
  | 'balance'
  | 'pnl'
  | 'cashflow'
  | 'customers'
  | 'vendors'
  | 'products'
  | 'audit';

interface PartyReportRow {
  id: string;
  name: string;
  phone: string;
  email: string;
  docCount: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  profit: number;
}

interface ProductActivityEntry {
  docId: string;
  docNumber: string;
  docType: TradeDocument['docType'];
  issueDate: string;
  contactName: string;
  quantity: number;
  amount: number;
  profit: number;
}

interface ProductReportRow {
  product: Product;
  qtyPurchased: number;
  purchaseValue: number;
  qtySold: number;
  salesValue: number;
  profitEarned: number;
  activity: ProductActivityEntry[];
}

const LEGACY_PLACEHOLDER_NAMES = new Set(['northstar trade supply', 'my business']);

function resolveBusinessName(
  settingsBusinessName?: string,
  profileBusinessName?: string
): string {
  const s = (settingsBusinessName || '').trim();
  const p = (profileBusinessName || '').trim();
  if (s && !LEGACY_PLACEHOLDER_NAMES.has(s.toLowerCase())) {
    return s;
  }
  if (p && !LEGACY_PLACEHOLDER_NAMES.has(p.toLowerCase())) {
    return p;
  }
  return p || s || 'My Business';
}

function inDateRange(issueDate: string, fromDate: string, toDate: string): boolean {
  if (fromDate && issueDate < fromDate) return false;
  if (toDate && issueDate > toDate) return false;
  return true;
}

export function ReportsView() {
  const { data } = useLedger();
  const currency = data.settings.currency || 'PKR';

  const businessName = useMemo(
    () => resolveBusinessName(data.settings.businessName, data.businessProfile?.businessName),
    [data.settings.businessName, data.businessProfile?.businessName]
  );

  const effectiveSettings = useMemo<OrgSettings>(
    () => ({ ...data.settings, businessName }),
    [data.settings, businessName]
  );

  const [report, setReport] = useState<ReportTab>('balance');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState(todayIso());
  const [shareNote, setShareNote] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);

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

  // Customer Report
  const customerReport = useMemo<PartyReportRow[]>(() => {
    const map = new Map<string, PartyReportRow>();
    for (const c of data.contacts) {
      if (c.type === 'customer' || c.type === 'both') {
        map.set(c.id, {
          id: c.id,
          name: c.name,
          phone: c.phone || '',
          email: c.email || '',
          docCount: 0,
          totalAmount: 0,
          paidAmount: 0,
          balanceDue: 0,
          profit: 0,
        });
      }
    }

    for (const doc of data.documents) {
      if (doc.status === 'void') continue;
      if (doc.docType !== 'invoice' && doc.docType !== 'sales_return') continue;
      if (!inDateRange(doc.issueDate, fromDate, toDate)) continue;

      const key = doc.contactId || `name:${doc.contactName}`;
      let row = map.get(key);
      if (!row) {
        row = {
          id: key,
          name: doc.contactName || 'New Customer',
          phone: doc.contactPhone || '',
          email: '',
          docCount: 0,
          totalAmount: 0,
          paidAmount: 0,
          balanceDue: 0,
          profit: 0,
        };
        map.set(key, row);
      }

      const docProfit = doc.totalProfit ?? computeDocProfit(doc, data.products);
      if (doc.docType === 'invoice') {
        row.docCount += 1;
        row.totalAmount = round2(row.totalAmount + doc.totalAmount);
        row.paidAmount = round2(row.paidAmount + doc.amountPaid);
        row.balanceDue = round2(row.balanceDue + Math.max(0, doc.totalAmount - doc.amountPaid));
        row.profit = round2(row.profit + docProfit);
      } else {
        row.totalAmount = round2(row.totalAmount - doc.totalAmount);
        row.profit = round2(row.profit - docProfit);
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.totalAmount - a.totalAmount || a.name.localeCompare(b.name)
    );
  }, [data.contacts, data.documents, data.products, fromDate, toDate]);

  const customerTotals = useMemo(
    () =>
      customerReport.reduce(
        (acc, r) => ({
          docCount: acc.docCount + r.docCount,
          totalAmount: round2(acc.totalAmount + r.totalAmount),
          paidAmount: round2(acc.paidAmount + r.paidAmount),
          balanceDue: round2(acc.balanceDue + r.balanceDue),
          profit: round2(acc.profit + r.profit),
        }),
        { docCount: 0, totalAmount: 0, paidAmount: 0, balanceDue: 0, profit: 0 }
      ),
    [customerReport]
  );

  // Vendor Report
  const vendorReport = useMemo<PartyReportRow[]>(() => {
    const map = new Map<string, PartyReportRow>();
    for (const c of data.contacts) {
      if (c.type === 'supplier' || c.type === 'both') {
        map.set(c.id, {
          id: c.id,
          name: c.name,
          phone: c.phone || '',
          email: c.email || '',
          docCount: 0,
          totalAmount: 0,
          paidAmount: 0,
          balanceDue: 0,
          profit: 0,
        });
      }
    }

    for (const doc of data.documents) {
      if (doc.status === 'void') continue;
      if (doc.docType !== 'bill' && doc.docType !== 'purchase_return') continue;
      if (!inDateRange(doc.issueDate, fromDate, toDate)) continue;

      const key = doc.contactId || `name:${doc.contactName}`;
      let row = map.get(key);
      if (!row) {
        row = {
          id: key,
          name: doc.contactName || 'New Company',
          phone: doc.contactPhone || '',
          email: '',
          docCount: 0,
          totalAmount: 0,
          paidAmount: 0,
          balanceDue: 0,
          profit: 0,
        };
        map.set(key, row);
      }

      if (doc.docType === 'bill') {
        row.docCount += 1;
        row.totalAmount = round2(row.totalAmount + doc.totalAmount);
        row.paidAmount = round2(row.paidAmount + doc.amountPaid);
        row.balanceDue = round2(row.balanceDue + Math.max(0, doc.totalAmount - doc.amountPaid));
      } else {
        row.totalAmount = round2(row.totalAmount - doc.totalAmount);
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.totalAmount - a.totalAmount || a.name.localeCompare(b.name)
    );
  }, [data.contacts, data.documents, fromDate, toDate]);

  const vendorTotals = useMemo(
    () =>
      vendorReport.reduce(
        (acc, r) => ({
          docCount: acc.docCount + r.docCount,
          totalAmount: round2(acc.totalAmount + r.totalAmount),
          paidAmount: round2(acc.paidAmount + r.paidAmount),
          balanceDue: round2(acc.balanceDue + r.balanceDue),
        }),
        { docCount: 0, totalAmount: 0, paidAmount: 0, balanceDue: 0 }
      ),
    [vendorReport]
  );

  // Product Report (all product names + purchased, sold, profit for selected period)
  const productReport = useMemo<ProductReportRow[]>(() => {
    const byId = new Map<string, ProductReportRow>();
    const byLowerName = new Map<string, ProductReportRow>();

    for (const product of data.products) {
      const entry: ProductReportRow = {
        product,
        qtyPurchased: 0,
        purchaseValue: 0,
        qtySold: 0,
        salesValue: 0,
        profitEarned: 0,
        activity: [],
      };
      byId.set(product.id, entry);
      const normName = product.name.trim().toLowerCase();
      if (normName && !byLowerName.has(normName)) {
        byLowerName.set(normName, entry);
      }
    }

    for (const doc of data.documents) {
      if (doc.status === 'void') continue;
      if (
        doc.docType !== 'invoice' &&
        doc.docType !== 'sales_return' &&
        doc.docType !== 'bill' &&
        doc.docType !== 'purchase_return'
      ) {
        continue;
      }
      if (!inDateRange(doc.issueDate, fromDate, toDate)) continue;

      for (const li of doc.lineItems) {
        const matched =
          (li.productId ? byId.get(li.productId) : undefined) ||
          byLowerName.get((li.description || '').trim().toLowerCase());
        if (!matched) continue;

        const qty = Number(li.quantity) || 0;
        const lineAmount = Number(li.lineTotal ?? li.netAmount) || 0;
        const netRevenue = Number(li.netAmount ?? li.lineTotal) || 0;
        const unitCost =
          Number(li.costPrice) > 0 ? Number(li.costPrice) : matched.product.costPrice || 0;
        const computedLineProfit =
          li.lineProfit !== undefined ? li.lineProfit : round2(netRevenue - unitCost * qty);

        if (doc.docType === 'bill') {
          matched.qtyPurchased = round2(matched.qtyPurchased + qty);
          matched.purchaseValue = round2(matched.purchaseValue + lineAmount);
          matched.activity.push({
            docId: doc.id,
            docNumber: doc.docNumber,
            docType: doc.docType,
            issueDate: doc.issueDate,
            contactName: doc.contactName,
            quantity: qty,
            amount: lineAmount,
            profit: 0,
          });
        } else if (doc.docType === 'purchase_return') {
          matched.qtyPurchased = round2(matched.qtyPurchased - qty);
          matched.purchaseValue = round2(matched.purchaseValue - lineAmount);
          matched.activity.push({
            docId: doc.id,
            docNumber: doc.docNumber,
            docType: doc.docType,
            issueDate: doc.issueDate,
            contactName: doc.contactName,
            quantity: -qty,
            amount: -lineAmount,
            profit: 0,
          });
        } else if (doc.docType === 'invoice') {
          matched.qtySold = round2(matched.qtySold + qty);
          matched.salesValue = round2(matched.salesValue + lineAmount);
          matched.profitEarned = round2(matched.profitEarned + computedLineProfit);
          matched.activity.push({
            docId: doc.id,
            docNumber: doc.docNumber,
            docType: doc.docType,
            issueDate: doc.issueDate,
            contactName: doc.contactName,
            quantity: qty,
            amount: lineAmount,
            profit: computedLineProfit,
          });
        } else if (doc.docType === 'sales_return') {
          matched.qtySold = round2(matched.qtySold - qty);
          matched.salesValue = round2(matched.salesValue - lineAmount);
          matched.profitEarned = round2(matched.profitEarned - computedLineProfit);
          matched.activity.push({
            docId: doc.id,
            docNumber: doc.docNumber,
            docType: doc.docType,
            issueDate: doc.issueDate,
            contactName: doc.contactName,
            quantity: -qty,
            amount: -lineAmount,
            profit: -computedLineProfit,
          });
        }
      }
    }

    return Array.from(byId.values())
      .map((entry) => ({
        ...entry,
        activity: entry.activity.sort(
          (a, b) => b.issueDate.localeCompare(a.issueDate) || b.docNumber.localeCompare(a.docNumber)
        ),
      }))
      .sort((a, b) => a.product.name.localeCompare(b.product.name));
  }, [data.products, data.documents, fromDate, toDate]);

  const filteredProductReport = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return productReport;
    return productReport.filter((row) => row.product.name.toLowerCase().includes(q));
  }, [productReport, productSearch]);

  const selectedProductReport = useMemo(
    () => (selectedProductId ? productReport.find((r) => r.product.id === selectedProductId) || null : null),
    [productReport, selectedProductId]
  );

  const productTotals = useMemo(
    () =>
      filteredProductReport.reduce(
        (acc, r) => ({
          qtyPurchased: round2(acc.qtyPurchased + r.qtyPurchased),
          qtySold: round2(acc.qtySold + r.qtySold),
          profitEarned: round2(acc.profitEarned + r.profitEarned),
        }),
        { qtyPurchased: 0, qtySold: 0, profitEarned: 0 }
      ),
    [filteredProductReport]
  );

  const periodSubtitle = `${fromDate || 'Inception'} to ${toDate || todayIso()}`;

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
        subtitle: periodSubtitle,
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

    if (report === 'customers') {
      return {
        title: 'Customer Report',
        subtitle: periodSubtitle,
        headers: ['Customer', 'Invoices', 'Net Sales', 'Paid', 'Balance Due', 'Profit'],
        rows: customerReport.map((r) => [
          r.name,
          r.docCount,
          formatCurrency(r.totalAmount, currency),
          formatCurrency(r.paidAmount, currency),
          formatCurrency(r.balanceDue, currency),
          formatCurrency(r.profit, currency),
        ]),
        summary: [
          ['Total Sales', formatCurrency(customerTotals.totalAmount, currency)],
          ['Total Paid', formatCurrency(customerTotals.paidAmount, currency)],
          ['Total Balance Due', formatCurrency(customerTotals.balanceDue, currency)],
          ['Total Profit', formatCurrency(customerTotals.profit, currency)],
        ] as Array<[string, string]>,
      };
    }

    if (report === 'vendors') {
      return {
        title: 'Vendor Report',
        subtitle: periodSubtitle,
        headers: ['Vendor', 'Bills', 'Net Purchases', 'Paid', 'Balance Due'],
        rows: vendorReport.map((r) => [
          r.name,
          r.docCount,
          formatCurrency(r.totalAmount, currency),
          formatCurrency(r.paidAmount, currency),
          formatCurrency(r.balanceDue, currency),
        ]),
        summary: [
          ['Total Purchases', formatCurrency(vendorTotals.totalAmount, currency)],
          ['Total Paid', formatCurrency(vendorTotals.paidAmount, currency)],
          ['Total Balance Due', formatCurrency(vendorTotals.balanceDue, currency)],
        ] as Array<[string, string]>,
      };
    }

    if (report === 'products') {
      return {
        title: 'Product Report',
        subtitle: periodSubtitle,
        headers: ['Product', 'Current Stock', 'Qty Purchased', 'Qty Sold', 'Profit Earned'],
        rows: filteredProductReport.map((r) => [
          r.product.name,
          r.product.trackInventory ? r.product.stockQty : 'Service',
          r.qtyPurchased,
          r.qtySold,
          formatCurrency(r.profitEarned, currency),
        ]),
        summary: [
          ['Total Qty Purchased', String(productTotals.qtyPurchased)],
          ['Total Qty Sold', String(productTotals.qtySold)],
          ['Total Profit Earned', formatCurrency(productTotals.profitEarned, currency)],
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
      subtitle: periodSubtitle,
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
    downloadReportPdf(p.title, p.subtitle, p.headers, p.rows, effectiveSettings, p.summary);
  };

  const handleExportExcel = () => {
    exportSheetToExcel(`Financial_Reports_${toDate || todayIso()}`, [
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
      {
        name: 'Customers',
        rows: customerReport.map((r) => ({
          Customer: r.name,
          'WhatsApp Number': r.phone,
          Email: r.email,
          Invoices: r.docCount,
          NetSales: r.totalAmount,
          Paid: r.paidAmount,
          BalanceDue: r.balanceDue,
          Profit: r.profit,
        })),
      },
      {
        name: 'Vendors',
        rows: vendorReport.map((r) => ({
          Vendor: r.name,
          'WhatsApp Number': r.phone,
          Email: r.email,
          Bills: r.docCount,
          NetPurchases: r.totalAmount,
          Paid: r.paidAmount,
          BalanceDue: r.balanceDue,
        })),
      },
      {
        name: 'Products',
        rows: productReport.map((r) => ({
          Product: r.product.name,
          CurrentStock: r.product.trackInventory ? r.product.stockQty : 'Service',
          QtyPurchased: r.qtyPurchased,
          PurchaseValue: r.purchaseValue,
          QtySold: r.qtySold,
          SalesValue: r.salesValue,
          ProfitEarned: r.profitEarned,
        })),
      },
    ]);
  };

  const handleWhatsAppReport = async () => {
    const p = buildActiveReportPayload();
    const pdf = generateReportPdf(p.title, p.subtitle, p.headers, p.rows, effectiveSettings, p.summary);
    const summaryText = p.summary.map(([k, v]) => `${k}: ${v}`).join('\n');
    const result = await sharePdfViaWhatsApp(
      pdf,
      `${p.title}_${toDate || todayIso()}`,
      `${businessName} — ${p.title} (${p.subtitle})\n${summaryText}`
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
        businessName,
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
            Live statements, customer &amp; vendor summaries, and product profitability · Export PDF, Excel, print, or share on WhatsApp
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
            { id: 'customers', label: 'Customers' },
            { id: 'vendors', label: 'Vendors' },
            { id: 'products', label: 'Products' },
            { id: 'audit', label: 'Audit Review' },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setReport(item.id as ReportTab)}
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
              <p className="text-xs text-slate-500 mt-0.5">{businessName} · As of {toDate}</p>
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
                <span>Total Liabilities &amp; Equity</span>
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
              {businessName} · {periodSubtitle}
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
                {businessName} · {periodSubtitle}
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

      {/* Customer Report */}
      {report === 'customers' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-8 space-y-5 print-surface">
          <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Customer Report</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {businessName} · {periodSubtitle}
              </p>
            </div>
            <div className="text-xs text-slate-600 sm:text-right">
              Customers: <span className="font-mono font-semibold text-slate-900">{customerReport.length}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-[11px] font-medium text-slate-500">Total Sales</p>
              <p className="text-sm font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                {formatCurrency(customerTotals.totalAmount, currency)}
              </p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-[11px] font-medium text-slate-500">Total Paid</p>
              <p className="text-sm font-mono font-semibold text-emerald-700 mt-0.5 tabular-nums">
                {formatCurrency(customerTotals.paidAmount, currency)}
              </p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-[11px] font-medium text-slate-500">Balance Due</p>
              <p className="text-sm font-mono font-semibold text-amber-700 mt-0.5 tabular-nums">
                {formatCurrency(customerTotals.balanceDue, currency)}
              </p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-[11px] font-medium text-slate-500">Total Profit</p>
              <p
                className={`text-sm font-mono font-semibold mt-0.5 tabular-nums ${
                  customerTotals.profit >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatCurrency(customerTotals.profit, currency)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-y border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-2.5 px-3">Customer</th>
                  <th className="py-2.5 px-3 text-right">Invoices</th>
                  <th className="py-2.5 px-3 text-right">Net Sales</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 px-3 text-right">Balance Due</th>
                  <th className="py-2.5 px-3 text-right">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customerReport.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-3 text-center text-slate-500">
                      No customer records found.
                    </td>
                  </tr>
                ) : (
                  customerReport.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <p className="font-medium text-slate-900">{row.name}</p>
                        {(row.phone || row.email) && (
                          <p className="text-[11px] text-slate-500">
                            {[row.phone, row.email].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {row.docCount}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatCurrency(row.totalAmount, currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                        {formatCurrency(row.paidAmount, currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(row.balanceDue, currency)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                          row.profit >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatCurrency(row.profit, currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {customerReport.length > 0 && (
                <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-sm">
                  <tr>
                    <td className="py-2.5 px-3 text-slate-900">Total</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {customerTotals.docCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(customerTotals.totalAmount, currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                      {formatCurrency(customerTotals.paidAmount, currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(customerTotals.balanceDue, currency)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                        customerTotals.profit >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(customerTotals.profit, currency)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* Vendor Report */}
      {report === 'vendors' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-8 space-y-5 print-surface">
          <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Vendor Report</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {businessName} · {periodSubtitle}
              </p>
            </div>
            <div className="text-xs text-slate-600 sm:text-right">
              Vendors: <span className="font-mono font-semibold text-slate-900">{vendorReport.length}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-[11px] font-medium text-slate-500">Total Purchases</p>
              <p className="text-sm font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                {formatCurrency(vendorTotals.totalAmount, currency)}
              </p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-[11px] font-medium text-slate-500">Total Paid</p>
              <p className="text-sm font-mono font-semibold text-emerald-700 mt-0.5 tabular-nums">
                {formatCurrency(vendorTotals.paidAmount, currency)}
              </p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <p className="text-[11px] font-medium text-slate-500">Balance Due</p>
              <p className="text-sm font-mono font-semibold text-amber-700 mt-0.5 tabular-nums">
                {formatCurrency(vendorTotals.balanceDue, currency)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-y border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-2.5 px-3">Vendor</th>
                  <th className="py-2.5 px-3 text-right">Bills</th>
                  <th className="py-2.5 px-3 text-right">Net Purchases</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 px-3 text-right">Balance Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {vendorReport.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-3 text-center text-slate-500">
                      No vendor records found.
                    </td>
                  </tr>
                ) : (
                  vendorReport.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <p className="font-medium text-slate-900">{row.name}</p>
                        {(row.phone || row.email) && (
                          <p className="text-[11px] text-slate-500">
                            {[row.phone, row.email].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {row.docCount}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatCurrency(row.totalAmount, currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                        {formatCurrency(row.paidAmount, currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(row.balanceDue, currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {vendorReport.length > 0 && (
                <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-sm">
                  <tr>
                    <td className="py-2.5 px-3 text-slate-900">Total</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {vendorTotals.docCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(vendorTotals.totalAmount, currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                      {formatCurrency(vendorTotals.paidAmount, currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(vendorTotals.balanceDue, currency)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* Product Report */}
      {report === 'products' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-8 space-y-5 print-surface">
          <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Product Report</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {businessName} · {periodSubtitle} · Click any product name to view item details
              </p>
            </div>
            <div className="text-xs text-slate-600 sm:text-right">
              Products: <span className="font-mono font-semibold text-slate-900">{filteredProductReport.length}</span>
            </div>
          </div>

          <div className="relative max-w-sm no-print">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Search product name..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-y border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-2.5 px-3">Product Name</th>
                  <th className="py-2.5 px-3 text-right">Stock on Hand</th>
                  <th className="py-2.5 px-3 text-right">Qty Purchased</th>
                  <th className="py-2.5 px-3 text-right">Qty Sold</th>
                  <th className="py-2.5 px-3 text-right">Profit Earned</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProductReport.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-3 text-center text-slate-500">
                      No products found.
                    </td>
                  </tr>
                ) : (
                  filteredProductReport.map((row) => (
                    <tr key={row.product.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => setSelectedProductId(row.product.id)}
                          className="font-medium text-teal-700 hover:text-teal-900 hover:underline text-left"
                        >
                          {row.product.name}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {row.product.trackInventory ? row.product.stockQty : 'Service'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                        {row.qtyPurchased}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                        {row.qtySold}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                          row.profitEarned >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatCurrency(row.profitEarned, currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {filteredProductReport.length > 0 && (
                <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-sm">
                  <tr>
                    <td className="py-2.5 px-3 text-slate-900">Total</td>
                    <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {productTotals.qtyPurchased}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {productTotals.qtySold}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                        productTotals.profitEarned >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(productTotals.profitEarned, currency)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* Selected Product Detail Modal */}
      {selectedProductReport && (
        <div className="fixed inset-0 z-50 bg-white sm:bg-slate-900/40 flex items-stretch sm:items-center justify-center p-0 sm:p-4 overflow-y-auto no-print">
          <div className="bg-white border-0 sm:border sm:border-slate-200 rounded-none sm:rounded-xl w-full max-w-2xl min-h-[100dvh] sm:min-h-0 p-4 sm:p-6 space-y-5 sm:max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-teal-700 uppercase tracking-wide">Product Summary</p>
                <h3 className="text-lg font-semibold text-slate-900 mt-0.5 break-words">
                  {selectedProductReport.product.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {businessName} · {periodSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProductId(null)}
                className="text-slate-400 hover:text-slate-700 p-1 shrink-0"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-xs font-medium text-slate-500">Total Qty Purchased</p>
                <p className="text-2xl font-mono font-semibold text-slate-900 mt-1 tabular-nums">
                  {selectedProductReport.qtyPurchased}
                </p>
                <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                  {formatCurrency(selectedProductReport.purchaseValue, currency)}
                </p>
              </div>
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-xs font-medium text-slate-500">Total Qty Sold</p>
                <p className="text-2xl font-mono font-semibold text-slate-900 mt-1 tabular-nums">
                  {selectedProductReport.qtySold}
                </p>
                <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                  {formatCurrency(selectedProductReport.salesValue, currency)}
                </p>
              </div>
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-xs font-medium text-slate-500">Total Profit Earned</p>
                <p
                  className={`text-2xl font-mono font-semibold mt-1 tabular-nums ${
                    selectedProductReport.profitEarned >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {formatCurrency(selectedProductReport.profitEarned, currency)}
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Stock on hand:{' '}
                  <span className="font-mono font-medium text-slate-700">
                    {selectedProductReport.product.trackInventory
                      ? selectedProductReport.product.stockQty
                      : 'Service'}
                  </span>
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                Transactions in Selected Period ({selectedProductReport.activity.length})
              </h4>
              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Document</th>
                      <th className="py-2 px-3">Party</th>
                      <th className="py-2 px-3 text-right">Qty</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                      <th className="py-2 px-3 text-right">Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedProductReport.activity.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 px-3 text-center text-slate-500">
                          No purchases or sales recorded for this item in the selected period.
                        </td>
                      </tr>
                    ) : (
                      selectedProductReport.activity.map((entry, idx) => (
                        <tr key={`${entry.docId}-${idx}`}>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {entry.issueDate}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span className="font-mono font-medium text-slate-900">{entry.docNumber}</span>
                            <span className="block text-[10px] text-slate-500">
                              {docTypeLabel(entry.docType)}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-slate-700">{entry.contactName}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900">
                            {entry.quantity}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900">
                            {formatCurrency(entry.amount, currency)}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono tabular-nums font-medium ${
                              entry.docType === 'bill' || entry.docType === 'purchase_return'
                                ? 'text-slate-400'
                                : entry.profit >= 0
                                ? 'text-emerald-700'
                                : 'text-red-700'
                            }`}
                          >
                            {entry.docType === 'bill' || entry.docType === 'purchase_return'
                              ? '—'
                              : formatCurrency(entry.profit, currency)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedProductId(null)}
                className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* High-Thinking Audit Review */}
      {report === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-start gap-3">
            <BrainCircuit className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Deep-Thinking Audit &amp; Reconciliation Review</h2>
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

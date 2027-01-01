import {
  FileDown,
  MessageCircle,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import {
  calculateDocumentTotals,
  computeDocProfit,
  docTypeLabel,
  formatCurrency,
  todayIso,
  type LineItemInput,
} from '../lib/accountingEngine';
import {
  buildWhatsAppDocMessage,
  downloadTradeDocPdf,
  generateTradeDocPdf,
  sharePdfViaWhatsApp,
} from '../lib/exportUtils';
import { ProductAutocomplete } from './ProductAutocomplete';
import type { DocType, PaymentMethod, PaymentTerms, Product, TradeDocument } from '../types/accounting';

function paymentTermsLabel(terms?: PaymentTerms): string {
  if (terms === 'cash') return 'Cash';
  if (terms === 'partial') return 'Partially Paid';
  if (terms === 'unpaid') return 'Unpaid';
  return '—';
}

interface Props {
  mode: 'sales' | 'purchases';
}

const DEFAULT_CUSTOMER_ID = 'cnt-default-customer';
const DEFAULT_CUSTOMER_NAME = 'New Customer';
const DEFAULT_VENDOR_ID = 'cnt-default-vendor';
const DEFAULT_VENDOR_NAME = 'New Company';

export function DocumentsView({ mode }: Props) {
  const {
    data,
    permissions,
    pushToast,
    createTradeDocument,
    convertQuotationToInvoice,
    recordPayment,
    voidTradeDocument,
  } = useLedger();
  const currency = data.settings.currency || 'PKR';
  const defaultContactId = mode === 'sales' ? DEFAULT_CUSTOMER_ID : DEFAULT_VENDOR_ID;
  const defaultContactName = mode === 'sales' ? DEFAULT_CUSTOMER_NAME : DEFAULT_VENDOR_NAME;

  const allowedTypes: DocType[] =
    mode === 'sales' ? ['invoice', 'quotation', 'sales_return'] : ['bill', 'purchase_return'];
  const canCreate = mode === 'sales' ? permissions.canCreateSalesDocs : permissions.canCreatePurchaseDocs;

  const [typeFilter, setTypeFilter] = useState<'all' | DocType>('all');
  const [creating, setCreating] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<TradeDocument | null>(null);
  const [payDoc, setPayDoc] = useState<TradeDocument | null>(null);
  const [shareNote, setShareNote] = useState('');

  // Builder state
  const [docType, setDocType] = useState<DocType>(allowedTypes[0]);
  const [contactId, setContactId] = useState('');
  const [issueDate, setIssueDate] = useState(todayIso());
  const [paymentTerms, setPaymentTerms] = useState<PaymentTerms>('cash');
  const [initialPaidAmount, setInitialPaidAmount] = useState('');
  const [initialPayMethod, setInitialPayMethod] = useState<PaymentMethod>('cash');
  const [initialPayAccountId, setInitialPayAccountId] = useState('acc-1010');
  const [lines, setLines] = useState<LineItemInput[]>([]);

  // Payment modal state
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('bank');
  const [payDate, setPayDate] = useState(todayIso());
  const [payAccountId, setPayAccountId] = useState('acc-1020');
  const [payRef, setPayRef] = useState('');

  const docs = useMemo(() => {
    return data.documents
      .filter((d) => allowedTypes.includes(d.docType) && (typeFilter === 'all' || d.docType === typeFilter))
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.docNumber.localeCompare(a.docNumber));
  }, [data.documents, mode, typeFilter]);

  const contactsForMode = useMemo(
    () =>
      data.contacts.filter((c) =>
        mode === 'sales' ? c.type === 'customer' || c.type === 'both' : c.type === 'supplier' || c.type === 'both'
      ),
    [data.contacts, mode]
  );

  const computedTotals = useMemo(
    () => calculateDocumentTotals(lines, false),
    [lines]
  );

  const cashAccounts = data.accounts.filter(
    (a) => a.type === 'asset' && (a.subType.toLowerCase().includes('cash') || a.subType.toLowerCase().includes('bank'))
  );

  const openBuilder = (initialType: DocType = allowedTypes[0]) => {
    setDocType(initialType);
    setContactId(defaultContactId);
    setIssueDate(todayIso());
    setPaymentTerms('cash');
    setInitialPaidAmount('');
    setInitialPayMethod('cash');
    const defaultCashAcc =
      cashAccounts.find((a) => a.code === '1010' || a.id === 'acc-1010')?.id ||
      cashAccounts[0]?.id ||
      'acc-1010';
    setInitialPayAccountId(defaultCashAcc);
    // Start invoice/document form empty with no product added
    setLines([]);
    setCreating(true);
  };

  const createEmptyLine = (): LineItemInput => ({
    description: '',
    quantity: 1,
    unitPrice: 0,
    costPrice: 0,
    discountPercent: 0,
  });

  const isLineFilled = (line: LineItemInput) =>
    line.description.trim().length > 0 &&
    (Number(line.unitPrice) > 0 || Boolean(line.productId));

  const updateLine = (idx: number, patch: Partial<LineItemInput>) => {
    setLines((prev) => {
      const next = prev.map((l, i) => (i === idx ? { ...l, ...patch } : l));
      if (idx === next.length - 1 && isLineFilled(next[idx])) {
        next.push(createEmptyLine());
      }
      return next;
    });
  };

  const selectProductObjectForLine = (idx: number, p: Product) => {
    updateLine(idx, {
      productId: p.id,
      description: p.name,
      unitPrice: mode === 'sales' ? p.salePrice : p.costPrice,
      costPrice: p.costPrice,
      discountPercent: Math.min(100, Math.max(0, p.discountPercent ?? 0)),
    });
  };

  const validLinesCount = computedTotals.lineItems.filter(
    (l) => l.description.trim() && l.quantity > 0
  ).length;
  const parsedPartialAmt = Math.max(0, Number(initialPaidAmount) || 0);
  const partialInvalid =
    docType !== 'quotation' &&
    paymentTerms === 'partial' &&
    (parsedPartialAmt <= 0 || parsedPartialAmt >= computedTotals.totalAmount);

  const profitabilityWarnings = useMemo(() => {
    if (mode !== 'sales') return { belowCost: [] as string[], discountLoss: [] as string[], totalLoss: false };
    const belowCost: string[] = [];
    const discountLoss: string[] = [];
    computedTotals.lineItems.forEach((calc, idx) => {
      const raw = lines[idx];
      if (!raw || !raw.description.trim()) return;
      const purchase = Number(calc.costPrice) || 0;
      if (purchase <= 0) return;
      if (calc.unitPrice < purchase) {
        belowCost.push(raw.description.trim());
      } else if ((calc.lineProfit ?? 0) < 0) {
        discountLoss.push(raw.description.trim());
      }
    });
    return { belowCost, discountLoss, totalLoss: computedTotals.totalProfit < 0 };
  }, [mode, computedTotals, lines]);

  const handleSubmitDoc = (e: React.FormEvent) => {
    e.preventDefault();
    const matchedContact = contactsForMode.find((c) => c.id === contactId);
    const resolvedContact = matchedContact
      ? { id: matchedContact.id, name: matchedContact.name, phone: matchedContact.phone }
      : { id: defaultContactId, name: defaultContactName, phone: '' };
    const validLines = computedTotals.lineItems.filter((l) => l.description.trim() && l.quantity > 0);
    if (validLines.length === 0) return;

    if (mode === 'sales') {
      if (profitabilityWarnings.belowCost.length > 0) {
        pushToast(
          'warning',
          `Warning: Sale price is lower than purchase price for ${profitabilityWarnings.belowCost.join(', ')}.`
        );
      } else if (profitabilityWarnings.discountLoss.length > 0 || profitabilityWarnings.totalLoss) {
        pushToast(
          'warning',
          'Warning: Applied discount results in a loss on this invoice.'
        );
      }
    }

    const isQuotation = docType === 'quotation';
    let initialPayment:
      | { amount: number; method: PaymentMethod; accountId: string; reference?: string }
      | undefined;
    if (!isQuotation && paymentTerms === 'cash' && computedTotals.totalAmount > 0) {
      initialPayment = {
        amount: computedTotals.totalAmount,
        method: initialPayMethod,
        accountId: initialPayAccountId,
        reference: 'Cash payment',
      };
    } else if (!isQuotation && paymentTerms === 'partial' && parsedPartialAmt > 0) {
      initialPayment = {
        amount: parsedPartialAmt,
        method: initialPayMethod,
        accountId: initialPayAccountId,
        reference: 'Partial payment',
      };
    }

    const created = createTradeDocument(
      {
        docType,
        status: 'sent',
        contactId: resolvedContact.id,
        contactName: resolvedContact.name,
        contactPhone: resolvedContact.phone,
        issueDate,
        dueDate: issueDate,
        taxInclusive: false,
        subtotal: computedTotals.subtotal,
        taxTotal: 0,
        discountTotal: computedTotals.discountTotal,
        totalAmount: computedTotals.totalAmount,
        totalProfit: computedTotals.totalProfit,
        amountPaid: 0,
        paymentTerms: isQuotation ? undefined : paymentTerms,
        notes: '',
        lineItems: validLines,
      },
      initialPayment
    );
    if (created) {
      setCreating(false);
      setPreviewDoc(created);
    }
  };

  const openPayModal = (doc: TradeDocument) => {
    const due = Math.max(0, doc.totalAmount - doc.amountPaid);
    setPayDoc(doc);
    setPayAmount(due.toFixed(2));
    setPayDate(todayIso());
    setPayRef('');
    setPayAccountId('acc-1020');
  };

  const handleSubmitPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payDoc) return;
    recordPayment({
      docId: payDoc.id,
      amount: Number(payAmount) || 0,
      method: payMethod,
      paymentDate: payDate,
      accountId: payAccountId,
      reference: payRef,
    });
    setPayDoc(null);
  };

  const handleWhatsAppShare = async (doc: TradeDocument) => {
    const pdf = generateTradeDocPdf(doc, data.settings);
    const msg = buildWhatsAppDocMessage(doc, data.settings);
    const result = await sharePdfViaWhatsApp(pdf, doc.docNumber, msg, doc.contactPhone);
    setShareNote(
      result === 'native_share'
        ? `Opened native share sheet with ${doc.docNumber}.pdf.`
        : `Downloaded ${doc.docNumber}.pdf and launched WhatsApp message link.`
    );
    setTimeout(() => setShareNote(''), 5000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {mode === 'sales' ? 'Sales & Invoicing' : 'Purchases & Bills'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {mode === 'sales'
              ? 'Quotations, invoices with live profit tracking, customer receipts, and sales returns'
              : 'Supplier bills, payments made, and purchase returns'}
          </p>
        </div>
        {canCreate && (
          <div className="flex items-center gap-2 flex-wrap">
            {mode === 'sales' && (
              <button
                onClick={() => openBuilder('quotation')}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                New Quotation
              </button>
            )}
            <button
              onClick={() => openBuilder(mode === 'sales' ? 'invoice' : 'bill')}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {mode === 'sales' ? 'New Invoice' : 'New Bill'}
            </button>
          </div>
        )}
      </div>

      {shareNote && (
        <div className="no-print px-4 py-2.5 text-sm bg-teal-50 text-teal-900 border border-teal-200 rounded-lg">
          {shareNote}
        </div>
      )}

      {/* Segmented filter tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit max-w-full overflow-x-auto no-print">
        <button
          onClick={() => setTypeFilter('all')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
            typeFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          All
        </button>
        {allowedTypes.map((t) => (
          <button
            key={t}
            onClick={() => setTypeFilter(t)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              typeFilter === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {docTypeLabel(t)}s
          </button>
        ))}
      </div>

      {/* Documents list: mobile cards + desktop table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
        <div className="sm:hidden divide-y divide-slate-100">
          {docs.length === 0 ? (
            <p className="py-10 px-4 text-center text-sm text-slate-500">
              No documents found for this filter.
            </p>
          ) : (
            docs.map((doc) => {
              const balance = Math.max(0, doc.totalAmount - doc.amountPaid);
              const profit = doc.totalProfit ?? computeDocProfit(doc, data.products);
              const canPay =
                doc.docType !== 'quotation' &&
                doc.status !== 'void' &&
                balance > 0.01 &&
                (mode === 'sales' ? permissions.canRecordReceivedPayments : permissions.canRecordPaidPayments);
              return (
                <div key={doc.id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        onClick={() => setPreviewDoc(doc)}
                        className="font-mono text-sm font-semibold text-slate-900 hover:text-teal-700"
                      >
                        {doc.docNumber}
                      </button>
                      <p className="text-xs text-slate-600 truncate">{doc.contactName}</p>
                    </div>
                    <span
                      className={`text-xs font-medium capitalize shrink-0 ${
                        doc.status === 'paid' || doc.status === 'converted'
                          ? 'text-emerald-700'
                          : doc.status === 'partial'
                          ? 'text-amber-700'
                          : doc.status === 'void'
                          ? 'text-red-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {doc.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span>{docTypeLabel(doc.docType)} · {doc.issueDate}</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatCurrency(doc.totalAmount, currency)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                    <span className="text-slate-500">
                      {doc.docType === 'quotation'
                        ? doc.issueDate
                        : `Bal: ${formatCurrency(balance, currency)}`}
                    </span>
                    {mode === 'sales' && (
                      <span
                        className={`font-mono tabular-nums font-medium ${
                          profit >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        Profit: {formatCurrency(profit, currency)}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                    <button onClick={() => setPreviewDoc(doc)} className="font-medium text-slate-700">
                      View
                    </button>
                    {doc.docType === 'quotation' && doc.status !== 'converted' && canCreate && (
                      <button onClick={() => convertQuotationToInvoice(doc.id)} className="font-medium text-teal-700">
                        Convert
                      </button>
                    )}
                    {canPay && (
                      <button onClick={() => openPayModal(doc)} className="font-medium text-teal-700">
                        Pay
                      </button>
                    )}
                    <button onClick={() => handleWhatsAppShare(doc)} className="font-medium text-emerald-700">
                      WhatsApp
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="py-2.5 px-5">Number</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">{mode === 'sales' ? 'Customer' : 'Supplier'}</th>
                <th className="py-2.5 px-4">Issue Date</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Total</th>
                {mode === 'sales' && <th className="py-2.5 px-4 text-right">Profit</th>}
                <th className="py-2.5 px-4 text-right">Balance</th>
                <th className="py-2.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {docs.length === 0 ? (
                <tr>
                  <td colSpan={mode === 'sales' ? 9 : 8} className="py-10 px-5 text-center text-slate-500">
                    No documents found for this filter.
                  </td>
                </tr>
              ) : (
                docs.map((doc) => {
                  const balance = Math.max(0, doc.totalAmount - doc.amountPaid);
                  const profit = doc.totalProfit ?? computeDocProfit(doc, data.products);
                  const canPay =
                    doc.docType !== 'quotation' &&
                    doc.status !== 'void' &&
                    balance > 0.01 &&
                    (mode === 'sales' ? permissions.canRecordReceivedPayments : permissions.canRecordPaidPayments);
                  return (
                    <tr key={doc.id} className="hover:bg-slate-50">
                      <td className="py-3 px-5 font-mono tabular-nums font-medium text-slate-900">
                        <button onClick={() => setPreviewDoc(doc)} className="hover:text-teal-700 hover:underline">
                          {doc.docNumber}
                        </button>
                        {doc.isProvisional && (
                          <span className="block text-[11px] font-sans text-amber-700">Provisional offline</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {docTypeLabel(doc.docType)}
                      </td>
                      <td className="py-3 px-4 text-slate-900">{doc.contactName}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500">
                        {doc.issueDate}
                      </td>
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
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatCurrency(doc.totalAmount, currency)}
                      </td>
                      {mode === 'sales' && (
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                            profit >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {formatCurrency(profit, currency)}
                        </td>
                      )}
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {doc.docType === 'quotation' ? '—' : formatCurrency(balance, currency)}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap space-x-3">
                        <button
                          onClick={() => setPreviewDoc(doc)}
                          className="text-xs font-medium text-slate-700 hover:text-slate-900"
                        >
                          View
                        </button>
                        {doc.docType === 'quotation' && doc.status !== 'converted' && canCreate && (
                          <button
                            onClick={() => convertQuotationToInvoice(doc.id)}
                            className="text-xs font-medium text-teal-700 hover:text-teal-800"
                          >
                            Convert
                          </button>
                        )}
                        {canPay && (
                          <button
                            onClick={() => openPayModal(doc)}
                            className="text-xs font-medium text-teal-700 hover:text-teal-800"
                          >
                            Pay
                          </button>
                        )}
                        <button
                          onClick={() => handleWhatsAppShare(doc)}
                          className="text-xs font-medium text-emerald-700 hover:text-emerald-800"
                          title="Share PDF via WhatsApp"
                        >
                          WhatsApp
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Document Builder Modal */}
      {creating && (
        <div className="fixed inset-0 z-50 bg-white sm:bg-slate-900/40 flex items-stretch sm:items-center justify-center p-0 sm:p-4 no-print overflow-y-auto">
          <form onSubmit={handleSubmitDoc} className="bg-white border-0 sm:border sm:border-slate-200 rounded-none sm:rounded-xl w-full max-w-4xl min-h-[100dvh] sm:min-h-0 p-2 sm:p-6 space-y-3.5 sm:space-y-5 sm:my-8 sm:max-h-[90vh] overflow-y-auto overflow-x-hidden">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 sm:border-0 sm:pb-0 sticky top-0 bg-white z-10 -mx-2 px-2 pt-1 sm:static sm:mx-0 sm:px-0 sm:pt-0">
              <h2 className="text-lg font-semibold text-slate-900 truncate">Create {docTypeLabel(docType)}</h2>
              <button type="button" onClick={() => setCreating(false)} className="text-slate-500 hover:text-slate-900 p-1 shrink-0" aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Document Type</label>
                <select value={docType} onChange={(e) => setDocType(e.target.value as DocType)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                  {allowedTypes.map((t) => (
                    <option key={t} value={t}>{docTypeLabel(t)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {mode === 'sales' ? 'Customer' : 'Vendor'}
                </label>
                <select value={contactId} onChange={(e) => setContactId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                  <option value={defaultContactId}>{defaultContactName}</option>
                  {contactsForMode.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Issue Date</label>
                <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" />
              </div>
            </div>

            {docType !== 'quotation' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Terms of Payment</label>
                  <select
                    value={paymentTerms}
                    onChange={(e) => {
                      const next = e.target.value as PaymentTerms;
                      setPaymentTerms(next);
                      if (next !== 'partial') setInitialPaidAmount('');
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="cash">Cash</option>
                    <option value="partial">Partially Paid</option>
                    <option value="unpaid">Unpaid</option>
                  </select>
                </div>

                {paymentTerms === 'partial' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Amount Paid <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={computedTotals.totalAmount > 0 ? computedTotals.totalAmount - 0.01 : undefined}
                      required
                      value={initialPaidAmount}
                      onChange={(e) => setInitialPaidAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
                    />
                  </div>
                )}

                {paymentTerms !== 'unpaid' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Payment Account</label>
                    <select
                      value={initialPayAccountId}
                      onChange={(e) => setInitialPayAccountId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {cashAccounts.map((a) => (
                        <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            {/* Mobile single-line receipt-style grid table (no horizontal scroll) + desktop table */}
            <div className="border border-slate-300 sm:border-slate-200 rounded sm:rounded-lg overflow-hidden">
              <div className="sm:hidden">
                <table className="w-full table-fixed border-collapse text-[10px]">
                  <colgroup>
                    {mode === 'sales' ? (
                      <>
                        <col style={{ width: '32%' }} />
                        <col style={{ width: '14%' }} />
                        <col style={{ width: '9%' }} />
                        <col style={{ width: '9%' }} />
                        <col style={{ width: '17%' }} />
                        <col style={{ width: '14%' }} />
                        <col style={{ width: '5%' }} />
                      </>
                    ) : (
                      <>
                        <col style={{ width: '36%' }} />
                        <col style={{ width: '16%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '22%' }} />
                        <col style={{ width: '6%' }} />
                      </>
                    )}
                  </colgroup>
                  <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-300">
                    <tr>
                      <th className="py-1.5 px-1 text-left border-r border-slate-300 truncate">Name</th>
                      <th className="py-1.5 px-1 text-right border-r border-slate-300 truncate">
                        {mode === 'sales' ? 'STP' : 'Cost'}
                      </th>
                      <th className="py-1.5 px-0.5 text-right border-r border-slate-300 truncate">Qty</th>
                      <th className="py-1.5 px-0.5 text-right border-r border-slate-300 truncate">Disc</th>
                      <th className="py-1.5 px-1 text-right border-r border-slate-300 truncate">
                        Net
                      </th>
                      {mode === 'sales' && (
                        <th className="py-1.5 px-1 text-right border-r border-slate-300 truncate">Prft</th>
                      )}
                      <th className="py-1.5 px-0 text-center" aria-label="Remove"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, idx) => {
                      const calc = computedTotals.lineItems[idx];
                      const lineProfit = calc?.lineProfit ?? 0;
                      return (
                        <tr key={idx} className="border-b border-slate-300 bg-white">
                          <td className="p-0 border-r border-slate-300 align-middle">
                            <ProductAutocomplete
                              compact
                              value={line.description}
                              products={data.products}
                              mode={mode}
                              currency={currency}
                              placeholder="Product…"
                              onTextChange={(text) =>
                                updateLine(idx, {
                                  description: text,
                                  productId:
                                    line.productId &&
                                    data.products.find((p) => p.id === line.productId)?.name === text
                                      ? line.productId
                                      : undefined,
                                })
                              }
                              onSelectProduct={(product) => selectProductObjectForLine(idx, product)}
                            />
                          </td>
                          <td className="p-0 border-r border-slate-300 align-middle">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={line.unitPrice}
                              onChange={(e) =>
                                updateLine(idx, {
                                  unitPrice: Number(e.target.value),
                                  ...(mode === 'purchases' ? { costPrice: Number(e.target.value) } : {}),
                                })
                              }
                              className="compact-num-input w-full min-w-0 px-0.5 py-1.5 text-[10px] text-right font-mono tabular-nums bg-transparent border-0 rounded-none focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                            />
                          </td>
                          <td className="p-0 border-r border-slate-300 align-middle">
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={line.quantity}
                              onChange={(e) => updateLine(idx, { quantity: Number(e.target.value) })}
                              className="compact-num-input w-full min-w-0 px-0.5 py-1.5 text-[10px] text-right font-mono tabular-nums bg-transparent border-0 rounded-none focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                            />
                          </td>
                          <td className="p-0 border-r border-slate-300 align-middle">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              value={line.discountPercent ?? 0}
                              onChange={(e) =>
                                updateLine(idx, {
                                  discountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                                })
                              }
                              className="compact-num-input w-full min-w-0 px-0.5 py-1.5 text-[10px] text-right font-mono tabular-nums bg-transparent border-0 rounded-none focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                            />
                          </td>
                          <td className="px-0.5 py-1.5 border-r border-slate-300 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap overflow-hidden align-middle">
                            {formatCurrency(calc?.lineTotal || 0, currency)}
                          </td>
                          {mode === 'sales' && (
                            <td
                              className={`px-0.5 py-1.5 border-r border-slate-300 text-right font-mono tabular-nums font-medium whitespace-nowrap overflow-hidden align-middle ${
                                lineProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {formatCurrency(lineProfit, currency)}
                            </td>
                          )}
                          <td className="p-0 text-center align-middle">
                            <button
                              type="button"
                              onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-slate-400 hover:text-red-600 w-full h-full py-1.5 inline-flex items-center justify-center"
                              title="Remove row"
                              aria-label="Remove row"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50/70">
                      <td colSpan={mode === 'sales' ? 7 : 6} className="px-2 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setLines((prev) => [...prev, createEmptyLine()])}
                            className="text-[11px] font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add Product
                          </button>
                          <span className="text-[10px] font-mono tabular-nums text-slate-600">
                            Items: {validLinesCount}
                          </span>
                        </div>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 text-left">Product</th>
                      <th className="py-2.5 px-2 text-right w-20">Qty</th>
                      <th className="py-2.5 px-2 text-right w-28">
                        {mode === 'sales' ? 'Sales Price' : 'Purchase Price'}
                      </th>
                      <th className="py-2.5 px-2 text-right w-20">Disc%</th>
                      <th className="py-2.5 px-3 text-right w-28">Line Total</th>
                      {mode === 'sales' && (
                        <th className="py-2.5 px-3 text-right w-28">Profit</th>
                      )}
                      <th className="py-2.5 px-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lines.length > 0 &&
                      lines.map((line, idx) => {
                        const calc = computedTotals.lineItems[idx];
                        const lineProfit = calc?.lineProfit ?? 0;
                        return (
                          <tr key={idx}>
                            <td className="p-2 min-w-[200px] align-top">
                              <ProductAutocomplete
                                value={line.description}
                                products={data.products}
                                mode={mode}
                                currency={currency}
                                placeholder="Type product name…"
                                onTextChange={(text) =>
                                  updateLine(idx, {
                                    description: text,
                                    productId:
                                      line.productId &&
                                      data.products.find((p) => p.id === line.productId)?.name === text
                                        ? line.productId
                                        : undefined,
                                  })
                                }
                                onSelectProduct={(product) => selectProductObjectForLine(idx, product)}
                              />
                            </td>
                            <td className="p-2 align-top">
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={line.quantity}
                                onChange={(e) => updateLine(idx, { quantity: Number(e.target.value) })}
                                className="w-full px-2 py-1.5 border border-slate-200 rounded text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="p-2 align-top">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={line.unitPrice}
                                onChange={(e) =>
                                  updateLine(idx, {
                                    unitPrice: Number(e.target.value),
                                    ...(mode === 'purchases' ? { costPrice: Number(e.target.value) } : {}),
                                  })
                                }
                                className="w-full px-2 py-1.5 border border-slate-200 rounded text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="p-2 align-top">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.01"
                                value={line.discountPercent ?? 0}
                                onChange={(e) =>
                                  updateLine(idx, {
                                    discountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-full px-2 py-1.5 border border-slate-200 rounded text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="p-3 align-top text-right font-mono tabular-nums font-medium text-slate-900">
                              {formatCurrency(calc?.lineTotal || 0, currency)}
                            </td>
                            {mode === 'sales' && (
                              <td
                                className={`p-3 align-top text-right font-mono tabular-nums font-medium ${
                                  lineProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {formatCurrency(lineProfit, currency)}
                              </td>
                            )}
                            <td className="p-2 align-top text-center">
                              <button
                                type="button"
                                onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                                className="text-slate-400 hover:text-red-600 p-1"
                                title="Remove row"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                  <tfoot className="bg-slate-50/50 border-t border-slate-100">
                    <tr>
                      <td colSpan={mode === 'sales' ? 7 : 6} className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => setLines((prev) => [...prev, createEmptyLine()])}
                          className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Product
                        </button>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-200">
              <div className="w-full sm:w-80 space-y-1.5 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">{formatCurrency(computedTotals.subtotal + computedTotals.discountTotal, currency)}</span>
                </div>
                {computedTotals.discountTotal > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Discounts</span>
                    <span className="font-mono tabular-nums">-{formatCurrency(computedTotals.discountTotal, currency)}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-semibold text-slate-900 pt-2 border-t border-slate-200">
                  <span>Total Amount</span>
                  <span className="font-mono tabular-nums">{formatCurrency(computedTotals.totalAmount, currency)}</span>
                </div>
                {mode === 'sales' && (
                  <div className="flex justify-between text-sm font-semibold pt-1">
                    <span className="text-slate-700">Invoice Profit</span>
                    <span
                      className={`font-mono tabular-nums ${
                        computedTotals.totalProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(computedTotals.totalProfit, currency)}
                    </span>
                  </div>
                )}
                {docType !== 'quotation' && (
                  <div className="flex justify-between text-xs text-slate-600 pt-1 border-t border-slate-100">
                    <span>Balance Due ({paymentTermsLabel(paymentTerms)})</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(
                        paymentTerms === 'cash'
                          ? 0
                          : paymentTerms === 'partial'
                          ? Math.max(0, computedTotals.totalAmount - parsedPartialAmt)
                          : computedTotals.totalAmount,
                        currency
                      )}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {mode === 'sales' &&
              (profitabilityWarnings.belowCost.length > 0 ||
                profitabilityWarnings.discountLoss.length > 0 ||
                profitabilityWarnings.totalLoss) && (
                <div className="px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 space-y-1">
                  {profitabilityWarnings.belowCost.length > 0 && (
                    <p className="font-medium">
                      Warning: Sale price is lower than purchase price for:{' '}
                      {profitabilityWarnings.belowCost.join(', ')}.
                    </p>
                  )}
                  {profitabilityWarnings.discountLoss.length > 0 && (
                    <p className="font-medium">
                      Warning: Applied discount results in a loss on:{' '}
                      {profitabilityWarnings.discountLoss.join(', ')}.
                    </p>
                  )}
                  {profitabilityWarnings.totalLoss && (
                    <p>
                      Overall invoice profit is negative ({formatCurrency(computedTotals.totalProfit, currency)}).
                    </p>
                  )}
                </div>
              )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreating(false)} className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50">
                Cancel
              </button>
              <button
                type="submit"
                disabled={validLinesCount === 0 || partialInvalid}
                className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
              >
                Save & Post Ledger
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Preview & Share Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-white sm:bg-slate-900/40 flex items-stretch sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <div className="bg-white border-0 sm:border sm:border-slate-200 rounded-none sm:rounded-xl w-full max-w-3xl min-h-[100dvh] sm:min-h-0 p-2.5 sm:p-8 space-y-4 sm:space-y-6 sm:my-6 print-surface overflow-x-hidden">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200 no-print sticky top-0 bg-white z-10 -mx-2.5 px-2.5 pt-1 sm:static sm:mx-0 sm:px-0 sm:pt-0">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => downloadTradeDocPdf(previewDoc, data.settings)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Download PDF
                </button>
                <button
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print A4
                </button>
                <button
                  onClick={() => handleWhatsAppShare(previewDoc)}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 inline-flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Share PDF on WhatsApp
                </button>
                {permissions.canVoidDocuments && previewDoc.status !== 'void' && previewDoc.docType !== 'quotation' && (
                  <button
                    onClick={() => {
                      voidTradeDocument(previewDoc.id);
                      setPreviewDoc(null);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50"
                  >
                    Void
                  </button>
                )}
              </div>
              <button onClick={() => setPreviewDoc(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row justify-between items-start gap-4 sm:gap-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900">{data.settings.businessName}</h2>
                <p className="text-xs text-slate-500 mt-1">{data.settings.address}</p>
                <p className="text-xs text-slate-500">{data.settings.phone} · {data.settings.email}</p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs font-semibold text-teal-700 uppercase tracking-wide">{docTypeLabel(previewDoc.docType)}</p>
                <p className="text-lg font-mono font-semibold text-slate-900 mt-0.5">{previewDoc.docNumber}</p>
                {previewDoc.provisionalNumber && (
                  <p className="text-xs text-slate-500">Reconciled from {previewDoc.provisionalNumber}</p>
                )}
                <p className="text-xs text-slate-500 mt-1">Issued {previewDoc.issueDate}</p>
                {previewDoc.paymentTerms && (
                  <p className="text-xs font-medium text-slate-700 mt-0.5">
                    Terms: {paymentTermsLabel(previewDoc.paymentTerms)}
                  </p>
                )}
              </div>
            </div>

            <div className="py-3 border-y border-slate-100 text-sm">
              <p className="text-xs text-slate-500">{previewDoc.docType === 'bill' ? 'Vendor' : 'Bill To'}</p>
              <p className="font-medium text-slate-900 mt-0.5">{previewDoc.contactName}</p>
              {previewDoc.contactPhone && <p className="text-xs text-slate-500">{previewDoc.contactPhone}</p>}
            </div>

            {/* Mobile single-line receipt-style grid table (screen only) */}
            {(() => {
              const isSales = previewDoc.docType === 'invoice' || previewDoc.docType === 'quotation';
              return (
                <div className="sm:hidden no-print border border-slate-300">
                  <table className="w-full table-fixed border-collapse text-[10px]">
                    <colgroup>
                      {isSales ? (
                        <>
                          <col style={{ width: '31%' }} />
                          <col style={{ width: '15%' }} />
                          <col style={{ width: '10%' }} />
                          <col style={{ width: '9%' }} />
                          <col style={{ width: '19%' }} />
                          <col style={{ width: '16%' }} />
                        </>
                      ) : (
                        <>
                          <col style={{ width: '37%' }} />
                          <col style={{ width: '17%' }} />
                          <col style={{ width: '11%' }} />
                          <col style={{ width: '11%' }} />
                          <col style={{ width: '24%' }} />
                        </>
                      )}
                    </colgroup>
                    <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-300">
                      <tr>
                        <th className="py-1.5 px-1 text-left border-r border-slate-300 truncate">Name</th>
                        <th className="py-1.5 px-1 text-right border-r border-slate-300 truncate">
                          {isSales ? 'STP' : 'Cost'}
                        </th>
                        <th className="py-1.5 px-0.5 text-right border-r border-slate-300 truncate">Qty</th>
                        <th className="py-1.5 px-0.5 text-right border-r border-slate-300 truncate">Disc</th>
                        <th className={`py-1.5 px-1 text-right truncate ${isSales ? 'border-r border-slate-300' : ''}`}>
                          Net
                        </th>
                        {isSales && (
                          <th className="py-1.5 px-1 text-right no-print truncate">Prft</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {previewDoc.lineItems.map((li) => {
                        const prod = data.products.find((p) => p.id === li.productId);
                        const purchasePrice = li.costPrice ?? prod?.costPrice ?? 0;
                        const lineGross = li.quantity * li.unitPrice;
                        const discPct =
                          typeof li.discountPercent === 'number'
                            ? li.discountPercent
                            : lineGross > 0
                            ? Math.round(((li.discount || 0) / lineGross) * 10000) / 100
                            : 0;
                        const lineProfit =
                          li.lineProfit ?? (lineGross - li.quantity * purchasePrice - (li.discount || 0));
                        return (
                          <tr key={li.id} className="border-b border-slate-300 last:border-b-0 bg-white">
                            <td className="px-1 py-1.5 border-r border-slate-300 text-slate-900 font-medium whitespace-nowrap overflow-hidden text-ellipsis">
                              {li.description}
                            </td>
                            <td className="px-0.5 py-1.5 border-r border-slate-300 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap overflow-hidden">
                              {formatCurrency(li.unitPrice, currency)}
                            </td>
                            <td className="px-0.5 py-1.5 border-r border-slate-300 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap overflow-hidden">
                              {li.quantity}
                            </td>
                            <td className="px-0.5 py-1.5 border-r border-slate-300 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap overflow-hidden">
                              {discPct}
                            </td>
                            <td className={`px-0.5 py-1.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap overflow-hidden ${isSales ? 'border-r border-slate-300' : ''}`}>
                              {formatCurrency(li.lineTotal, currency)}
                            </td>
                            {isSales && (
                              <td
                                className={`px-0.5 py-1.5 text-right font-mono tabular-nums font-medium no-print whitespace-nowrap overflow-hidden ${
                                  lineProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {formatCurrency(lineProfit, currency)}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()}

            {/* Desktop & print preview table */}
            <div className="hidden sm:block print:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 text-left">Product</th>
                    <th className="py-2 px-2 text-right whitespace-nowrap">Qty</th>
                    <th className="py-2 px-2 text-right whitespace-nowrap">
                      {previewDoc.docType === 'invoice' || previewDoc.docType === 'quotation' ? 'Sales Price' : 'Purchase Price'}
                    </th>
                    <th className="py-2 px-2 text-right whitespace-nowrap">Disc%</th>
                    <th className="py-2 px-2 text-right whitespace-nowrap">Line Total</th>
                    {(previewDoc.docType === 'invoice' || previewDoc.docType === 'quotation') && (
                      <th className="py-2 pl-2 text-right no-print whitespace-nowrap">Profit</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewDoc.lineItems.map((li) => {
                    const isSales = previewDoc.docType === 'invoice' || previewDoc.docType === 'quotation';
                    const prod = data.products.find((p) => p.id === li.productId);
                    const purchasePrice = li.costPrice ?? prod?.costPrice ?? 0;
                    const lineGross = li.quantity * li.unitPrice;
                    const discPct =
                      typeof li.discountPercent === 'number'
                        ? li.discountPercent
                        : lineGross > 0
                        ? Math.round(((li.discount || 0) / lineGross) * 10000) / 100
                        : 0;
                    const lineProfit =
                      li.lineProfit ?? (lineGross - li.quantity * purchasePrice - (li.discount || 0));
                    return (
                      <tr key={li.id}>
                        <td className="py-2.5 pr-3 text-slate-900 min-w-[120px]">{li.description}</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">{li.quantity}</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">{formatCurrency(li.unitPrice, currency)}</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">{discPct}%</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-medium whitespace-nowrap">{formatCurrency(li.lineTotal, currency)}</td>
                        {isSales && (
                          <td
                            className={`py-2.5 pl-2 text-right font-mono tabular-nums font-medium no-print whitespace-nowrap ${
                              lineProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {formatCurrency(lineProfit, currency)}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col sm:flex-row sm:justify-end gap-2">
              <div className="sm:hidden text-xs font-mono tabular-nums font-medium text-slate-700">
                Items: {previewDoc.lineItems.length}
              </div>
              <div className="w-full sm:w-72 space-y-1.5 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">{formatCurrency(previewDoc.subtotal, currency)}</span>
                </div>
                {previewDoc.discountTotal > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Discounts</span>
                    <span className="font-mono tabular-nums">-{formatCurrency(previewDoc.discountTotal, currency)}</span>
                  </div>
                )}
                <div className="flex justify-between font-semibold text-slate-900 pt-2 border-t border-slate-200">
                  <span>Total</span>
                  <span className="font-mono tabular-nums">{formatCurrency(previewDoc.totalAmount, currency)}</span>
                </div>
                {(previewDoc.docType === 'invoice' || previewDoc.docType === 'quotation') && (() => {
                  const totalProfit = previewDoc.totalProfit ?? computeDocProfit(previewDoc, data.products);
                  return (
                    <div className="flex justify-between font-semibold no-print">
                      <span className="text-slate-700">Invoice Profit</span>
                      <span className={`font-mono tabular-nums ${totalProfit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                        {formatCurrency(totalProfit, currency)}
                      </span>
                    </div>
                  );
                })()}
                {previewDoc.docType !== 'quotation' && (
                  <>
                    <div className="flex justify-between text-slate-600">
                      <span>Paid</span>
                      <span className="font-mono tabular-nums">{formatCurrency(previewDoc.amountPaid, currency)}</span>
                    </div>
                    <div className="flex justify-between font-semibold text-teal-800">
                      <span>Balance Due</span>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(Math.max(0, previewDoc.totalAmount - previewDoc.amountPaid), currency)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {previewDoc.notes && (
              <p className="text-xs text-slate-500 pt-4 border-t border-slate-100">{previewDoc.notes}</p>
            )}
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {payDoc && (
        <div className="fixed inset-0 z-50 bg-white sm:bg-slate-900/40 flex items-stretch sm:items-center justify-center p-0 sm:p-4 no-print overflow-y-auto">
          <form onSubmit={handleSubmitPayment} className="bg-white border-0 sm:border sm:border-slate-200 rounded-none sm:rounded-xl w-full max-w-md min-h-[100dvh] sm:min-h-0 p-4 sm:p-6 space-y-4 sm:max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-slate-900 truncate">Record Payment · {payDoc.docNumber}</h2>
              <button type="button" onClick={() => setPayDoc(null)} className="text-slate-400 hover:text-slate-700 shrink-0">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-600">
              {payDoc.contactName} · Due{' '}
              <span className="font-mono font-medium text-slate-900">
                {formatCurrency(Math.max(0, payDoc.totalAmount - payDoc.amountPaid), currency)}
              </span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Amount</label>
                <input required type="number" step="0.01" min="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                <input required type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Method</label>
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                  <option value="bank">Bank Transfer</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="transfer">Wire / ACH</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Deposit / Paid From</label>
                <select value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                  {cashAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Reference</label>
              <input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Check # or transaction ID" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayDoc(null)} className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800">
                Post Payment
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

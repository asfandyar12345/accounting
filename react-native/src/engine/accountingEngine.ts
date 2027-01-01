import type { Account, JournalEntry, LineItem, Product, TradeDocument } from '../types/accounting';

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatMoney(amount: number, currency = 'USD'): string {
  return `${currency} ${round2(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function calculateDocumentTotals(
  inputs: Array<{
    productId?: string;
    sku?: string;
    description: string;
    quantity: number;
    unitPrice: number;
    costPrice?: number;
    discount?: number;
    taxRate?: number;
  }>,
  _taxInclusive = false
) {
  const lineItems: LineItem[] = inputs.map((i) => {
    const qty = Math.max(0, i.quantity);
    const discount = Math.max(0, i.discount || 0);
    const purchasePrice = Math.max(0, i.costPrice || 0);
    const gross = Math.max(0, round2(qty * i.unitPrice - discount));
    const lineProfit = round2(qty * i.unitPrice - qty * purchasePrice - discount);

    return {
      id: uid('li'),
      productId: i.productId,
      sku: i.sku,
      description: i.description,
      quantity: qty,
      unitPrice: i.unitPrice,
      costPrice: purchasePrice,
      discount,
      taxRate: 0,
      netAmount: gross,
      taxAmount: 0,
      lineTotal: gross,
      lineProfit,
    };
  });

  const subtotal = round2(lineItems.reduce((s, l) => s + l.netAmount, 0));
  const discountTotal = round2(lineItems.reduce((s, l) => s + l.discount, 0));
  const totalAmount = subtotal;
  const totalProfit = round2(lineItems.reduce((s, l) => s + (l.lineProfit || 0), 0));
  return { lineItems, subtotal, taxTotal: 0, discountTotal, totalAmount, totalProfit };
}

export function computeDocProfit(doc: TradeDocument, products: Product[] = []): number {
  return round2(
    doc.lineItems.reduce((s, li) => {
      const p = products.find((x) => x.id === li.productId);
      const purchasePrice = li.costPrice ?? p?.costPrice ?? 0;
      return s + (li.quantity * li.unitPrice - li.quantity * purchasePrice - (li.discount || 0));
    }, 0)
  );
}

export function buildJournalForDocument(
  doc: TradeDocument,
  accounts: Account[],
  products: Product[],
  entryNumber: string
): JournalEntry | null {
  if (doc.docType === 'quotation') return null;
  const byCode = (code: string) => accounts.find((a) => a.code === code);
  const ar = byCode('1100');
  const inv = byCode('1200');
  const ap = byCode('2000');
  const salesRev = byCode('4000');
  const cogs = byCode('5000');

  const cogsTotal = round2(
    doc.lineItems.reduce((s, li) => {
      const p = products.find((x) => x.id === li.productId);
      if (p && !p.trackInventory) return s;
      return s + li.quantity * (li.costPrice || p?.costPrice || 0);
    }, 0)
  );

  const lines: JournalEntry['lines'] = [];
  const push = (acc: Account | undefined, debit: number, credit: number, memo: string) => {
    if (!acc || (debit <= 0.004 && credit <= 0.004)) return;
    lines.push({ accountId: acc.id, accountCode: acc.code, accountName: acc.name, debit: round2(debit), credit: round2(credit), memo });
  };

  if (doc.docType === 'invoice') {
    push(ar, doc.totalAmount, 0, `AR ${doc.contactName}`);
    push(salesRev, 0, doc.totalAmount, 'Sales revenue');
    push(cogs, cogsTotal, 0, 'COGS');
    push(inv, 0, cogsTotal, 'Inventory issued');
  } else if (doc.docType === 'sales_return') {
    push(salesRev, doc.totalAmount, 0, 'Sales return');
    push(ar, 0, doc.totalAmount, `Credit ${doc.contactName}`);
    push(inv, cogsTotal, 0, 'Stock returned');
    push(cogs, 0, cogsTotal, 'COGS reversal');
  } else if (doc.docType === 'bill') {
    push(inv, doc.totalAmount, 0, 'Inventory received');
    push(ap, 0, doc.totalAmount, `AP ${doc.contactName}`);
  } else if (doc.docType === 'purchase_return') {
    push(ap, doc.totalAmount, 0, `Debit note ${doc.contactName}`);
    push(inv, 0, doc.totalAmount, 'Stock returned to supplier');
  }

  if (lines.length < 2) return null;
  const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));

  return {
    id: uid('je'),
    entryNumber,
    entryDate: doc.issueDate,
    description: `${doc.docType.toUpperCase()} ${doc.docNumber} — ${doc.contactName}`,
    referenceType: doc.docType,
    referenceId: doc.id,
    status: 'posted',
    totalDebit,
    totalCredit,
    lines,
  };
}

export function computeBalanceSummary(accounts: Account[], entries: JournalEntry[]) {
  const totals = new Map<string, { debit: number; credit: number }>();
  for (const a of accounts) {
    const debitNormal = a.type === 'asset' || a.type === 'expense';
    const opening = a.openingBalance || 0;
    totals.set(a.id, {
      debit: debitNormal ? (opening > 0 ? opening : 0) : opening < 0 ? Math.abs(opening) : 0,
      credit: !debitNormal ? (opening > 0 ? opening : 0) : opening < 0 ? Math.abs(opening) : 0,
    });
  }
  for (const je of entries) {
    if (je.status === 'void') continue;
    for (const l of je.lines) {
      const b = totals.get(l.accountId) || { debit: 0, credit: 0 };
      b.debit = round2(b.debit + l.debit);
      b.credit = round2(b.credit + l.credit);
      totals.set(l.accountId, b);
    }
  }

  let assets = 0;
  let liabilities = 0;
  let equity = 0;
  let revenue = 0;
  let expenses = 0;
  let cash = 0;

  for (const a of accounts) {
    const b = totals.get(a.id) || { debit: 0, credit: 0 };
    const net = a.type === 'asset' || a.type === 'expense' ? round2(b.debit - b.credit) : round2(b.credit - b.debit);
    if (a.type === 'asset') {
      assets = round2(assets + net);
      if (a.code === '1010' || a.code === '1020') cash = round2(cash + net);
    } else if (a.type === 'liability') liabilities = round2(liabilities + net);
    else if (a.type === 'equity') equity = round2(equity + net);
    else if (a.type === 'revenue') revenue = round2(revenue + net);
    else if (a.type === 'expense') expenses = round2(expenses + net);
  }

  const netIncome = round2(revenue - expenses);
  const totalEquity = round2(equity + netIncome);
  return {
    assets,
    liabilities,
    equity: totalEquity,
    revenue,
    expenses,
    netIncome,
    cash,
    isBalanced: Math.abs(assets - (liabilities + totalEquity)) <= 0.02,
  };
}

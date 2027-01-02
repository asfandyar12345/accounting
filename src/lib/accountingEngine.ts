import type {
  Account,
  AccountType,
  DocType,
  JournalEntry,
  JournalLine,
  LineItem,
  Payment,
  Product,
  TradeDocument,
} from '../types/accounting';

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatCurrency(amount: number, _currency = 'PKR'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function uid(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIso(dateIso: string, days: number): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface LineItemInput {
  id?: string;
  productId?: string;
  sku?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  costPrice?: number;
  discount?: number;
  discountPercent?: number;
  taxRateId?: string;
  taxRate?: number;
}

export function calculateLineItem(input: LineItemInput, _taxInclusive = false): LineItem {
  const qty = Math.max(0, Number(input.quantity) || 0);
  const price = Math.max(0, Number(input.unitPrice) || 0);
  const purchasePrice = Math.max(0, Number(input.costPrice) || 0);
  const hasPct = typeof input.discountPercent === 'number' && Number.isFinite(input.discountPercent);
  const pct = hasPct ? Math.min(100, Math.max(0, input.discountPercent!)) : undefined;
  const lineSubtotal = round2(qty * price);
  const discount =
    pct !== undefined
      ? round2(lineSubtotal * (pct / 100))
      : Math.max(0, Number(input.discount) || 0);
  const gross = Math.max(0, round2(lineSubtotal - discount));
  const lineProfit = round2(lineSubtotal - qty * purchasePrice - discount);

  return {
    id: input.id || uid('li'),
    productId: input.productId,
    sku: input.sku,
    description: input.description,
    quantity: qty,
    unitPrice: price,
    costPrice: purchasePrice,
    discount,
    discountPercent: pct,
    taxRateId: input.taxRateId,
    taxRate: 0,
    netAmount: gross,
    taxAmount: 0,
    lineTotal: gross,
    lineProfit,
  };
}

export function calculateDocumentTotals(inputs: LineItemInput[], _taxInclusive = false) {
  const lineItems = inputs.map((item) => calculateLineItem(item, false));
  const subtotal = round2(lineItems.reduce((sum, l) => sum + l.netAmount, 0));
  const taxTotal = 0;
  const discountTotal = round2(lineItems.reduce((sum, l) => sum + l.discount, 0));
  const totalAmount = subtotal;
  const totalProfit = round2(lineItems.reduce((sum, l) => sum + (l.lineProfit ?? 0), 0));
  return { lineItems, subtotal, taxTotal, discountTotal, totalAmount, totalProfit };
}

export function computeDocProfit(doc: TradeDocument, products: Product[] = []): number {
  return round2(
    doc.lineItems.reduce((sum, li) => {
      const prod = li.productId ? products.find((p) => p.id === li.productId) : undefined;
      const purchasePrice = li.costPrice > 0 ? li.costPrice : prod?.costPrice || 0;
      return sum + (li.quantity * li.unitPrice - li.quantity * purchasePrice - (li.discount || 0));
    }, 0)
  );
}

function getAccountByCode(accounts: Account[], code: string): Account | undefined {
  return accounts.find((a) => a.code === code) || accounts.find((a) => a.id === `acc-${code}`);
}

export function buildBalancedLines(
  raw: Array<{ account?: Account; debit?: number; credit?: number; memo?: string }>
): { lines: JournalLine[]; totalDebit: number; totalCredit: number } {
  const lines: JournalLine[] = raw
    .filter((l) => l.account && ((l.debit || 0) > 0.004 || (l.credit || 0) > 0.004))
    .map((l) => ({
      accountId: l.account!.id,
      accountCode: l.account!.code,
      accountName: l.account!.name,
      debit: round2(l.debit || 0),
      credit: round2(l.credit || 0),
      memo: l.memo,
    }));

  const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));
  return { lines, totalDebit, totalCredit };
}

export function buildJournalForDocument(
  doc: TradeDocument,
  accounts: Account[],
  products: Product[],
  entryNumber: string,
  actorUid: string
): JournalEntry | null {
  if (doc.docType === 'quotation' || doc.docType === 'purchase_order') return null;

  const cash = getAccountByCode(accounts, '1010');
  const ar = getAccountByCode(accounts, '1100');
  const inventory = getAccountByCode(accounts, '1200');
  const inputTax = getAccountByCode(accounts, '1300');
  const ap = getAccountByCode(accounts, '2000');
  const salesTax = getAccountByCode(accounts, '2100');
  const salesRev = getAccountByCode(accounts, '4000');
  const salesReturns = getAccountByCode(accounts, '4100') || salesRev;
  const cogs = getAccountByCode(accounts, '5000');
  const purchasesExp = getAccountByCode(accounts, '5100') || cogs;

  const cogsTotal = round2(
    doc.lineItems.reduce((sum, li) => {
      if (!li.productId) return sum;
      const prod = products.find((p) => p.id === li.productId);
      if (prod && !prod.trackInventory) return sum;
      const unitCost = li.costPrice > 0 ? li.costPrice : prod?.costPrice || 0;
      return sum + li.quantity * unitCost;
    }, 0)
  );

  let built: { lines: JournalLine[]; totalDebit: number; totalCredit: number } | null = null;
  let description = '';

  if (doc.docType === 'invoice') {
    description = `Invoice ${doc.docNumber} — ${doc.contactName}`;
    built = buildBalancedLines([
      { account: ar, debit: doc.totalAmount, memo: `Receivable from ${doc.contactName}` },
      { account: salesRev, credit: doc.totalAmount, memo: 'Sales revenue' },
      ...(cogsTotal > 0 && cogs && inventory
        ? [
            { account: cogs, debit: cogsTotal, memo: 'Cost of goods sold' },
            { account: inventory, credit: cogsTotal, memo: 'Inventory reduction' },
          ]
        : []),
    ]);
  } else if (doc.docType === 'sales_return') {
    description = `Sales Return ${doc.docNumber} — ${doc.contactName}`;
    built = buildBalancedLines([
      { account: salesReturns, debit: doc.totalAmount, memo: 'Sales return reversal' },
      { account: ar, credit: doc.totalAmount, memo: `Credit to ${doc.contactName}` },
      ...(cogsTotal > 0 && cogs && inventory
        ? [
            { account: inventory, debit: cogsTotal, memo: 'Returned stock restored' },
            { account: cogs, credit: cogsTotal, memo: 'COGS reversal' },
          ]
        : []),
    ]);
  } else if (doc.docType === 'bill') {
    description = `Supplier Bill ${doc.docNumber} — ${doc.contactName}`;
    const trackedNet = round2(
      doc.lineItems.reduce((s, li) => {
        const prod = li.productId ? products.find((p) => p.id === li.productId) : undefined;
        return prod && prod.trackInventory ? s + li.netAmount : s;
      }, 0)
    );
    const expenseNet = round2(doc.totalAmount - trackedNet);
    built = buildBalancedLines([
      { account: inventory, debit: trackedNet, memo: 'Inventory purchased' },
      { account: purchasesExp, debit: expenseNet, memo: 'Operating expense / non-stock bill' },
      { account: ap, credit: doc.totalAmount, memo: `Payable to ${doc.contactName}` },
    ]);
  } else if (doc.docType === 'purchase_return') {
    description = `Purchase Return ${doc.docNumber} — ${doc.contactName}`;
    built = buildBalancedLines([
      { account: ap, debit: doc.totalAmount, memo: `Debit note against ${doc.contactName}` },
      { account: inventory, credit: doc.totalAmount, memo: 'Inventory returned to supplier' },
    ]);
  } else {
    void cash;
    void inputTax;
    void salesTax;
  }

  if (!built || built.lines.length < 2) return null;

  const now = new Date().toISOString();
  return {
    id: uid('je'),
    entryNumber,
    entryDate: doc.issueDate,
    description,
    referenceType: doc.docType,
    referenceId: doc.id,
    status: 'posted',
    totalDebit: built.totalDebit,
    totalCredit: built.totalCredit,
    lines: built.lines,
    createdAt: now,
    createdBy: actorUid,
  };
}

export function buildJournalForPayment(
  payment: Payment,
  accounts: Account[],
  entryNumber: string,
  actorUid: string
): JournalEntry | null {
  const cashOrBank =
    accounts.find((a) => a.id === payment.accountId) || getAccountByCode(accounts, '1010');
  const ar = getAccountByCode(accounts, '1100');
  const ap = getAccountByCode(accounts, '2000');

  const built =
    payment.paymentType === 'received'
      ? buildBalancedLines([
          { account: cashOrBank, debit: payment.amount, memo: `Receipt via ${payment.method}` },
          { account: ar, credit: payment.amount, memo: `Settle ${payment.docNumber}` },
        ])
      : buildBalancedLines([
          { account: ap, debit: payment.amount, memo: `Settle ${payment.docNumber}` },
          { account: cashOrBank, credit: payment.amount, memo: `Paid via ${payment.method}` },
        ]);

  if (built.lines.length < 2) return null;

  return {
    id: uid('je'),
    entryNumber,
    entryDate: payment.paymentDate,
    description:
      payment.paymentType === 'received'
        ? `Payment Received (${payment.docNumber}) — ${payment.contactName}`
        : `Payment Made (${payment.docNumber}) — ${payment.contactName}`,
    referenceType: 'payment',
    referenceId: payment.id,
    status: 'posted',
    totalDebit: built.totalDebit,
    totalCredit: built.totalCredit,
    lines: built.lines,
    createdAt: new Date().toISOString(),
    createdBy: actorUid,
  };
}

export function buildJournalForStockAdjustment(
  product: Product,
  delta: number,
  reason: string,
  accounts: Account[],
  entryNumber: string,
  actorUid: string,
  refId: string
): JournalEntry | null {
  const value = round2(Math.abs(delta) * product.costPrice);
  if (value <= 0) return null;

  const inventory = getAccountByCode(accounts, '1200');
  const shrinkage = getAccountByCode(accounts, '5300') || getAccountByCode(accounts, '5000');

  const built =
    delta >= 0
      ? buildBalancedLines([
          { account: inventory, debit: value, memo: `Stock increase: ${product.name}` },
          { account: shrinkage, credit: value, memo: reason },
        ])
      : buildBalancedLines([
          { account: shrinkage, debit: value, memo: reason },
          { account: inventory, credit: value, memo: `Stock reduction: ${product.name}` },
        ]);

  if (built.lines.length < 2) return null;

  return {
    id: uid('je'),
    entryNumber,
    entryDate: todayIso(),
    description: `Stock Adjustment ${product.name} (${delta >= 0 ? '+' : ''}${delta}) — ${reason}`,
    referenceType: 'adjustment',
    referenceId: refId,
    status: 'posted',
    totalDebit: built.totalDebit,
    totalCredit: built.totalCredit,
    lines: built.lines,
    createdAt: new Date().toISOString(),
    createdBy: actorUid,
  };
}

export function isDebitNormal(type: AccountType): boolean {
  return type === 'asset' || type === 'expense';
}

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  subType: string;
  debitTotal: number;
  creditTotal: number;
  balance: number; // Positive in the account's normal direction
  debitBalance: number;
  creditBalance: number;
}

export function computeTrialBalance(
  accounts: Account[],
  entries: JournalEntry[],
  asOfDate?: string
): { rows: TrialBalanceRow[]; totalDebits: number; totalCredits: number; isBalanced: boolean } {
  const map = new Map<string, { debit: number; credit: number }>();
  for (const acc of accounts) {
    const opening = acc.openingBalance || 0;
    if (isDebitNormal(acc.type)) {
      map.set(acc.id, { debit: opening > 0 ? opening : 0, credit: opening < 0 ? Math.abs(opening) : 0 });
    } else {
      map.set(acc.id, { debit: opening < 0 ? Math.abs(opening) : 0, credit: opening > 0 ? opening : 0 });
    }
  }

  for (const je of entries) {
    if (je.status === 'void') continue;
    if (asOfDate && je.entryDate > asOfDate) continue;
    for (const line of je.lines) {
      const bucket = map.get(line.accountId) || { debit: 0, credit: 0 };
      bucket.debit = round2(bucket.debit + line.debit);
      bucket.credit = round2(bucket.credit + line.credit);
      map.set(line.accountId, bucket);
    }
  }

  const rows: TrialBalanceRow[] = [...accounts]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((acc) => {
      const b = map.get(acc.id) || { debit: 0, credit: 0 };
      const net = isDebitNormal(acc.type) ? round2(b.debit - b.credit) : round2(b.credit - b.debit);
      const debitBalance =
        isDebitNormal(acc.type) ? (net >= 0 ? net : 0) : net < 0 ? Math.abs(net) : 0;
      const creditBalance =
        !isDebitNormal(acc.type) ? (net >= 0 ? net : 0) : net < 0 ? Math.abs(net) : 0;
      return {
        accountId: acc.id,
        code: acc.code,
        name: acc.name,
        type: acc.type,
        subType: acc.subType,
        debitTotal: b.debit,
        creditTotal: b.credit,
        balance: net,
        debitBalance: round2(debitBalance),
        creditBalance: round2(creditBalance),
      };
    });

  const totalDebits = round2(rows.reduce((s, r) => s + r.debitBalance, 0));
  const totalCredits = round2(rows.reduce((s, r) => s + r.creditBalance, 0));
  return {
    rows,
    totalDebits,
    totalCredits,
    isBalanced: Math.abs(totalDebits - totalCredits) <= 0.02,
  };
}

export interface LedgerLine {
  date: string;
  entryNumber: string;
  description: string;
  referenceType: string;
  debit: number;
  credit: number;
  runningBalance: number;
}

export function computeGeneralLedger(
  account: Account,
  entries: JournalEntry[],
  fromDate?: string,
  toDate?: string
): { opening: number; lines: LedgerLine[]; closing: number } {
  const debitNormal = isDebitNormal(account.type);
  let running = account.openingBalance || 0;
  const lines: LedgerLine[] = [];

  const sorted = [...entries]
    .filter((je) => je.status !== 'void')
    .sort((a, b) => a.entryDate.localeCompare(b.entryDate) || a.entryNumber.localeCompare(b.entryNumber));

  let opening = running;
  for (const je of sorted) {
    const relevant = je.lines.filter((l) => l.accountId === account.id);
    if (relevant.length === 0) continue;

    for (const line of relevant) {
      const delta = debitNormal ? line.debit - line.credit : line.credit - line.debit;
      if (fromDate && je.entryDate < fromDate) {
        opening = round2(opening + delta);
        running = opening;
        continue;
      }
      if (toDate && je.entryDate > toDate) continue;
      running = round2(running + delta);
      lines.push({
        date: je.entryDate,
        entryNumber: je.entryNumber,
        description: line.memo ? `${je.description} — ${line.memo}` : je.description,
        referenceType: je.referenceType,
        debit: line.debit,
        credit: line.credit,
        runningBalance: running,
      });
    }
  }

  return { opening: round2(opening), lines, closing: round2(running) };
}

export function computeProfitAndLoss(
  accounts: Account[],
  entries: JournalEntry[],
  fromDate?: string,
  toDate?: string
) {
  const filtered = entries.filter(
    (je) =>
      je.status !== 'void' &&
      (!fromDate || je.entryDate >= fromDate) &&
      (!toDate || je.entryDate <= toDate)
  );

  const revenueMap = new Map<string, { code: string; name: string; amount: number }>();
  const cogsMap = new Map<string, { code: string; name: string; amount: number }>();
  const expenseMap = new Map<string, { code: string; name: string; amount: number }>();

  for (const je of filtered) {
    for (const line of je.lines) {
      const acc = accounts.find((a) => a.id === line.accountId);
      if (!acc) continue;
      if (acc.type === 'revenue') {
        const delta = line.credit - line.debit;
        const curr = revenueMap.get(acc.id) || { code: acc.code, name: acc.name, amount: 0 };
        curr.amount = round2(curr.amount + delta);
        revenueMap.set(acc.id, curr);
      } else if (acc.type === 'expense') {
        const delta = line.debit - line.credit;
        const target =
          acc.subType.toLowerCase().includes('cogs') || acc.code === '5000' ? cogsMap : expenseMap;
        const curr = target.get(acc.id) || { code: acc.code, name: acc.name, amount: 0 };
        curr.amount = round2(curr.amount + delta);
        target.set(acc.id, curr);
      }
    }
  }

  const revenueRows = [...revenueMap.values()].sort((a, b) => a.code.localeCompare(b.code));
  const cogsRows = [...cogsMap.values()].sort((a, b) => a.code.localeCompare(b.code));
  const expenseRows = [...expenseMap.values()].sort((a, b) => a.code.localeCompare(b.code));

  const totalRevenue = round2(revenueRows.reduce((s, r) => s + r.amount, 0));
  const totalCogs = round2(cogsRows.reduce((s, r) => s + r.amount, 0));
  const grossProfit = round2(totalRevenue - totalCogs);
  const totalExpenses = round2(expenseRows.reduce((s, r) => s + r.amount, 0));
  const netIncome = round2(grossProfit - totalExpenses);

  return {
    revenueRows,
    cogsRows,
    expenseRows,
    totalRevenue,
    totalCogs,
    grossProfit,
    totalExpenses,
    netIncome,
  };
}

export function computeBalanceSheet(accounts: Account[], entries: JournalEntry[], asOfDate?: string) {
  const tb = computeTrialBalance(accounts, entries, asOfDate);
  const pnl = computeProfitAndLoss(accounts, entries, undefined, asOfDate);

  const assets = tb.rows.filter((r) => r.type === 'asset');
  const liabilities = tb.rows.filter((r) => r.type === 'liability');
  const equity = tb.rows.filter((r) => r.type === 'equity');

  const totalAssets = round2(assets.reduce((s, r) => s + r.balance, 0));
  const totalLiabilities = round2(liabilities.reduce((s, r) => s + r.balance, 0));
  const baseEquity = round2(equity.reduce((s, r) => s + r.balance, 0));
  const totalEquity = round2(baseEquity + pnl.netIncome);
  const liabilitiesAndEquity = round2(totalLiabilities + totalEquity);

  return {
    assets,
    liabilities,
    equity,
    currentPeriodEarnings: pnl.netIncome,
    totalAssets,
    totalLiabilities,
    totalEquity,
    liabilitiesAndEquity,
    isBalanced: Math.abs(totalAssets - liabilitiesAndEquity) <= 0.02,
  };
}

export function computeCashFlowStatement(
  accounts: Account[],
  entries: JournalEntry[],
  fromDate?: string,
  toDate?: string
) {
  const cashAccountIds = new Set(
    accounts
      .filter(
        (a) =>
          a.type === 'asset' &&
          (a.subType.toLowerCase().includes('cash') ||
            a.subType.toLowerCase().includes('bank') ||
            a.code === '1010' ||
            a.code === '1020')
      )
      .map((a) => a.id)
  );

  const operating: Array<{ label: string; amount: number }> = [];
  const investing: Array<{ label: string; amount: number }> = [];
  const financing: Array<{ label: string; amount: number }> = [];

  let openingCash = 0;
  for (const acc of accounts) {
    if (cashAccountIds.has(acc.id)) {
      openingCash = round2(openingCash + (acc.openingBalance || 0));
    }
  }

  for (const je of entries) {
    if (je.status === 'void') continue;
    const cashDelta = round2(
      je.lines
        .filter((l) => cashAccountIds.has(l.accountId))
        .reduce((s, l) => s + l.debit - l.credit, 0)
    );
    if (Math.abs(cashDelta) < 0.005) continue;

    if (fromDate && je.entryDate < fromDate) {
      openingCash = round2(openingCash + cashDelta);
      continue;
    }
    if (toDate && je.entryDate > toDate) continue;

    const counterpart = je.lines.find((l) => !cashAccountIds.has(l.accountId));
    const acc = counterpart ? accounts.find((a) => a.id === counterpart.accountId) : undefined;
    const bucket = { label: `${je.entryDate} · ${je.description}`, amount: cashDelta };

    if (acc?.type === 'equity' || acc?.subType.toLowerCase().includes('loan')) {
      financing.push(bucket);
    } else if (acc?.type === 'asset' && acc.subType.toLowerCase().includes('fixed')) {
      investing.push(bucket);
    } else {
      operating.push(bucket);
    }
  }

  const operatingTotal = round2(operating.reduce((s, i) => s + i.amount, 0));
  const investingTotal = round2(investing.reduce((s, i) => s + i.amount, 0));
  const financingTotal = round2(financing.reduce((s, i) => s + i.amount, 0));
  const netChange = round2(operatingTotal + investingTotal + financingTotal);
  const closingCash = round2(openingCash + netChange);

  return {
    openingCash,
    operating,
    investing,
    financing,
    operatingTotal,
    investingTotal,
    financingTotal,
    netChange,
    closingCash,
  };
}

export function getDocPrefix(docType: DocType, invoicePrefix = 'INV', quotePrefix = 'QT', billPrefix = 'BILL'): string {
  switch (docType) {
    case 'quotation':
      return quotePrefix;
    case 'invoice':
      return invoicePrefix;
    case 'bill':
      return billPrefix;
    case 'purchase_order':
      return 'PO';
    case 'sales_return':
      return 'SRN';
    case 'purchase_return':
      return 'PRN';
  }
}

export function docTypeLabel(docType: DocType): string {
  switch (docType) {
    case 'quotation':
      return 'Quotation';
    case 'invoice':
      return 'Invoice';
    case 'bill':
      return 'Supplier Bill';
    case 'purchase_order':
      return 'Purchase Order';
    case 'sales_return':
      return 'Sales Return';
    case 'purchase_return':
      return 'Purchase Return';
  }
}

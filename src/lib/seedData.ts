import { addDaysIso, calculateDocumentTotals, todayIso } from './accountingEngine';
import type {
  Account,
  AuditLog,
  Contact,
  Counter,
  JournalEntry,
  OrgSettings,
  Payment,
  Product,
  ProductCategory,
  StockAdjustment,
  TaxRate,
  TradeDocument,
  WorkspaceSnapshot,
} from '../types/accounting';

export function buildEmptyWorkspace(actorUid = 'local-user'): WorkspaceSnapshot {
  const now = new Date().toISOString();
  const defaultAccounts: Account[] = [
    { id: 'acc-1010', code: '1010', name: 'Cash on Hand', type: 'asset', subType: 'Cash', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-1020', code: '1020', name: 'Operating Bank Account', type: 'asset', subType: 'Bank', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-1100', code: '1100', name: 'Accounts Receivable', type: 'asset', subType: 'Current Asset', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-1200', code: '1200', name: 'Inventory Asset', type: 'asset', subType: 'Current Asset', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-1300', code: '1300', name: 'Input Tax Credit', type: 'asset', subType: 'Current Asset', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-1500', code: '1500', name: 'Warehouse Equipment', type: 'asset', subType: 'Fixed Asset', isSystem: false, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-2000', code: '2000', name: 'Accounts Payable', type: 'liability', subType: 'Current Liability', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-2100', code: '2100', name: 'Sales Tax Payable', type: 'liability', subType: 'Current Liability', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-2500', code: '2500', name: 'Equipment Loan', type: 'liability', subType: 'Long-term Loan', isSystem: false, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-3000', code: '3000', name: "Owner's Equity", type: 'equity', subType: 'Equity', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-3100', code: '3100', name: 'Retained Earnings', type: 'equity', subType: 'Equity', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-4000', code: '4000', name: 'Sales Revenue', type: 'revenue', subType: 'Operating Revenue', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-4100', code: '4100', name: 'Sales Returns & Allowances', type: 'revenue', subType: 'Contra Revenue', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-5000', code: '5000', name: 'Cost of Goods Sold', type: 'expense', subType: 'COGS', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-5100', code: '5100', name: 'General Operating Expense', type: 'expense', subType: 'Operating Expense', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-5200', code: '5200', name: 'Rent & Utilities', type: 'expense', subType: 'Operating Expense', isSystem: false, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
    { id: 'acc-5300', code: '5300', name: 'Inventory Adjustments', type: 'expense', subType: 'COGS', isSystem: true, active: true, openingBalance: 0, updatedAt: now, updatedBy: actorUid },
  ];

  const settings: OrgSettings = {
    businessName: 'My Business',
    address: '',
    phone: '',
    email: '',
    taxId: '',
    currency: 'PKR',
    defaultTaxInclusive: false,
    invoicePrefix: 'INV',
    quotePrefix: 'QT',
    billPrefix: 'BILL',
    fiscalYearStart: '01-01',
    updatedAt: now,
    updatedBy: actorUid,
  };

  const taxRates: TaxRate[] = [
    { id: 'tax-std', name: 'Standard VAT / Sales Tax', rate: 10, isDefault: true, active: true, updatedAt: now, updatedBy: actorUid },
    { id: 'tax-red', name: 'Reduced Tax', rate: 5, isDefault: false, active: true, updatedAt: now, updatedBy: actorUid },
    { id: 'tax-zero', name: 'Zero Rated / Exempt', rate: 0, isDefault: false, active: true, updatedAt: now, updatedBy: actorUid },
  ];

  const counters: Counter[] = [
    { id: 'invoice', prefix: 'INV', nextSeq: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'quotation', prefix: 'QT', nextSeq: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'bill', prefix: 'BILL', nextSeq: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'purchase_order', prefix: 'PO', nextSeq: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'sales_return', prefix: 'SRN', nextSeq: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'purchase_return', prefix: 'PRN', nextSeq: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'journal', prefix: 'JE', nextSeq: 1, updatedAt: now, updatedBy: actorUid },
  ];

  return {
    settings,
    taxRates,
    categories: [],
    products: [],
    stockAdjustments: [],
    contacts: [],
    documents: [],
    payments: [],
    accounts: defaultAccounts,
    journalEntries: [],
    counters,
    members: [],
    auditLogs: [],
  };
}

export function buildSampleWorkspace(actorUid = 'local-user'): WorkspaceSnapshot {
  const base = buildEmptyWorkspace(actorUid);
  const now = new Date().toISOString();
  const today = todayIso();
  const d60 = addDaysIso(today, -60);
  const d42 = addDaysIso(today, -42);
  const d28 = addDaysIso(today, -28);
  const d18 = addDaysIso(today, -18);
  const d10 = addDaysIso(today, -10);
  const d4 = addDaysIso(today, -4);

  const categories: ProductCategory[] = [
    { id: 'cat-hw', name: 'Industrial Hardware', description: 'Valves, fasteners, and couplings', updatedAt: now, updatedBy: actorUid },
    { id: 'cat-el', name: 'Electrical & Sensors', description: 'Relays, controllers, and cables', updatedAt: now, updatedBy: actorUid },
    { id: 'cat-pk', name: 'Packaging Supplies', description: 'Corrugated boxes and wrap', updatedAt: now, updatedBy: actorUid },
  ];

  const products: Product[] = [
    { id: 'prod-1', sku: 'HW-1001', name: 'Stainless Ball Valve 2"', categoryId: 'cat-hw', categoryName: 'Industrial Hardware', unit: 'pcs', costPrice: 48, salePrice: 89, taxRateId: 'tax-std', stockQty: 42, reorderLevel: 15, trackInventory: true, version: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'prod-2', sku: 'HW-1042', name: 'Hex Flange Bolt Kit (100ct)', categoryId: 'cat-hw', categoryName: 'Industrial Hardware', unit: 'box', costPrice: 22, salePrice: 44, taxRateId: 'tax-std', stockQty: 8, reorderLevel: 20, trackInventory: true, version: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'prod-3', sku: 'EL-2010', name: 'DIN Rail Power Supply 24V', categoryId: 'cat-el', categoryName: 'Electrical & Sensors', unit: 'pcs', costPrice: 65, salePrice: 128, taxRateId: 'tax-std', stockQty: 5, reorderLevel: 12, trackInventory: true, version: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'prod-4', sku: 'EL-2099', name: 'Pressure Transducer 0-10 bar', categoryId: 'cat-el', categoryName: 'Electrical & Sensors', unit: 'pcs', costPrice: 95, salePrice: 175, taxRateId: 'tax-std', stockQty: 19, reorderLevel: 8, trackInventory: true, version: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'prod-5', sku: 'PK-3011', name: 'Heavy Duty Stretch Film', categoryId: 'cat-pk', categoryName: 'Packaging Supplies', unit: 'roll', costPrice: 14, salePrice: 29, taxRateId: 'tax-red', stockQty: 64, reorderLevel: 20, trackInventory: true, version: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'prod-6', sku: 'SV-9001', name: 'Calibration & Field Service', categoryId: 'cat-el', categoryName: 'Electrical & Sensors', unit: 'hr', costPrice: 0, salePrice: 110, taxRateId: 'tax-zero', stockQty: 0, reorderLevel: 0, trackInventory: false, version: 1, updatedAt: now, updatedBy: actorUid },
  ];

  const contacts: Contact[] = [
    { id: 'cnt-1', type: 'customer', name: 'Cascade Manufacturing LLC', contactPerson: 'Hannah Reed', email: 'ap@cascademfg.example', phone: '12065550112', address: '1850 Industrial Way, Tacoma, WA', taxNumber: 'CM-40192', openingBalance: 0, active: true, version: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'cnt-2', type: 'customer', name: 'Meridian Cold Storage', contactPerson: 'David Okafor', email: 'finance@meridiancold.example', phone: '15035550194', address: '89 Riverfront Blvd, Portland, OR', taxNumber: 'MC-88120', openingBalance: 0, active: true, version: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'cnt-3', type: 'customer', name: 'Summit Greenhouse Systems', contactPerson: 'Priya Nair', email: 'orders@summitgh.example', phone: '14255550167', address: '720 Valley Rd, Bellevue, WA', taxNumber: 'SG-22014', openingBalance: 0, active: true, version: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'cnt-4', type: 'supplier', name: 'Pacific Fluid Controls', contactPerson: 'Kenji Sato', email: 'billing@pacificfluid.example', phone: '12065550188', address: '310 Portside Ave, Everett, WA', taxNumber: 'PF-67210', openingBalance: 0, active: true, version: 1, updatedAt: now, updatedBy: actorUid },
    { id: 'cnt-5', type: 'supplier', name: 'Voltline Distribution', contactPerson: 'Marta Kowalski', email: 'ar@voltline.example', phone: '13605550131', address: '912 Commerce Pkwy, Olympia, WA', taxNumber: 'VL-55018', openingBalance: 0, active: true, version: 1, updatedAt: now, updatedBy: actorUid },
  ];

  // Build documents with profit calculation (no tax)
  const inv1Totals = calculateDocumentTotals(
    [
      { productId: 'prod-1', sku: 'HW-1001', description: 'Stainless Ball Valve 2"', quantity: 30, unitPrice: 89, costPrice: 48, taxRateId: 'tax-std', taxRate: 10 },
      { productId: 'prod-4', sku: 'EL-2099', description: 'Pressure Transducer 0-10 bar', quantity: 10, unitPrice: 175, costPrice: 95, taxRateId: 'tax-std', taxRate: 10 },
    ],
    false
  );
  const inv2Totals = calculateDocumentTotals(
    [
      { productId: 'prod-3', sku: 'EL-2010', description: 'DIN Rail Power Supply 24V', quantity: 14, unitPrice: 128, costPrice: 65, taxRateId: 'tax-std', taxRate: 10 },
      { productId: 'prod-6', sku: 'SV-9001', description: 'Calibration & Field Service', quantity: 6, unitPrice: 110, costPrice: 0, taxRateId: 'tax-zero', taxRate: 0 },
    ],
    false
  );
  const inv3Totals = calculateDocumentTotals(
    [
      { productId: 'prod-2', sku: 'HW-1042', description: 'Hex Flange Bolt Kit (100ct)', quantity: 25, unitPrice: 44, costPrice: 22, taxRateId: 'tax-std', taxRate: 10 },
      { productId: 'prod-5', sku: 'PK-3011', description: 'Heavy Duty Stretch Film', quantity: 20, unitPrice: 29, costPrice: 14, taxRateId: 'tax-red', taxRate: 5 },
    ],
    true
  );
  const qt1Totals = calculateDocumentTotals(
    [
      { productId: 'prod-1', sku: 'HW-1001', description: 'Stainless Ball Valve 2"', quantity: 20, unitPrice: 89, costPrice: 48, taxRateId: 'tax-std', taxRate: 10 },
      { productId: 'prod-3', sku: 'EL-2010', description: 'DIN Rail Power Supply 24V', quantity: 8, unitPrice: 128, costPrice: 65, taxRateId: 'tax-std', taxRate: 10 },
    ],
    false
  );
  const bill1Totals = calculateDocumentTotals(
    [
      { productId: 'prod-1', sku: 'HW-1001', description: 'Stainless Ball Valve 2"', quantity: 50, unitPrice: 48, costPrice: 48, taxRateId: 'tax-std', taxRate: 10 },
      { productId: 'prod-4', sku: 'EL-2099', description: 'Pressure Transducer 0-10 bar', quantity: 15, unitPrice: 95, costPrice: 95, taxRateId: 'tax-std', taxRate: 10 },
    ],
    false
  );
  const bill2Totals = calculateDocumentTotals(
    [
      { productId: 'prod-3', sku: 'EL-2010', description: 'DIN Rail Power Supply 24V', quantity: 18, unitPrice: 65, costPrice: 65, taxRateId: 'tax-std', taxRate: 10 },
    ],
    false
  );

  const documents: TradeDocument[] = [
    { id: 'doc-inv-1', docType: 'invoice', docNumber: 'INV-2026-0001', isProvisional: false, status: 'paid', contactId: 'cnt-1', contactName: 'Cascade Manufacturing LLC', contactPhone: '12065550112', issueDate: d42, dueDate: addDaysIso(d42, 30), taxInclusive: false, ...inv1Totals, amountPaid: inv1Totals.totalAmount, notes: 'Thank you for your prompt payment.', version: 1, createdAt: now, updatedAt: now, createdBy: actorUid },
    { id: 'doc-inv-2', docType: 'invoice', docNumber: 'INV-2026-0002', isProvisional: false, status: 'partial', contactId: 'cnt-2', contactName: 'Meridian Cold Storage', contactPhone: '15035550194', issueDate: d18, dueDate: addDaysIso(d18, 30), taxInclusive: false, ...inv2Totals, amountPaid: 1200, notes: '50% deposit received via bank transfer.', version: 1, createdAt: now, updatedAt: now, createdBy: actorUid },
    { id: 'doc-inv-3', docType: 'invoice', docNumber: 'INV-2026-0003', isProvisional: false, status: 'sent', contactId: 'cnt-3', contactName: 'Summit Greenhouse Systems', contactPhone: '14255550167', issueDate: d4, dueDate: addDaysIso(d4, 15), taxInclusive: false, ...inv3Totals, amountPaid: 0, notes: 'Wholesale pricing applied.', version: 1, createdAt: now, updatedAt: now, createdBy: actorUid },
    { id: 'doc-qt-1', docType: 'quotation', docNumber: 'QT-2026-0001', isProvisional: false, status: 'sent', contactId: 'cnt-1', contactName: 'Cascade Manufacturing LLC', contactPhone: '12065550112', issueDate: d4, dueDate: addDaysIso(d4, 21), taxInclusive: false, ...qt1Totals, amountPaid: 0, notes: 'Valid for 21 days from issue.', version: 1, createdAt: now, updatedAt: now, createdBy: actorUid },
    { id: 'doc-bill-1', docType: 'bill', docNumber: 'BILL-2026-0001', isProvisional: false, status: 'paid', contactId: 'cnt-4', contactName: 'Pacific Fluid Controls', contactPhone: '12065550188', issueDate: d28, dueDate: addDaysIso(d28, 30), taxInclusive: false, ...bill1Totals, amountPaid: bill1Totals.totalAmount, notes: 'Restock shipment #PFC-881', version: 1, createdAt: now, updatedAt: now, createdBy: actorUid },
    { id: 'doc-bill-2', docType: 'bill', docNumber: 'BILL-2026-0002', isProvisional: false, status: 'sent', contactId: 'cnt-5', contactName: 'Voltline Distribution', contactPhone: '13605550131', issueDate: d10, dueDate: addDaysIso(d10, 30), taxInclusive: false, ...bill2Totals, amountPaid: 0, notes: 'Net 30 terms.', version: 1, createdAt: now, updatedAt: now, createdBy: actorUid },
  ];

  const payments: Payment[] = [
    { id: 'pay-1', paymentType: 'received', docId: 'doc-inv-1', docNumber: 'INV-2026-0001', contactId: 'cnt-1', contactName: 'Cascade Manufacturing LLC', amount: inv1Totals.totalAmount, method: 'bank', reference: 'ACH-90412', paymentDate: addDaysIso(d42, 12), accountId: 'acc-1020', notes: 'Full settlement', createdAt: now, createdBy: actorUid },
    { id: 'pay-2', paymentType: 'received', docId: 'doc-inv-2', docNumber: 'INV-2026-0002', contactId: 'cnt-2', contactName: 'Meridian Cold Storage', amount: 1200, method: 'transfer', reference: 'WT-31094', paymentDate: addDaysIso(d18, 4), accountId: 'acc-1020', notes: 'Deposit', createdAt: now, createdBy: actorUid },
    { id: 'pay-3', paymentType: 'paid', docId: 'doc-bill-1', docNumber: 'BILL-2026-0001', contactId: 'cnt-4', contactName: 'Pacific Fluid Controls', amount: bill1Totals.totalAmount, method: 'bank', reference: 'ACH-88201', paymentDate: addDaysIso(d28, 10), accountId: 'acc-1020', notes: 'Supplier payment', createdAt: now, createdBy: actorUid },
  ];

  const journalEntries: JournalEntry[] = [
    {
      id: 'je-1',
      entryNumber: 'JE-2026-0001',
      entryDate: d60,
      description: 'Opening Capital & Starting Inventory',
      referenceType: 'opening',
      status: 'posted',
      totalDebit: 54000,
      totalCredit: 54000,
      lines: [
        { accountId: 'acc-1010', accountCode: '1010', accountName: 'Cash on Hand', debit: 4500, credit: 0 },
        { accountId: 'acc-1020', accountCode: '1020', accountName: 'Operating Bank Account', debit: 28000, credit: 0 },
        { accountId: 'acc-1200', accountCode: '1200', accountName: 'Inventory Asset', debit: 9500, credit: 0 },
        { accountId: 'acc-1500', accountCode: '1500', accountName: 'Warehouse Equipment', debit: 12000, credit: 0 },
        { accountId: 'acc-2500', accountCode: '2500', accountName: 'Equipment Loan', debit: 0, credit: 6000 },
        { accountId: 'acc-3000', accountCode: '3000', accountName: "Owner's Equity", debit: 0, credit: 48000 },
      ],
      createdAt: now,
      createdBy: actorUid,
    },
    {
      id: 'je-2',
      entryNumber: 'JE-2026-0002',
      entryDate: d42,
      description: 'Invoice INV-2026-0001 — Cascade Manufacturing LLC',
      referenceType: 'invoice',
      referenceId: 'doc-inv-1',
      status: 'posted',
      totalDebit: inv1Totals.totalAmount + 2390,
      totalCredit: inv1Totals.totalAmount + 2390,
      lines: [
        { accountId: 'acc-1100', accountCode: '1100', accountName: 'Accounts Receivable', debit: inv1Totals.totalAmount, credit: 0 },
        { accountId: 'acc-4000', accountCode: '4000', accountName: 'Sales Revenue', debit: 0, credit: inv1Totals.totalAmount },
        { accountId: 'acc-5000', accountCode: '5000', accountName: 'Cost of Goods Sold', debit: 2390, credit: 0 },
        { accountId: 'acc-1200', accountCode: '1200', accountName: 'Inventory Asset', debit: 0, credit: 2390 },
      ],
      createdAt: now,
      createdBy: actorUid,
    },
    {
      id: 'je-3',
      entryNumber: 'JE-2026-0003',
      entryDate: addDaysIso(d42, 12),
      description: 'Payment Received (INV-2026-0001) — Cascade Manufacturing LLC',
      referenceType: 'payment',
      referenceId: 'pay-1',
      status: 'posted',
      totalDebit: inv1Totals.totalAmount,
      totalCredit: inv1Totals.totalAmount,
      lines: [
        { accountId: 'acc-1020', accountCode: '1020', accountName: 'Operating Bank Account', debit: inv1Totals.totalAmount, credit: 0 },
        { accountId: 'acc-1100', accountCode: '1100', accountName: 'Accounts Receivable', debit: 0, credit: inv1Totals.totalAmount },
      ],
      createdAt: now,
      createdBy: actorUid,
    },
    {
      id: 'je-4',
      entryNumber: 'JE-2026-0004',
      entryDate: d28,
      description: 'Supplier Bill BILL-2026-0001 — Pacific Fluid Controls',
      referenceType: 'bill',
      referenceId: 'doc-bill-1',
      status: 'posted',
      totalDebit: bill1Totals.totalAmount,
      totalCredit: bill1Totals.totalAmount,
      lines: [
        { accountId: 'acc-1200', accountCode: '1200', accountName: 'Inventory Asset', debit: bill1Totals.totalAmount, credit: 0 },
        { accountId: 'acc-2000', accountCode: '2000', accountName: 'Accounts Payable', debit: 0, credit: bill1Totals.totalAmount },
      ],
      createdAt: now,
      createdBy: actorUid,
    },
    {
      id: 'je-5',
      entryNumber: 'JE-2026-0005',
      entryDate: addDaysIso(d28, 10),
      description: 'Payment Made (BILL-2026-0001) — Pacific Fluid Controls',
      referenceType: 'payment',
      referenceId: 'pay-3',
      status: 'posted',
      totalDebit: bill1Totals.totalAmount,
      totalCredit: bill1Totals.totalAmount,
      lines: [
        { accountId: 'acc-2000', accountCode: '2000', accountName: 'Accounts Payable', debit: bill1Totals.totalAmount, credit: 0 },
        { accountId: 'acc-1020', accountCode: '1020', accountName: 'Operating Bank Account', debit: 0, credit: bill1Totals.totalAmount },
      ],
      createdAt: now,
      createdBy: actorUid,
    },
    {
      id: 'je-6',
      entryNumber: 'JE-2026-0006',
      entryDate: d18,
      description: 'Invoice INV-2026-0002 — Meridian Cold Storage',
      referenceType: 'invoice',
      referenceId: 'doc-inv-2',
      status: 'posted',
      totalDebit: inv2Totals.totalAmount + 910,
      totalCredit: inv2Totals.totalAmount + 910,
      lines: [
        { accountId: 'acc-1100', accountCode: '1100', accountName: 'Accounts Receivable', debit: inv2Totals.totalAmount, credit: 0 },
        { accountId: 'acc-4000', accountCode: '4000', accountName: 'Sales Revenue', debit: 0, credit: inv2Totals.totalAmount },
        { accountId: 'acc-5000', accountCode: '5000', accountName: 'Cost of Goods Sold', debit: 910, credit: 0 },
        { accountId: 'acc-1200', accountCode: '1200', accountName: 'Inventory Asset', debit: 0, credit: 910 },
      ],
      createdAt: now,
      createdBy: actorUid,
    },
    {
      id: 'je-7',
      entryNumber: 'JE-2026-0007',
      entryDate: addDaysIso(d18, 4),
      description: 'Payment Received (INV-2026-0002) — Meridian Cold Storage',
      referenceType: 'payment',
      referenceId: 'pay-2',
      status: 'posted',
      totalDebit: 1200,
      totalCredit: 1200,
      lines: [
        { accountId: 'acc-1020', accountCode: '1020', accountName: 'Operating Bank Account', debit: 1200, credit: 0 },
        { accountId: 'acc-1100', accountCode: '1100', accountName: 'Accounts Receivable', debit: 0, credit: 1200 },
      ],
      createdAt: now,
      createdBy: actorUid,
    },
    {
      id: 'je-8',
      entryNumber: 'JE-2026-0008',
      entryDate: d10,
      description: 'Supplier Bill BILL-2026-0002 — Voltline Distribution',
      referenceType: 'bill',
      referenceId: 'doc-bill-2',
      status: 'posted',
      totalDebit: bill2Totals.totalAmount,
      totalCredit: bill2Totals.totalAmount,
      lines: [
        { accountId: 'acc-1200', accountCode: '1200', accountName: 'Inventory Asset', debit: bill2Totals.totalAmount, credit: 0 },
        { accountId: 'acc-2000', accountCode: '2000', accountName: 'Accounts Payable', debit: 0, credit: bill2Totals.totalAmount },
      ],
      createdAt: now,
      createdBy: actorUid,
    },
    {
      id: 'je-9',
      entryNumber: 'JE-2026-0009',
      entryDate: d4,
      description: 'Invoice INV-2026-0003 — Summit Greenhouse Systems',
      referenceType: 'invoice',
      referenceId: 'doc-inv-3',
      status: 'posted',
      totalDebit: inv3Totals.totalAmount + 830,
      totalCredit: inv3Totals.totalAmount + 830,
      lines: [
        { accountId: 'acc-1100', accountCode: '1100', accountName: 'Accounts Receivable', debit: inv3Totals.totalAmount, credit: 0 },
        { accountId: 'acc-4000', accountCode: '4000', accountName: 'Sales Revenue', debit: 0, credit: inv3Totals.totalAmount },
        { accountId: 'acc-5000', accountCode: '5000', accountName: 'Cost of Goods Sold', debit: 830, credit: 0 },
        { accountId: 'acc-1200', accountCode: '1200', accountName: 'Inventory Asset', debit: 0, credit: 830 },
      ],
      createdAt: now,
      createdBy: actorUid,
    },
    {
      id: 'je-10',
      entryNumber: 'JE-2026-0010',
      entryDate: d4,
      description: 'Monthly Warehouse Rent & Utilities',
      referenceType: 'manual',
      status: 'posted',
      totalDebit: 1450,
      totalCredit: 1450,
      lines: [
        { accountId: 'acc-5200', accountCode: '5200', accountName: 'Rent & Utilities', debit: 1450, credit: 0 },
        { accountId: 'acc-1020', accountCode: '1020', accountName: 'Operating Bank Account', debit: 0, credit: 1450 },
      ],
      createdAt: now,
      createdBy: actorUid,
    },
  ];

  const stockAdjustments: StockAdjustment[] = [
    { id: 'adj-1', productId: 'prod-2', productSku: 'HW-1042', productName: 'Hex Flange Bolt Kit (100ct)', quantityDelta: -2, previousQty: 10, newQty: 8, reason: 'Damaged packaging write-off', reference: 'CYCLE-Q4', createdAt: now, createdBy: actorUid },
  ];

  const auditLogs: AuditLog[] = [
    { id: 'log-1', action: 'SEED_SAMPLE_DATA', entityType: 'workspace', summary: 'Initialized LedgerCore sample accounting records', actorUid, actorRole: 'Admin', createdAt: now },
  ];

  return {
    ...base,
    categories,
    products,
    stockAdjustments,
    contacts,
    documents,
    payments,
    journalEntries,
    counters: [
      { id: 'invoice', prefix: 'INV', nextSeq: 4, updatedAt: now, updatedBy: actorUid },
      { id: 'quotation', prefix: 'QT', nextSeq: 2, updatedAt: now, updatedBy: actorUid },
      { id: 'bill', prefix: 'BILL', nextSeq: 3, updatedAt: now, updatedBy: actorUid },
      { id: 'purchase_order', prefix: 'PO', nextSeq: 1, updatedAt: now, updatedBy: actorUid },
      { id: 'sales_return', prefix: 'SRN', nextSeq: 1, updatedAt: now, updatedBy: actorUid },
      { id: 'purchase_return', prefix: 'PRN', nextSeq: 1, updatedAt: now, updatedBy: actorUid },
      { id: 'journal', prefix: 'JE', nextSeq: 11, updatedAt: now, updatedBy: actorUid },
    ],
    auditLogs,
  };
}

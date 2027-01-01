import assert from 'node:assert/strict';
import { buildJournalForDocument, calculateDocumentTotals, computeBalanceSummary, computeDocProfit } from '../src/engine/accountingEngine';
import type { Account, Product, TradeDocument } from '../src/types/accounting';

const totals = calculateDocumentTotals(
  [{ description: 'Valve', quantity: 2, unitPrice: 100, costPrice: 50, discount: 15 }],
  false
);
assert.equal(totals.subtotal, 185);
assert.equal(totals.taxTotal, 0);
assert.equal(totals.discountTotal, 15);
assert.equal(totals.totalAmount, 185);
assert.equal(totals.totalProfit, 85); // (2 * 100) - (2 * 50) - 15

const inclIgnored = calculateDocumentTotals(
  [{ description: 'Valve', quantity: 1, unitPrice: 110, costPrice: 60, discount: 10, taxRate: 10 }],
  true
);
assert.equal(inclIgnored.subtotal, 100);
assert.equal(inclIgnored.taxTotal, 0);
assert.equal(inclIgnored.totalAmount, 100);
assert.equal(inclIgnored.totalProfit, 40); // 110 - 60 - 10

const accounts: Account[] = [
  { id: '1100', code: '1100', name: 'Accounts Receivable', type: 'asset', subType: 'Current', openingBalance: 0 },
  { id: '1200', code: '1200', name: 'Inventory', type: 'asset', subType: 'Current', openingBalance: 500 },
  { id: '3000', code: '3000', name: 'Equity', type: 'equity', subType: 'Equity', openingBalance: 500 },
  { id: '4000', code: '4000', name: 'Sales Revenue', type: 'revenue', subType: 'Sales', openingBalance: 0 },
  { id: '5000', code: '5000', name: 'COGS', type: 'expense', subType: 'COGS', openingBalance: 0 },
];
const products: Product[] = [
  { id: 'p1', sku: 'V-1', name: 'Valve', categoryId: 'c1', unit: 'pcs', costPrice: 50, salePrice: 100, taxRate: 0, stockQty: 10, reorderLevel: 3, trackInventory: true, version: 1, deviceId: 'T', updatedAt: '' },
];
const inv: TradeDocument = {
  id: 'd1', docType: 'invoice', docNumber: 'INV-2026-0001', isProvisional: false, status: 'sent',
  contactId: 'c1', contactName: 'Acme', issueDate: '2026-12-27', dueDate: '2027-01-26', taxInclusive: false,
  subtotal: totals.subtotal, taxTotal: 0, discountTotal: totals.discountTotal, totalAmount: totals.totalAmount,
  totalProfit: totals.totalProfit,
  amountPaid: 0, lineItems: [{ ...totals.lineItems[0], productId: 'p1', costPrice: 50 }],
  version: 1, deviceId: 'T', updatedAt: '',
};
assert.equal(computeDocProfit(inv, products), 85);
const je = buildJournalForDocument(inv, accounts, products, 'JE-2026-0001');
assert(je && Math.abs(je.totalDebit - je.totalCredit) <= 0.01);
const summary = computeBalanceSummary(accounts, [je]);
assert.equal(summary.revenue, 185);
assert.equal(summary.netIncome, 85);
assert(summary.isBalanced);
console.log('React Native accounting engine tests PASSED.');

export type UserRole = 'Admin' | 'Accountant' | 'Salesperson' | 'Viewer';
export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export type DocType = 'quotation' | 'invoice' | 'bill' | 'sales_return' | 'purchase_return';
export type DocStatus = 'draft' | 'sent' | 'partial' | 'paid' | 'void' | 'converted';
export type PaymentMethod = 'cash' | 'bank' | 'card' | 'transfer';

export interface OrgSettings {
  businessName: string;
  address?: string;
  phone?: string;
  email?: string;
  taxId?: string;
  currency: string;
  defaultTaxInclusive: boolean;
  invoicePrefix: string;
  quotePrefix: string;
  billPrefix: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  categoryId: string;
  unit: string;
  costPrice: number;
  salePrice: number;
  taxRate: number;
  stockQty: number;
  reorderLevel: number;
  trackInventory: boolean;
  version: number;
  deviceId: string;
  updatedAt: string;
}

export interface Contact {
  id: string;
  type: 'customer' | 'supplier' | 'both';
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  version: number;
  updatedAt: string;
}

export interface LineItem {
  id: string;
  productId?: string;
  sku?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  costPrice: number;
  discount: number;
  taxRate: number;
  netAmount: number;
  taxAmount: number;
  lineTotal: number;
  lineProfit?: number;
}

export interface TradeDocument {
  id: string;
  docType: DocType;
  docNumber: string;
  provisionalNumber?: string;
  isProvisional: boolean;
  status: DocStatus;
  contactId: string;
  contactName: string;
  contactPhone?: string;
  issueDate: string;
  dueDate: string;
  taxInclusive: boolean;
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  totalAmount: number;
  totalProfit?: number;
  amountPaid: number;
  notes?: string;
  lineItems: LineItem[];
  version: number;
  deviceId: string;
  updatedAt: string;
}

export interface Account {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  subType: string;
  openingBalance: number;
}

export interface JournalLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  memo?: string;
}

export interface JournalEntry {
  id: string;
  entryNumber: string;
  entryDate: string;
  description: string;
  referenceType: string;
  referenceId?: string;
  status: 'posted' | 'void';
  totalDebit: number;
  totalCredit: number;
  lines: JournalLine[];
}

export interface OutboxMutation {
  id: string;
  collectionName: string;
  docId: string;
  operation: 'create' | 'update' | 'delete';
  payloadJson: string;
  baseVersion?: number;
  status: 'pending' | 'conflict' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
}

export interface SyncConflict {
  id: string;
  mutationId: string;
  collectionName: string;
  docId: string;
  label: string;
  localJson: string;
  remoteJson: string;
  detectedAt: string;
}

export const ROLE_PERMISSIONS: Record<UserRole, {
  canManageCatalog: boolean;
  canAdjustStock: boolean;
  canCreateSales: boolean;
  canCreatePurchases: boolean;
  canPostJournal: boolean;
  canManageRoles: boolean;
}> = {
  Admin: { canManageCatalog: true, canAdjustStock: true, canCreateSales: true, canCreatePurchases: true, canPostJournal: true, canManageRoles: true },
  Accountant: { canManageCatalog: true, canAdjustStock: true, canCreateSales: true, canCreatePurchases: true, canPostJournal: true, canManageRoles: false },
  Salesperson: { canManageCatalog: false, canAdjustStock: true, canCreateSales: true, canCreatePurchases: false, canPostJournal: false, canManageRoles: false },
  Viewer: { canManageCatalog: false, canAdjustStock: false, canCreateSales: false, canCreatePurchases: false, canPostJournal: false, canManageRoles: false },
};

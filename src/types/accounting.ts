export type UserRole = 'Admin' | 'Accountant' | 'Salesperson' | 'Viewer';

export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';

export type DocType =
  | 'quotation'
  | 'invoice'
  | 'bill'
  | 'purchase_order'
  | 'sales_return'
  | 'purchase_return';

export type DocStatus = 'draft' | 'sent' | 'partial' | 'paid' | 'void' | 'converted';

export type PaymentMethod = 'cash' | 'bank' | 'card' | 'transfer';

export type PaymentTerms = 'cash' | 'partial' | 'unpaid';

export type JournalRefType =
  | 'manual'
  | 'invoice'
  | 'bill'
  | 'payment'
  | 'sales_return'
  | 'purchase_return'
  | 'adjustment'
  | 'opening';

export interface OrgMember {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  updatedAt: string;
}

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
  fiscalYearStart?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface TaxRate {
  id: string;
  name: string;
  rate: number;
  isDefault: boolean;
  active: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface ProductCategory {
  id: string;
  name: string;
  description?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  categoryId: string;
  categoryName?: string;
  unit: string;
  costPrice: number;
  salePrice: number;
  discountPercent?: number;
  taxRateId?: string;
  stockQty: number;
  reorderLevel: number;
  trackInventory: boolean;
  version: number;
  deviceId?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface StockAdjustment {
  id: string;
  productId: string;
  productSku?: string;
  productName?: string;
  quantityDelta: number;
  previousQty: number;
  newQty: number;
  reason: string;
  reference?: string;
  createdAt: string;
  createdBy: string;
}

export interface Contact {
  id: string;
  type: 'customer' | 'supplier' | 'both';
  name: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  address?: string;
  taxNumber?: string;
  openingBalance: number;
  active: boolean;
  version: number;
  deviceId?: string;
  updatedAt: string;
  updatedBy: string;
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
  discountPercent?: number;
  taxRateId?: string;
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
  amountPaid: number;
  paymentTerms?: PaymentTerms;
  totalProfit?: number;
  notes?: string;
  lineItems: LineItem[];
  linkedDocId?: string;
  version: number;
  deviceId?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface Payment {
  id: string;
  paymentType: 'received' | 'paid';
  docId: string;
  docNumber: string;
  contactId: string;
  contactName: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  paymentDate: string;
  accountId: string;
  notes?: string;
  createdAt: string;
  createdBy: string;
}

export interface Account {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  subType: string;
  isSystem: boolean;
  active: boolean;
  openingBalance: number;
  updatedAt: string;
  updatedBy: string;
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
  referenceType: JournalRefType;
  referenceId?: string;
  status: 'posted' | 'void';
  totalDebit: number;
  totalCredit: number;
  lines: JournalLine[];
  createdAt: string;
  createdBy: string;
}

export interface AuditLog {
  id: string;
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
  actorUid: string;
  actorRole: UserRole;
  createdAt: string;
}

export interface Counter {
  id: string;
  prefix: string;
  nextSeq: number;
  updatedAt: string;
  updatedBy: string;
}

export type SyncCollection =
  | 'settings'
  | 'counters'
  | 'taxRates'
  | 'categories'
  | 'products'
  | 'stockAdjustments'
  | 'contacts'
  | 'documents'
  | 'payments'
  | 'accounts'
  | 'journalEntries'
  | 'auditLogs'
  | 'onlineOrders';

export interface OutboxMutation {
  id: string;
  collection: SyncCollection;
  docId: string;
  operation: 'create' | 'update' | 'delete';
  payload: Record<string, unknown>;
  baseVersion?: number;
  status: 'pending' | 'syncing' | 'conflict' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt: string;
}

export interface SyncConflict {
  id: string;
  mutationId: string;
  collection: SyncCollection;
  docId: string;
  label: string;
  localData: Record<string, unknown>;
  remoteData: Record<string, unknown>;
  detectedAt: string;
}

export interface WorkspaceSnapshot {
  settings: OrgSettings;
  taxRates: TaxRate[];
  categories: ProductCategory[];
  products: Product[];
  stockAdjustments: StockAdjustment[];
  contacts: Contact[];
  documents: TradeDocument[];
  payments: Payment[];
  accounts: Account[];
  journalEntries: JournalEntry[];
  counters: Counter[];
  members: OrgMember[];
  auditLogs: AuditLog[];
  businessProfile?: BusinessProfile;
  wholesalers?: Wholesaler[];
  onlineOrders?: OnlineOrder[];
}

export interface BusinessProfile {
  uid: string;
  businessName: string;
  email: string;
  phone?: string;
  address: string;
  isOnlineWholesaler: boolean;
  isLicensedPharmacist: boolean;
  agreedMedicalOnlyAt: string;
  updatedAt: string;
}

export interface WholesalerCatalogItem {
  id: string;
  ownerUid: string;
  name: string;
  categoryName?: string;
  salePrice: number;
  discountPercent?: number;
  stockQty: number;
  trackInventory: boolean;
  active: boolean;
  updatedAt: string;
}

export type WholesalerApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface Wholesaler {
  ownerUid: string;
  businessName: string;
  phone?: string;
  address: string;
  active: boolean;
  approvalStatus?: WholesalerApprovalStatus;
  updatedAt: string;
  catalog?: WholesalerCatalogItem[];
}

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName: string;
  businessName: string;
  phone: string;
  address: string;
  isOnlineWholesaler: boolean;
  accountActive: boolean;
  approvalStatus: WholesalerApprovalStatus | 'not_requested';
  wholesalerActive: boolean;
  updatedAt: string;
}

export type OnlineOrderStatus = 'pending' | 'confirmed' | 'dispatched' | 'delivered' | 'cancelled';

export interface OnlineOrderItem {
  productId: string;
  name: string;
  quantity: number;
  salePrice: number;
  discountPercent?: number;
  discount?: number;
  lineTotal: number;
}

export interface OnlineOrder {
  id: string;
  orderNumber: string;
  buyerUid: string;
  buyerBusinessName: string;
  buyerPhone?: string;
  buyerAddress?: string;
  wholesalerUid: string;
  wholesalerName: string;
  wholesalerPhone?: string;
  wholesalerAddress?: string;
  items: OnlineOrderItem[];
  totalAmount: number;
  status: OnlineOrderStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RolePermissions {
  canManageSettings: boolean;
  canManageUsers: boolean;
  canManageCatalog: boolean;
  canAdjustStock: boolean;
  canCreateSalesDocs: boolean;
  canCreatePurchaseDocs: boolean;
  canRecordReceivedPayments: boolean;
  canRecordPaidPayments: boolean;
  canPostManualJournal: boolean;
  canVoidDocuments: boolean;
  canViewAuditLogs: boolean;
  canDeleteRecords: boolean;
}

export const ROLE_PERMISSIONS: Record<UserRole, RolePermissions> = {
  Admin: {
    canManageSettings: true,
    canManageUsers: true,
    canManageCatalog: true,
    canAdjustStock: true,
    canCreateSalesDocs: true,
    canCreatePurchaseDocs: true,
    canRecordReceivedPayments: true,
    canRecordPaidPayments: true,
    canPostManualJournal: true,
    canVoidDocuments: true,
    canViewAuditLogs: true,
    canDeleteRecords: true,
  },
  Accountant: {
    canManageSettings: false,
    canManageUsers: false,
    canManageCatalog: true,
    canAdjustStock: true,
    canCreateSalesDocs: true,
    canCreatePurchaseDocs: true,
    canRecordReceivedPayments: true,
    canRecordPaidPayments: true,
    canPostManualJournal: true,
    canVoidDocuments: true,
    canViewAuditLogs: true,
    canDeleteRecords: false,
  },
  Salesperson: {
    canManageSettings: false,
    canManageUsers: false,
    canManageCatalog: false,
    canAdjustStock: true,
    canCreateSalesDocs: true,
    canCreatePurchaseDocs: false,
    canRecordReceivedPayments: true,
    canRecordPaidPayments: false,
    canPostManualJournal: false,
    canVoidDocuments: false,
    canViewAuditLogs: false,
    canDeleteRecords: false,
  },
  Viewer: {
    canManageSettings: false,
    canManageUsers: false,
    canManageCatalog: false,
    canAdjustStock: false,
    canCreateSalesDocs: false,
    canCreatePurchaseDocs: false,
    canRecordReceivedPayments: false,
    canRecordPaidPayments: false,
    canPostManualJournal: false,
    canVoidDocuments: false,
    canViewAuditLogs: false,
    canDeleteRecords: false,
  },
};

export type AppSection =
  | 'dashboard'
  | 'inventory'
  | 'online_orders'
  | 'sales'
  | 'purchase_orders'
  | 'purchases'
  | 'customers'
  | 'vendors'
  | 'contacts'
  | 'accounting'
  | 'reports'
  | 'approvals'
  | 'sync'
  | 'settings';

export type NotificationKind = 'new_order' | 'order_status' | 'new_document';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
  targetSection?: AppSection;
  targetTab?: 'sent' | 'incoming';
}

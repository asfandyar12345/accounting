import { open, type DB } from '@op-engineering/op-sqlite';
import type {
  Account,
  Contact,
  JournalEntry,
  OutboxMutation,
  Product,
  SyncConflict,
  TradeDocument,
} from '../types/accounting';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  sku TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category_id TEXT NOT NULL,
  unit TEXT NOT NULL,
  cost_price REAL NOT NULL,
  sale_price REAL NOT NULL,
  tax_rate REAL NOT NULL DEFAULT 0,
  stock_qty REAL NOT NULL DEFAULT 0,
  reorder_level REAL NOT NULL DEFAULT 0,
  track_inventory INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  device_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  doc_type TEXT NOT NULL,
  doc_number TEXT UNIQUE NOT NULL,
  provisional_number TEXT,
  is_provisional INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  contact_phone TEXT,
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  tax_inclusive INTEGER NOT NULL DEFAULT 0,
  subtotal REAL NOT NULL,
  tax_total REAL NOT NULL,
  discount_total REAL NOT NULL,
  total_amount REAL NOT NULL,
  amount_paid REAL NOT NULL DEFAULT 0,
  notes TEXT,
  line_items_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  device_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  sub_type TEXT NOT NULL,
  opening_balance REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  entry_number TEXT UNIQUE NOT NULL,
  entry_date TEXT NOT NULL,
  description TEXT NOT NULL,
  reference_type TEXT NOT NULL,
  reference_id TEXT,
  status TEXT NOT NULL,
  total_debit REAL NOT NULL,
  total_credit REAL NOT NULL,
  lines_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_outbox (
  id TEXT PRIMARY KEY,
  collection_name TEXT NOT NULL,
  doc_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  base_version INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_conflicts (
  id TEXT PRIMARY KEY,
  mutation_id TEXT NOT NULL,
  collection_name TEXT NOT NULL,
  doc_id TEXT NOT NULL,
  label TEXT NOT NULL,
  local_json TEXT NOT NULL,
  remote_json TEXT NOT NULL,
  detected_at TEXT NOT NULL
);
`;

let dbInstance: DB | null = null;

export function getSqliteDb(): DB {
  if (dbInstance) return dbInstance;
  dbInstance = open({ name: 'ledgercore.sqlite' });
  SCHEMA_SQL.split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((stmt) => dbInstance!.execute(stmt));
  return dbInstance;
}

export function getOrCreateDeviceId(): string {
  const db = getSqliteDb();
  const res = db.execute("SELECT value FROM meta WHERE key = 'device_id'");
  const existing = res.rows?.[0]?.value;
  if (typeof existing === 'string') return existing;
  const generated = `DEV-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  db.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('device_id', ?)", [generated]);
  return generated;
}

export function nextProvisionalNumber(prefix: string): string {
  const db = getSqliteDb();
  const deviceId = getOrCreateDeviceId();
  const seqKey = `prov_seq_${prefix}`;
  const res = db.execute('SELECT value FROM meta WHERE key = ?', [seqKey]);
  const next = Number(res.rows?.[0]?.value || 0) + 1;
  db.execute('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [seqKey, String(next)]);
  return `OFF-${prefix}-${deviceId}-${String(next).padStart(4, '0')}`;
}

export function upsertProduct(p: Product) {
  getSqliteDb().execute(
    `INSERT OR REPLACE INTO products
     (id, sku, name, category_id, unit, cost_price, sale_price, tax_rate, stock_qty, reorder_level, track_inventory, version, device_id, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [p.id, p.sku, p.name, p.categoryId, p.unit, p.costPrice, p.salePrice, p.taxRate, p.stockQty, p.reorderLevel, p.trackInventory ? 1 : 0, p.version, p.deviceId, p.updatedAt]
  );
}

export function listProducts(): Product[] {
  const rows = getSqliteDb().execute('SELECT * FROM products ORDER BY name ASC').rows || [];
  return rows.map((r) => ({
    id: String(r.id),
    sku: String(r.sku),
    name: String(r.name),
    categoryId: String(r.category_id),
    unit: String(r.unit),
    costPrice: Number(r.cost_price),
    salePrice: Number(r.sale_price),
    taxRate: Number(r.tax_rate),
    stockQty: Number(r.stock_qty),
    reorderLevel: Number(r.reorder_level),
    trackInventory: Number(r.track_inventory) === 1,
    version: Number(r.version),
    deviceId: String(r.device_id),
    updatedAt: String(r.updated_at),
  }));
}

export function upsertDocument(d: TradeDocument) {
  getSqliteDb().execute(
    `INSERT OR REPLACE INTO documents
     (id, doc_type, doc_number, provisional_number, is_provisional, status, contact_id, contact_name, contact_phone, issue_date, due_date, tax_inclusive, subtotal, tax_total, discount_total, total_amount, amount_paid, notes, line_items_json, version, device_id, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [d.id, d.docType, d.docNumber, d.provisionalNumber || null, d.isProvisional ? 1 : 0, d.status, d.contactId, d.contactName, d.contactPhone || null, d.issueDate, d.dueDate, d.taxInclusive ? 1 : 0, d.subtotal, d.taxTotal, d.discountTotal, d.totalAmount, d.amountPaid, d.notes || null, JSON.stringify(d.lineItems), d.version, d.deviceId, d.updatedAt]
  );
}

export function listDocuments(): TradeDocument[] {
  const rows = getSqliteDb().execute('SELECT * FROM documents ORDER BY issue_date DESC').rows || [];
  return rows.map((r) => ({
    id: String(r.id),
    docType: String(r.doc_type) as TradeDocument['docType'],
    docNumber: String(r.doc_number),
    provisionalNumber: r.provisional_number ? String(r.provisional_number) : undefined,
    isProvisional: Number(r.is_provisional) === 1,
    status: String(r.status) as TradeDocument['status'],
    contactId: String(r.contact_id),
    contactName: String(r.contact_name),
    contactPhone: r.contact_phone ? String(r.contact_phone) : undefined,
    issueDate: String(r.issue_date),
    dueDate: String(r.due_date),
    taxInclusive: Number(r.tax_inclusive) === 1,
    subtotal: Number(r.subtotal),
    taxTotal: Number(r.tax_total),
    discountTotal: Number(r.discount_total),
    totalAmount: Number(r.total_amount),
    amountPaid: Number(r.amount_paid),
    notes: r.notes ? String(r.notes) : undefined,
    lineItems: JSON.parse(String(r.line_items_json || '[]')),
    version: Number(r.version),
    deviceId: String(r.device_id),
    updatedAt: String(r.updated_at),
  }));
}

export function upsertContact(c: Contact) {
  getSqliteDb().execute(
    'INSERT OR REPLACE INTO contacts (id, type, name, phone, email, address, version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [c.id, c.type, c.name, c.phone || null, c.email || null, c.address || null, c.version, c.updatedAt]
  );
}

export function upsertAccount(a: Account) {
  getSqliteDb().execute(
    'INSERT OR REPLACE INTO accounts (id, code, name, type, sub_type, opening_balance) VALUES (?, ?, ?, ?, ?, ?)',
    [a.id, a.code, a.name, a.type, a.subType, a.openingBalance]
  );
}

export function upsertJournalEntry(je: JournalEntry) {
  getSqliteDb().execute(
    `INSERT OR REPLACE INTO journal_entries
     (id, entry_number, entry_date, description, reference_type, reference_id, status, total_debit, total_credit, lines_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [je.id, je.entryNumber, je.entryDate, je.description, je.referenceType, je.referenceId || null, je.status, je.totalDebit, je.totalCredit, JSON.stringify(je.lines)]
  );
}

export function enqueueOutbox(mut: OutboxMutation) {
  getSqliteDb().execute(
    `INSERT OR REPLACE INTO sync_outbox
     (id, collection_name, doc_id, operation, payload_json, base_version, status, attempts, last_error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [mut.id, mut.collectionName, mut.docId, mut.operation, mut.payloadJson, mut.baseVersion ?? null, mut.status, mut.attempts, mut.lastError || null, mut.createdAt]
  );
}

export function listOutbox(): OutboxMutation[] {
  const rows = getSqliteDb().execute('SELECT * FROM sync_outbox ORDER BY created_at ASC').rows || [];
  return rows.map((r) => ({
    id: String(r.id),
    collectionName: String(r.collection_name),
    docId: String(r.doc_id),
    operation: String(r.operation) as OutboxMutation['operation'],
    payloadJson: String(r.payload_json),
    baseVersion: r.base_version != null ? Number(r.base_version) : undefined,
    status: String(r.status) as OutboxMutation['status'],
    attempts: Number(r.attempts),
    lastError: r.last_error ? String(r.last_error) : undefined,
    createdAt: String(r.created_at),
  }));
}

export function removeOutbox(id: string) {
  getSqliteDb().execute('DELETE FROM sync_outbox WHERE id = ?', [id]);
}

export function recordConflict(c: SyncConflict) {
  getSqliteDb().execute(
    `INSERT OR REPLACE INTO sync_conflicts
     (id, mutation_id, collection_name, doc_id, label, local_json, remote_json, detected_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [c.id, c.mutationId, c.collectionName, c.docId, c.label, c.localJson, c.remoteJson, c.detectedAt]
  );
}

export function listConflicts(): SyncConflict[] {
  const rows = getSqliteDb().execute('SELECT * FROM sync_conflicts ORDER BY detected_at DESC').rows || [];
  return rows.map((r) => ({
    id: String(r.id),
    mutationId: String(r.mutation_id),
    collectionName: String(r.collection_name),
    docId: String(r.doc_id),
    label: String(r.label),
    localJson: String(r.local_json),
    remoteJson: String(r.remote_json),
    detectedAt: String(r.detected_at),
  }));
}

export function deleteConflict(id: string) {
  getSqliteDb().execute('DELETE FROM sync_conflicts WHERE id = ?', [id]);
}

import { Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import { formatCurrency, round2 } from '../lib/accountingEngine';
import { normalizePhoneNumber } from '../lib/phoneUtils';
import type { Contact } from '../types/accounting';

interface ContactsViewProps {
  mode?: 'all' | 'customer' | 'supplier';
}

export function ContactsView({ mode = 'all' }: ContactsViewProps) {
  const { data, permissions, saveContact, deleteContact, pushToast } = useLedger();
  const currency = data.settings.currency || 'PKR';

  const [filter, setFilter] = useState<'all' | 'customer' | 'supplier'>(mode);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);

  const [type, setType] = useState<Contact['type']>(mode === 'supplier' ? 'supplier' : 'customer');
  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setFilter(mode);
    setSearch('');
  }, [mode]);

  const isCustomerMode = mode === 'customer';
  const isVendorMode = mode === 'supplier';
  const activeFilter = mode === 'all' ? filter : mode;

  const pageTitle = isCustomerMode
    ? 'Customers'
    : isVendorMode
    ? 'Vendors'
    : 'Customers & Vendors';
  const pageSubtitle = isCustomerMode
    ? 'Add and manage customers with business name, phone number, and address'
    : isVendorMode
    ? 'Add and manage vendors with business name, phone number, and address'
    : 'Directory with live receivables and payables balances';
  const addButtonLabel = isCustomerMode
    ? 'New Customer'
    : isVendorMode
    ? 'New Vendor'
    : 'New Contact';

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.contacts
      .filter((c) => {
        if (activeFilter !== 'all' && c.type !== activeFilter && c.type !== 'both') return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          (c.contactPerson || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.address || '').toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q)
        );
      })
      .map((c) => {
        const receivable = round2(
          data.documents
            .filter((d) => d.contactId === c.id && d.docType === 'invoice' && d.status !== 'void')
            .reduce((s, d) => s + Math.max(0, d.totalAmount - d.amountPaid), 0)
        );
        const payable = round2(
          data.documents
            .filter((d) => d.contactId === c.id && d.docType === 'bill' && d.status !== 'void')
            .reduce((s, d) => s + Math.max(0, d.totalAmount - d.amountPaid), 0)
        );
        return { contact: c, receivable, payable };
      });
  }, [data.contacts, data.documents, activeFilter, search]);

  const openNew = () => {
    setEditing(null);
    setType(mode === 'supplier' ? 'supplier' : 'customer');
    setName('');
    setContactPerson('');
    setEmail('');
    setPhone('');
    setAddress('');
    setTaxNumber('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (c: Contact) => {
    setEditing(c);
    setType(c.type);
    setName(c.name);
    setContactPerson(c.contactPerson || '');
    setEmail(c.email || '');
    setPhone(c.phone || '');
    setAddress(c.address || '');
    setTaxNumber(c.taxNumber || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    const normalizedPhone = normalizePhoneNumber(trimmedPhone);
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      const msg = 'Business Name is required.';
      setFormError(msg);
      pushToast('warning', msg);
      return;
    }
    if (trimmedPhone && !/^0\d{10}$/.test(normalizedPhone)) {
      const msg = 'Phone number must be 11 digits long and start with 0 (e.g. 03001234567).';
      setFormError(msg);
      pushToast('warning', msg);
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      const msg = 'Please enter a valid email address.';
      setFormError(msg);
      pushToast('warning', msg);
      return;
    }

    const result = saveContact({
      id: editing?.id,
      type: editing ? type : mode === 'all' ? type : mode,
      name: trimmedName,
      contactPerson: contactPerson.trim(),
      email: trimmedEmail,
      phone: trimmedPhone ? normalizedPhone : '',
      address: address.trim(),
      taxNumber: taxNumber.trim(),
      openingBalance: editing?.openingBalance || 0,
      active: true,
    });
    if (!result.ok) {
      setFormError(result.error || 'Could not save contact.');
      return;
    }
    setModalOpen(false);
  };

  const canManage = isVendorMode ? permissions.canCreatePurchaseDocs : permissions.canCreateSalesDocs;
  const canDelete = canManage && permissions.canDeleteRecords;
  const deleteTargetDocCount = deleteTarget
    ? data.documents.filter((d) => d.contactId === deleteTarget.id).length
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{pageTitle}</h1>
          <p className="mt-1 text-sm text-slate-500">{pageSubtitle}</p>
        </div>
        {canManage && (
          <button
            onClick={openNew}
            className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            {addButtonLabel}
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {mode === 'all' ? (
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit max-w-full overflow-x-auto">
            {(['all', 'customer', 'supplier'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setFilter(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize ${
                  filter === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t === 'all' ? 'All Contacts' : t === 'customer' ? 'Customers' : 'Vendors'}
              </button>
            ))}
          </div>
        ) : (
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {rows.length} {isCustomerMode ? 'customer(s)' : 'vendor(s)'}
          </span>
        )}

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isCustomerMode ? 'Search customers' : isVendorMode ? 'Search vendors' : 'Search contacts'}
            className="w-full pl-8 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="sm:hidden divide-y divide-slate-100">
          {rows.length === 0 ? (
            <p className="py-10 px-4 text-center text-sm text-slate-500">
              {isCustomerMode
                ? 'No customers added yet.'
                : isVendorMode
                ? 'No vendors added yet.'
                : 'No contacts found.'}
            </p>
          ) : (
            rows.map(({ contact, receivable, payable }) => (
              <div key={contact.id} className="p-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-sm text-slate-900 truncate">{contact.name}</p>
                    {contact.contactPerson && (
                      <p className="text-xs text-slate-500 truncate">{contact.contactPerson}</p>
                    )}
                  </div>
                  {(canManage || canDelete) && (
                    <div className="flex items-center gap-3 shrink-0">
                      {canManage && (
                        <button
                          onClick={() => openEdit(contact)}
                          className="text-xs font-medium text-teal-700"
                        >
                          Edit
                        </button>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => setDeleteTarget(contact)}
                          className="text-xs font-medium text-red-700 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {contact.phone && (
                  <p className="text-xs font-mono text-slate-700">{contact.phone}</p>
                )}
                {contact.address && (
                  <p className="text-xs text-slate-600 break-words">{contact.address}</p>
                )}
                {(receivable > 0 || payable > 0) && (
                  <div className="flex flex-wrap gap-3 text-xs pt-0.5 font-mono tabular-nums">
                    {!isVendorMode && receivable > 0 && (
                      <span className="text-amber-700">AR: {formatCurrency(receivable, currency)}</span>
                    )}
                    {!isCustomerMode && payable > 0 && (
                      <span className="text-slate-800">AP: {formatCurrency(payable, currency)}</span>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="py-2.5 px-5">Business Name</th>
                <th className="py-2.5 px-4">Phone Number</th>
                <th className="py-2.5 px-4">Address</th>
                <th className="py-2.5 px-4">Email</th>
                {!isVendorMode && <th className="py-2.5 px-4 text-right">AR Due</th>}
                {!isCustomerMode && <th className="py-2.5 px-4 text-right">AP Due</th>}
                <th className="py-2.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={mode === 'all' ? 7 : 6} className="py-10 px-5 text-center text-slate-500">
                    {isCustomerMode
                      ? 'No customers added yet.'
                      : isVendorMode
                      ? 'No vendors added yet.'
                      : 'No contacts found.'}
                  </td>
                </tr>
              ) : (
                rows.map(({ contact, receivable, payable }) => (
                  <tr key={contact.id} className="hover:bg-slate-50">
                    <td className="py-3 px-5">
                      <div className="font-medium text-slate-900">{contact.name}</div>
                      {contact.contactPerson && (
                        <div className="text-xs text-slate-500">{contact.contactPerson}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700">
                      {contact.phone || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">
                      {contact.address || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500">{contact.email || '—'}</td>
                    {!isVendorMode && (
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                        {receivable > 0 ? formatCurrency(receivable, currency) : '—'}
                      </td>
                    )}
                    {!isCustomerMode && (
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {payable > 0 ? formatCurrency(payable, currency) : '—'}
                      </td>
                    )}
                    <td className="py-3 px-5 text-right whitespace-nowrap space-x-3">
                      {canManage && (
                        <button
                          onClick={() => openEdit(contact)}
                          className="text-xs font-medium text-teal-700 hover:text-teal-800"
                        >
                          Edit
                        </button>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => setDeleteTarget(contact)}
                          className="text-xs font-medium text-red-700 hover:text-red-800 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-white sm:bg-slate-900/40 flex items-stretch sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <form
            noValidate
            onSubmit={handleSubmit}
            className="bg-white border-0 sm:border sm:border-slate-200 rounded-none sm:rounded-xl w-full max-w-lg min-h-[100dvh] sm:min-h-0 p-4 sm:p-6 space-y-4 sm:max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editing
                  ? `Edit ${isCustomerMode ? 'Customer' : isVendorMode ? 'Vendor' : 'Contact'}`
                  : addButtonLabel}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {formError && (
              <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                {formError}
              </div>
            )}
            {(mode === 'all' || editing) && (
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Type</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as Contact['type'])}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="customer">Customer</option>
                  <option value="supplier">Vendor</option>
                  <option value="both">Both</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Business Name <span className="text-red-600">*</span>
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. City Care Pharmacy"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Phone Number (Optional)
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="03001234567"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Contact Person
                </label>
                <input
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Address (Optional)
              </label>
              <textarea
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, market, city"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Email (Optional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
              >
                Save {isCustomerMode ? 'Customer' : isVendorMode ? 'Vendor' : 'Contact'}
              </button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                Delete {deleteTarget.type === 'supplier' ? 'Vendor' : deleteTarget.type === 'both' ? 'Contact' : 'Customer'}
              </h2>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="text-slate-400 hover:text-slate-700"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-600">
              Are you sure you want to delete <span className="font-semibold text-slate-900">{deleteTarget.name}</span>? This cannot be undone.
            </p>
            {deleteTargetDocCount > 0 && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                This record is linked to {deleteTargetDocCount} existing document{deleteTargetDocCount === 1 ? '' : 's'}. Existing invoices and bills will keep the saved name, but this contact will be removed from your directory.
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteContact(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

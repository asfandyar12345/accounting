import { ArrowUpDown, Download, Plus, Search, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import { formatCurrency, uid } from '../lib/accountingEngine';
import { exportInventoryToExcel } from '../lib/exportUtils';
import type { Product } from '../types/accounting';

export function InventoryView() {
  const { data, permissions, pushToast, saveProduct, saveCategory, adjustStock } = useLedger();
  const currency = data.settings.currency || 'PKR';

  const [tab, setTab] = useState<'all' | 'low' | 'categories' | 'adjustments'>('all');
  const [search, setSearch] = useState('');
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);

  // Product form
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [costPrice, setCostPrice] = useState('0');
  const [salePrice, setSalePrice] = useState('0');
  const [discountPercent, setDiscountPercent] = useState('0');
  const [stockQty, setStockQty] = useState('0');
  const [reorderLevel, setReorderLevel] = useState('10');
  const [trackInventory, setTrackInventory] = useState(true);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // Category form
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  // Adjustment form
  const [adjDelta, setAdjDelta] = useState('0');
  const [adjReason, setAdjReason] = useState('Cycle count reconciliation');
  const [adjRef, setAdjRef] = useState('');

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.products.filter((p) => {
      if (tab === 'low' && !(p.trackInventory && p.stockQty <= p.reorderLevel)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.categoryName || '').toLowerCase().includes(q)
      );
    });
  }, [data.products, search, tab]);

  const lowCount = data.products.filter((p) => p.trackInventory && p.stockQty <= p.reorderLevel).length;
  const totalValue = data.products
    .filter((p) => p.trackInventory)
    .reduce((s, p) => s + p.stockQty * p.costPrice, 0);

  const openNewProduct = () => {
    setEditingProduct(null);
    setName('');
    setCategoryId('cat-general');
    setCostPrice('0');
    setSalePrice('0');
    setDiscountPercent('0');
    setStockQty('0');
    setReorderLevel('10');
    setTrackInventory(true);
    setShowProductModal(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setName(p.name);
    setCategoryId(p.categoryId || 'cat-general');
    setCostPrice(String(p.costPrice));
    setSalePrice(String(p.salePrice));
    setDiscountPercent(String(p.discountPercent ?? 0));
    setStockQty(String(p.stockQty));
    setReorderLevel(String(p.reorderLevel));
    setTrackInventory(p.trackInventory);
    setShowProductModal(true);
  };

  const parsedCost = Math.max(0, Number(costPrice) || 0);
  const parsedSale = Math.max(0, Number(salePrice) || 0);
  const parsedDisc = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const netSaleAfterDisc = parsedSale * (1 - parsedDisc / 100);
  const saleBelowCost = parsedCost > 0 && parsedSale > 0 && parsedSale < parsedCost;
  const discountCausesLoss =
    parsedCost > 0 && parsedSale > 0 && !saleBelowCost && netSaleAfterDisc < parsedCost;

  const resetProductForm = () => {
    setEditingProduct(null);
    setName('');
    setCategoryId('cat-general');
    setCostPrice('0');
    setSalePrice('0');
    setDiscountPercent('0');
    setStockQty('0');
    setReorderLevel('10');
    setTrackInventory(true);
  };

  const persistProduct = (keepOpen: boolean) => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      nameInputRef.current?.focus();
      return;
    }
    if (saleBelowCost) {
      pushToast('warning', `Warning: Sale price for ${trimmedName} is lower than purchase price.`);
    } else if (discountCausesLoss) {
      pushToast(
        'warning',
        `Warning: ${parsedDisc}% discount on ${trimmedName} results in a loss (net ${formatCurrency(netSaleAfterDisc, currency)} vs purchase ${formatCurrency(parsedCost, currency)}).`
      );
    }
    saveProduct({
      id: editingProduct?.id,
      name: trimmedName,
      categoryId: editingProduct?.categoryId || categoryId || 'cat-general',
      categoryName: editingProduct?.categoryName || 'General',
      costPrice: parsedCost,
      salePrice: parsedSale,
      discountPercent: parsedDisc,
      stockQty: editingProduct ? editingProduct.stockQty : 0,
      reorderLevel: Math.max(0, Number(reorderLevel) || 0),
      trackInventory,
    });
    if (keepOpen) {
      resetProductForm();
      requestAnimationFrame(() => nameInputRef.current?.focus());
    } else {
      setShowProductModal(false);
    }
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    persistProduct(false);
  };

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    saveCategory({ id: uid('cat'), name: catName.trim(), description: catDesc.trim() });
    setCatName('');
    setCatDesc('');
  };

  const handleAdjustStock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const delta = Number(adjDelta) || 0;
    if (delta === 0) return;
    adjustStock(adjustTarget.id, delta, adjReason.trim() || 'Manual adjustment', adjRef.trim());
    setAdjustTarget(null);
    setAdjDelta('0');
    setAdjRef('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Inventory</h1>
          <p className="mt-1 text-sm text-slate-500 font-mono tabular-nums">
            {data.products.length} items · {lowCount} low stock · On-hand value{' '}
            {formatCurrency(totalValue, currency)}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => exportInventoryToExcel(data.products)}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          {permissions.canManageCatalog && (
            <button
              onClick={openNewProduct}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              New Product
            </button>
          )}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg max-w-full overflow-x-auto">
          {[
            { id: 'all', label: `Products (${data.products.length})` },
            { id: 'low', label: `Low Stock (${lowCount})` },
            { id: 'categories', label: `Categories (${data.categories.length})` },
            { id: 'adjustments', label: `Adjustments (${data.stockAdjustments.length})` },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id as typeof tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {(tab === 'all' || tab === 'low') && (
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product name"
              className="w-full pl-8 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>
        )}
      </div>

      {/* Products Table */}
      {(tab === 'all' || tab === 'low') && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="sm:hidden divide-y divide-slate-100">
            {filteredProducts.length === 0 ? (
              <p className="py-10 px-4 text-center text-sm text-slate-500">
                No matching products found.
              </p>
            ) : (
              filteredProducts.map((p) => {
                const isLow = p.trackInventory && p.stockQty <= p.reorderLevel;
                return (
                  <div key={p.id} className="p-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-sm text-slate-900 truncate">{p.name}</p>
                        <p className="text-xs text-slate-500">{p.categoryName || '—'}</p>
                      </div>
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          !p.trackInventory
                            ? 'text-slate-500'
                            : isLow
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {!p.trackInventory ? 'Non-stock' : isLow ? 'Low Stock' : 'In Stock'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                      <span className="text-slate-600 font-mono tabular-nums">
                        Sale: <strong className="text-slate-900">{formatCurrency(p.salePrice, currency)}</strong>
                        {p.discountPercent ? ` · ${p.discountPercent}% disc` : ''}
                      </span>
                      <span className="text-slate-600 font-mono tabular-nums">
                        Qty: {p.trackInventory ? p.stockQty : 'Service'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
                      <span className="text-slate-500 font-mono tabular-nums">
                        Purchase: {formatCurrency(p.costPrice, currency)}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        {p.trackInventory && permissions.canAdjustStock && (
                          <button
                            onClick={() => setAdjustTarget(p)}
                            className="font-medium text-teal-700 inline-flex items-center gap-1"
                          >
                            <ArrowUpDown className="w-3 h-3" />
                            Adjust
                          </button>
                        )}
                        {permissions.canManageCatalog && (
                          <button
                            onClick={() => openEditProduct(p)}
                            className="font-medium text-slate-700"
                          >
                            Edit
                          </button>
                        )}
                      </div>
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
                  <th className="py-2.5 px-5">Product</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4 text-right">Purchase Price</th>
                  <th className="py-2.5 px-4 text-right">Sale Price</th>
                  <th className="py-2.5 px-4 text-right">Disc%</th>
                  <th className="py-2.5 px-4 text-right">On Hand</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 px-5 text-center text-slate-500">
                      No matching products found.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => {
                    const isLow = p.trackInventory && p.stockQty <= p.reorderLevel;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-3 px-5 font-medium text-slate-900">{p.name}</td>
                        <td className="py-3 px-4 text-slate-600">{p.categoryName || '—'}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                          {formatCurrency(p.costPrice, currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                          {formatCurrency(p.salePrice, currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                          {p.discountPercent ? `${p.discountPercent}%` : '0%'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                          {p.trackInventory ? p.stockQty : 'Service'}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={
                              !p.trackInventory
                                ? 'text-xs text-slate-500'
                                : isLow
                                ? 'text-xs font-medium text-amber-700'
                                : 'text-xs font-medium text-emerald-700'
                            }
                          >
                            {!p.trackInventory ? 'Non-stock' : isLow ? 'Low Stock' : 'In Stock'}
                          </span>
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap space-x-3">
                          {p.trackInventory && permissions.canAdjustStock && (
                            <button
                              onClick={() => setAdjustTarget(p)}
                              className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1"
                            >
                              <ArrowUpDown className="w-3 h-3" />
                              Adjust
                            </button>
                          )}
                          {permissions.canManageCatalog && (
                            <button
                              onClick={() => openEditProduct(p)}
                              className="text-xs font-medium text-slate-600 hover:text-slate-900"
                            >
                              Edit
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Categories Tab */}
      {tab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-2.5 px-5">Category</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-5 text-right">Items</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.categories.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-8 px-5 text-center text-slate-500">
                      No categories created yet.
                    </td>
                  </tr>
                ) : (
                  data.categories.map((c) => (
                    <tr key={c.id}>
                      <td className="py-3 px-5 font-medium text-slate-900">{c.name}</td>
                      <td className="py-3 px-4 text-slate-600">{c.description || '—'}</td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums text-slate-700">
                        {data.products.filter((p) => p.categoryId === c.id).length}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {permissions.canManageCatalog && (
            <form onSubmit={handleSaveCategory} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 h-fit">
              <h2 className="text-base font-semibold text-slate-900">Add Category</h2>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Name</label>
                <input
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  placeholder="e.g. Raw Materials"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
                <input
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  placeholder="Optional category notes"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
              >
                Save Category
              </button>
            </form>
          )}
        </div>
      )}

      {/* Stock Adjustment Log */}
      {tab === 'adjustments' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-2.5 px-5">Date</th>
                  <th className="py-2.5 px-4">Product</th>
                  <th className="py-2.5 px-4 text-right">Prev</th>
                  <th className="py-2.5 px-4 text-right">Change</th>
                  <th className="py-2.5 px-4 text-right">New Qty</th>
                  <th className="py-2.5 px-5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.stockAdjustments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-5 text-center text-slate-500">
                      No stock movements logged yet.
                    </td>
                  </tr>
                ) : (
                  data.stockAdjustments.map((adj) => (
                    <tr key={adj.id}>
                      <td className="py-3 px-5 font-mono tabular-nums text-xs text-slate-500">
                        {adj.createdAt.slice(0, 10)}
                      </td>
                      <td className="py-3 px-4 text-slate-900">
                        {adj.productName}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">{adj.previousQty}</td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                          adj.quantityDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {adj.quantityDelta >= 0 ? `+${adj.quantityDelta}` : adj.quantityDelta}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">{adj.newQty}</td>
                      <td className="py-3 px-5 text-slate-600">
                        {adj.reason}
                        {adj.reference ? ` (${adj.reference})` : ''}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Product Modal */}
      {showProductModal && (
        <div className="fixed inset-0 z-50 bg-white sm:bg-slate-900/40 flex items-stretch sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <form onSubmit={handleSaveProduct} className="bg-white border-0 sm:border sm:border-slate-200 rounded-none sm:rounded-xl w-full max-w-lg min-h-[100dvh] sm:min-h-0 p-4 sm:p-6 space-y-4 sm:max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editingProduct ? `Edit ${editingProduct.name}` : 'New Product / Service'}
              </h2>
              <button type="button" onClick={() => setShowProductModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Product Name</label>
              <input
                ref={nameInputRef}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Purchase Price</label>
                <input type="number" step="0.01" min="0" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Sale Price</label>
                <input type="number" step="0.01" min="0" value={salePrice} onChange={(e) => setSalePrice(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Sales Disc%</label>
                <input type="number" step="0.01" min="0" max="100" value={discountPercent} onChange={(e) => setDiscountPercent(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums" />
              </div>
            </div>
            {(saleBelowCost || discountCausesLoss) && (
              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900">
                {saleBelowCost
                  ? 'Warning: Sale price is lower than purchase price.'
                  : `Warning: After ${parsedDisc}% discount, net price (${formatCurrency(netSaleAfterDisc, currency)}) is below purchase price (${formatCurrency(parsedCost, currency)}) and will result in a loss.`}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Stock Qty</label>
                <input
                  type="number"
                  step="1"
                  value={stockQty}
                  readOnly
                  disabled
                  aria-readonly="true"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums bg-slate-100 text-slate-500 cursor-not-allowed"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Updated via bills, invoices, and stock adjustments.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Reorder Alert Level</label>
                <input type="number" step="1" min="0" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums" />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={trackInventory} onChange={(e) => setTrackInventory(e.target.checked)} className="rounded border-slate-300 text-teal-700" />
              Track stock quantities and post COGS automatically
            </label>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowProductModal(false)} className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50">
                Cancel
              </button>
              {!editingProduct && (
                <button
                  type="button"
                  onClick={() => persistProduct(true)}
                  className="px-4 py-2 text-sm font-medium text-teal-700 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100"
                >
                  Save and New
                </button>
              )}
              <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800">
                Save Product
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Stock Adjustment Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 bg-white sm:bg-slate-900/40 flex items-stretch sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <form onSubmit={handleAdjustStock} className="bg-white border-0 sm:border sm:border-slate-200 rounded-none sm:rounded-xl w-full max-w-md min-h-[100dvh] sm:min-h-0 p-4 sm:p-6 space-y-4 sm:max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Adjust Stock · {adjustTarget.name}</h2>
              <button type="button" onClick={() => setAdjustTarget(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-600">
              Current on hand:{' '}
              <span className="font-mono font-medium text-slate-900">
                {adjustTarget.stockQty}
              </span>
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Quantity Change (use negative for write-off)
              </label>
              <input
                type="number"
                required
                value={adjDelta}
                onChange={(e) => setAdjDelta(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Reason</label>
              <input
                required
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Reference</label>
              <input
                value={adjRef}
                onChange={(e) => setAdjRef(e.target.value)}
                placeholder="e.g. CYCLE-2026-Q4"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdjustTarget(null)} className="px-4 py-2 text-sm text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800">
                Post Adjustment
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

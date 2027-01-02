import {
  CheckCircle2,
  ClipboardList,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  RefreshCw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import { formatCurrency, round2 } from '../lib/accountingEngine';
import type {
  AppSection,
  OnlineOrder,
  OnlineOrderItem,
  OnlineOrderStatus,
  Product,
  Wholesaler,
} from '../types/accounting';
import { ProductAutocomplete } from './ProductAutocomplete';

type Tab = 'new' | 'sent' | 'incoming';

interface OrderLineDraft {
  id: string;
  productId?: string;
  name: string;
  quantity: number;
  salePrice: number;
  discountPercent: number;
}

const STATUS_STYLES: Record<OnlineOrderStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmed: 'bg-sky-50 text-sky-800 border-sky-200',
  dispatched: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  delivered: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelled: 'bg-red-50 text-red-700 border-red-200',
};

function sanitizeWhatsAppPhone(raw?: string): string {
  return (raw || '').replace(/[^\d]/g, '');
}

function buildOrderWhatsAppUrl(order: OnlineOrder, currency: string): string {
  const lines = [
    `*Online Order: ${order.orderNumber}*`,
    `To: ${order.wholesalerName}`,
    `From: ${order.buyerBusinessName}`,
    order.buyerPhone ? `Buyer Phone: ${order.buyerPhone}` : '',
    order.buyerAddress ? `Delivery Address: ${order.buyerAddress}` : '',
    '',
    '*Items:*',
    ...order.items.map((i) => {
      const discLabel = i.discountPercent && i.discountPercent > 0 ? ` (${i.discountPercent}% disc)` : '';
      return `- ${i.name} × ${i.quantity}${discLabel} = ${formatCurrency(i.lineTotal, currency)}`;
    }),
    '',
    `*Total: ${formatCurrency(order.totalAmount, currency)}*`,
    order.notes ? `Notes: ${order.notes}` : '',
  ].filter(Boolean);
  const phone = sanitizeWhatsAppPhone(order.wholesalerPhone);
  const text = encodeURIComponent(lines.join('\n'));
  return phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
}

function computeLineAmounts(line: OrderLineDraft) {
  const qty = Math.max(0, Number(line.quantity) || 0);
  const price = Math.max(0, Number(line.salePrice) || 0);
  const discPct = Math.min(100, Math.max(0, Number(line.discountPercent) || 0));
  const gross = round2(qty * price);
  const discount = round2(gross * (discPct / 100));
  const lineTotal = round2(Math.max(0, gross - discount));
  return { qty, price, discPct, gross, discount, lineTotal };
}

function makeEmptyOrderLine(): OrderLineDraft {
  const id = `row-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return { id, name: '', quantity: 1, salePrice: 0, discountPercent: 0 };
}

function isOrderLineFilled(line: OrderLineDraft): boolean {
  return Boolean(line.productId) || (line.name.trim().length > 0 && Number(line.salePrice) > 0);
}

interface OnlineOrderViewProps {
  onNavigate?: (section: AppSection) => void;
}

export function OnlineOrderView({ onNavigate }: OnlineOrderViewProps) {
  const {
    data,
    actorUid,
    mode,
    refreshWholesalers,
    loadSellerCatalog,
    submitOnlineOrder,
    updateOnlineOrderStatus,
    requestInvoiceFromOrder,
    onlineOrderTabRequest,
  } = useLedger();

  const currency = data.settings.currency || 'PKR';
  const profile = data.businessProfile;
  const isWholesaler = Boolean(profile?.isOnlineWholesaler);

  // Merge active remote wholesalers with current user's own business when opted in
  const wholesalers = useMemo<Wholesaler[]>(() => {
    const map = new Map<string, Wholesaler>();
    if (profile?.isOnlineWholesaler) {
      map.set(actorUid, {
        ownerUid: actorUid,
        businessName: profile.businessName,
        phone: profile.phone || '',
        address: profile.address,
        active: true,
        updatedAt: profile.updatedAt,
      });
    }
    for (const w of data.wholesalers || []) {
      if (w.active && !map.has(w.ownerUid)) {
        map.set(w.ownerUid, w);
      }
    }
    return Array.from(map.values());
  }, [profile, actorUid, data.wholesalers]);

  const [tab, setTab] = useState<Tab>('new');

  useEffect(() => {
    if (!onlineOrderTabRequest) return;
    if (onlineOrderTabRequest.tab === 'incoming' && !isWholesaler) {
      setTab('sent');
    } else {
      setTab(onlineOrderTabRequest.tab);
    }
  }, [onlineOrderTabRequest, isWholesaler]);

  const [selectedWholesalerUid, setSelectedWholesalerUid] = useState<string>(
    wholesalers[0]?.ownerUid || ''
  );
  const [orderLines, setOrderLines] = useState<OrderLineDraft[]>(() => [makeEmptyOrderLine()]);
  const [buyerBusinessName, setBuyerBusinessName] = useState(
    profile?.businessName || data.settings.businessName || ''
  );
  const [buyerPhone, setBuyerPhone] = useState(profile?.phone || data.settings.phone || '');
  const [buyerAddress, setBuyerAddress] = useState(profile?.address || data.settings.address || '');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [lastOrder, setLastOrder] = useState<OnlineOrder | null>(null);

  // Sync buyer details strictly to the currently authenticated user's profile
  useEffect(() => {
    setBuyerBusinessName(profile?.businessName || data.settings.businessName || '');
    setBuyerPhone(profile?.phone || data.settings.phone || '');
    setBuyerAddress(profile?.address || data.settings.address || '');
  }, [profile?.uid, profile?.businessName, profile?.phone, profile?.address, data.settings.businessName, data.settings.phone, data.settings.address]);

  const effectiveSelectedUid = wholesalers.some((w) => w.ownerUid === selectedWholesalerUid)
    ? selectedWholesalerUid
    : wholesalers[0]?.ownerUid || '';

  const selectedWholesaler = wholesalers.find((w) => w.ownerUid === effectiveSelectedUid) || null;
  const isSelfSelected = selectedWholesaler?.ownerUid === actorUid;

  // Fetch ONLY the chosen seller's published catalog whenever selection changes
  useEffect(() => {
    if (!effectiveSelectedUid || effectiveSelectedUid === actorUid) {
      setLoadingCatalog(false);
      return;
    }
    let cancelled = false;
    setLoadingCatalog(true);
    loadSellerCatalog(effectiveSelectedUid).finally(() => {
      if (!cancelled) setLoadingCatalog(false);
    });
    return () => {
      cancelled = true;
    };
  }, [effectiveSelectedUid, actorUid, loadSellerCatalog]);

  // Map strictly the selected seller's products (or own live inventory ONLY when self-selected)
  const catalogProducts = useMemo<Product[]>(() => {
    if (!selectedWholesaler) return [];
    if (isSelfSelected) {
      return data.products;
    }
    return (selectedWholesaler.catalog || [])
      .filter((c) => c.ownerUid === selectedWholesaler.ownerUid && c.active)
      .map((c) => ({
        id: c.id,
        sku: '',
        name: c.name,
        categoryId: '',
        categoryName: c.categoryName || '',
        unit: '',
        costPrice: 0,
        salePrice: Number(c.salePrice) || 0,
        discountPercent: Math.min(100, Math.max(0, Number(c.discountPercent) || 0)),
        stockQty: Number(c.stockQty) || 0,
        reorderLevel: 0,
        trackInventory: Boolean(c.trackInventory),
        version: 1,
        updatedAt: c.updatedAt,
        updatedBy: c.ownerUid,
      }));
  }, [selectedWholesaler, isSelfSelected, data.products]);

  const computedSummary = useMemo(() => {
    const allowedIds = new Set(catalogProducts.map((p) => p.id));
    let grossTotal = 0;
    let discountTotal = 0;
    let orderTotal = 0;
    let hasUnmatchedLines = false;
    const validItems: OnlineOrderItem[] = [];

    for (const line of orderLines) {
      const { qty, price, discPct, gross, discount, lineTotal } = computeLineAmounts(line);
      const belongsToSeller = Boolean(line.productId && allowedIds.has(line.productId));
      if (belongsToSeller && qty > 0) {
        grossTotal += gross;
        discountTotal += discount;
        orderTotal += lineTotal;
        validItems.push({
          productId: line.productId as string,
          name: line.name.trim(),
          quantity: qty,
          salePrice: price,
          discountPercent: discPct,
          discount,
          lineTotal,
        });
      } else if (line.name.trim()) {
        hasUnmatchedLines = true;
      }
    }

    return {
      grossTotal: round2(grossTotal),
      discountTotal: round2(discountTotal),
      orderTotal: round2(orderTotal),
      validItems,
      hasUnmatchedLines,
    };
  }, [orderLines, catalogProducts]);

  const sentOrders = useMemo(
    () => (data.onlineOrders || []).filter((o) => o.buyerUid === actorUid),
    [data.onlineOrders, actorUid]
  );

  const incomingOrders = useMemo(
    () => (data.onlineOrders || []).filter((o) => o.wholesalerUid === actorUid),
    [data.onlineOrders, actorUid]
  );

  const pendingIncomingCount = useMemo(
    () => incomingOrders.filter((o) => o.status === 'pending').length,
    [incomingOrders]
  );

  const handleWholesalerChange = (uid: string) => {
    setSelectedWholesalerUid(uid);
    setOrderLines([makeEmptyOrderLine()]);
    setLastOrder(null);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshWholesalers();
      if (effectiveSelectedUid && effectiveSelectedUid !== actorUid) {
        setLoadingCatalog(true);
        try {
          await loadSellerCatalog(effectiveSelectedUid);
        } finally {
          setLoadingCatalog(false);
        }
      }
    } finally {
      setRefreshing(false);
    }
  };

  const updateOrderLine = (idx: number, patch: Partial<OrderLineDraft>) => {
    setOrderLines((prev) => {
      const next = prev.map((line, i) => (i === idx ? { ...line, ...patch } : line));
      if (idx === next.length - 1 && isOrderLineFilled(next[idx])) {
        next.push(makeEmptyOrderLine());
      }
      return next;
    });
  };

  const removeOrderLine = (idx: number) => {
    setOrderLines((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length === 0 || isOrderLineFilled(next[next.length - 1])) {
        next.push(makeEmptyOrderLine());
      }
      return next;
    });
  };

  const selectProductForLine = (idx: number, product: Product) => {
    updateOrderLine(idx, {
      productId: product.id,
      name: product.name,
      salePrice: Number(product.salePrice) || 0,
      discountPercent: Math.min(100, Math.max(0, Number(product.discountPercent) || 0)),
    });
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWholesaler || computedSummary.validItems.length === 0) return;
    setSubmitting(true);
    try {
      const created = await submitOnlineOrder({
        wholesaler: selectedWholesaler,
        buyerBusinessName: buyerBusinessName || profile?.businessName || 'Medical Store',
        buyerPhone,
        buyerAddress,
        notes,
        items: computedSummary.validItems,
      });
      if (created) {
        setLastOrder(created);
        setOrderLines([makeEmptyOrderLine()]);
        setNotes('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Online Order</h1>
          <p className="mt-1 text-sm text-slate-500">
            Select a registered wholesaler to view their contact details and place an order
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh List
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit max-w-full overflow-x-auto">
        <button
          onClick={() => setTab('new')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
            tab === 'new' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          New Order
        </button>
        <button
          onClick={() => setTab('sent')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
            tab === 'sent' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Sent Orders ({sentOrders.length})
        </button>
        {isWholesaler && (
            <button
              onClick={() => setTab('incoming')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 ${
                tab === 'incoming'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Incoming Orders ({incomingOrders.length})
              {pendingIncomingCount > 0 && (
                <span className="min-w-[16px] h-4 px-1 rounded-full bg-amber-100 text-amber-800 font-mono tabular-nums text-[10px] font-semibold inline-flex items-center justify-center">
                  {pendingIncomingCount}
                </span>
              )}
            </button>
        )}
      </div>

      {tab === 'new' && (
        <div className="space-y-6">
          {/* Wholesaler Selector Card */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Select Wholesaler / Online Seller
                </label>
                {wholesalers.length === 0 ? (
                  <div className="px-3.5 py-2.5 text-sm text-slate-500 bg-slate-50 border border-slate-200 rounded-lg">
                    No wholesalers registered yet
                  </div>
                ) : (
                  <select
                    value={effectiveSelectedUid}
                    onChange={(e) => handleWholesalerChange(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  >
                    {wholesalers.map((w) => (
                      <option key={w.ownerUid} value={w.ownerUid}>
                        {w.businessName}
                        {w.ownerUid === actorUid ? ' (Your Business)' : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {selectedWholesaler && (
                <div className="lg:col-span-7 bg-slate-50 border border-slate-200 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex items-start gap-2.5">
                    <Phone className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                        Wholesaler Phone
                      </p>
                      <p className="text-sm font-mono font-medium text-slate-900 mt-0.5">
                        {selectedWholesaler.phone || 'Not provided'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                        Wholesaler Address
                      </p>
                      <p className="text-sm text-slate-900 mt-0.5 break-words">
                        {selectedWholesaler.address || 'Not provided'}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {wholesalers.length === 0 && (
              <p className="text-xs text-slate-500">
                {mode === 'cloud'
                  ? 'Enable "I am online/whole seller" in Settings to list your business here, or click Refresh List to load registered wholesalers.'
                  : 'Enable "I am online/whole seller" in Settings to list your business and display your inventory here.'}
              </p>
            )}
          </div>

          {lastOrder && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-emerald-900">
                    Order {lastOrder.orderNumber} submitted to {lastOrder.wholesalerName}
                  </p>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    Total: {formatCurrency(lastOrder.totalAmount, currency)} ·{' '}
                    {lastOrder.items.length} item(s)
                  </p>
                </div>
              </div>
              <a
                href={buildOrderWhatsAppUrl(lastOrder, currency)}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Send via WhatsApp
              </a>
            </div>
          )}

          {/* Invoice-Style Product Table & Delivery Form */}
          {selectedWholesaler && (
            <form onSubmit={handleSubmitOrder} className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <Package className="w-4 h-4 text-slate-500 shrink-0" />
                    <h2 className="text-sm font-semibold text-slate-900 truncate">
                      {selectedWholesaler.businessName} — Products
                    </h2>
                    <span className="text-xs text-slate-500">
                      {loadingCatalog
                        ? 'Loading seller catalog…'
                        : `${catalogProducts.length} available`}
                    </span>
                  </div>
                </div>

                {!loadingCatalog && !isSelfSelected && catalogProducts.length === 0 && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    This seller has no published products yet.
                  </p>
                )}

                <div className="border border-slate-300 sm:border-slate-200 rounded sm:rounded-lg overflow-hidden">
                  {/* Mobile single-line receipt-style grid table */}
                  <div className="sm:hidden">
                    <table className="w-full table-fixed border-collapse text-[10px]">
                      <colgroup>
                        <col style={{ width: '36%' }} />
                        <col style={{ width: '16%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '21%' }} />
                        <col style={{ width: '6%' }} />
                      </colgroup>
                      <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-300">
                        <tr>
                          <th className="py-1.5 px-1 text-left border-r border-slate-300 truncate">Name</th>
                          <th className="py-1.5 px-1 text-right border-r border-slate-300 truncate">STP</th>
                          <th className="py-1.5 px-0.5 text-right border-r border-slate-300 truncate">Qty</th>
                          <th className="py-1.5 px-0.5 text-right border-r border-slate-300 truncate">Disc</th>
                          <th className="py-1.5 px-1 text-right border-r border-slate-300 truncate">Net</th>
                          <th className="py-1.5 px-0 text-center" aria-label="Remove"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {orderLines.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-5 px-2 text-center text-[11px] text-slate-500">
                              {loadingCatalog
                                ? 'Loading products for this seller…'
                                : catalogProducts.length === 0
                                ? 'This seller has no published products yet.'
                                : 'Type to search and select products from this seller.'}
                            </td>
                          </tr>
                        ) : (
                          orderLines.map((line, idx) => {
                            const { lineTotal } = computeLineAmounts(line);
                            return (
                              <tr key={line.id} className="border-b border-slate-300 last:border-b-0 bg-white">
                                <td className="p-0 border-r border-slate-300 align-middle">
                                  <ProductAutocomplete
                                    compact
                                    allowCustom={false}
                                    value={line.name}
                                    products={catalogProducts}
                                    mode="sales"
                                    currency={currency}
                                    placeholder="Select…"
                                    onTextChange={(text) =>
                                      updateOrderLine(idx, {
                                        name: text,
                                        productId:
                                          line.productId &&
                                          catalogProducts.find((p) => p.id === line.productId)?.name === text
                                            ? line.productId
                                            : undefined,
                                      })
                                    }
                                    onSelectProduct={(product) => selectProductForLine(idx, product)}
                                  />
                                </td>
                                <td className="p-0 border-r border-slate-300 align-middle">
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={line.salePrice}
                                    onChange={(e) =>
                                      updateOrderLine(idx, { salePrice: Number(e.target.value) })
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
                                    onChange={(e) =>
                                      updateOrderLine(idx, { quantity: Number(e.target.value) })
                                    }
                                    className="compact-num-input w-full min-w-0 px-0.5 py-1.5 text-[10px] text-right font-mono tabular-nums bg-transparent border-0 rounded-none focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                                  />
                                </td>
                                <td className="p-0 border-r border-slate-300 align-middle">
                                  <input
                                    type="number"
                                    min="0"
                                    max="100"
                                    step="0.01"
                                    value={line.discountPercent}
                                    onChange={(e) =>
                                      updateOrderLine(idx, {
                                        discountPercent: Math.min(
                                          100,
                                          Math.max(0, Number(e.target.value) || 0)
                                        ),
                                      })
                                    }
                                    className="compact-num-input w-full min-w-0 px-0.5 py-1.5 text-[10px] text-right font-mono tabular-nums bg-transparent border-0 rounded-none focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                                  />
                                </td>
                                <td className="px-0.5 py-1.5 border-r border-slate-300 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap overflow-hidden align-middle">
                                  {formatCurrency(lineTotal, currency)}
                                </td>
                                <td className="p-0 text-center align-middle">
                                  <button
                                    type="button"
                                    onClick={() => removeOrderLine(idx)}
                                    className="text-slate-400 hover:text-red-600 w-full h-full py-1.5 inline-flex items-center justify-center"
                                    title="Remove row"
                                    aria-label="Remove row"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                      {orderLines.length > 0 && (
                        <tfoot>
                          <tr className="bg-slate-50/70 border-t border-slate-300">
                            <td colSpan={6} className="px-2 py-1.5 text-right text-[10px] font-mono tabular-nums text-slate-600">
                              Items: {orderLines.filter((l) => l.name.trim()).length}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  {/* Desktop table */}
                  <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 text-left">Product</th>
                          <th className="py-2.5 px-2 text-right w-20">Qty</th>
                          <th className="py-2.5 px-2 text-right w-28">Sales Price</th>
                          <th className="py-2.5 px-2 text-right w-20">Disc%</th>
                          <th className="py-2.5 px-3 text-right w-28">Line Total</th>
                          <th className="py-2.5 px-2 w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {orderLines.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-8 px-4 text-center text-slate-500">
                              {loadingCatalog
                                ? 'Loading products for this seller…'
                                : catalogProducts.length === 0
                                ? 'This seller has no published products yet.'
                                : 'Type to search and select products from this seller.'}
                            </td>
                          </tr>
                        ) : (
                          orderLines.map((line, idx) => {
                            const { lineTotal } = computeLineAmounts(line);
                            return (
                              <tr key={line.id}>
                                <td className="p-2 min-w-[200px] align-top">
                                  <ProductAutocomplete
                                    allowCustom={false}
                                    value={line.name}
                                    products={catalogProducts}
                                    mode="sales"
                                    currency={currency}
                                    placeholder="Select seller product…"
                                    onTextChange={(text) =>
                                      updateOrderLine(idx, {
                                        name: text,
                                        productId:
                                          line.productId &&
                                          catalogProducts.find((p) => p.id === line.productId)?.name === text
                                            ? line.productId
                                            : undefined,
                                      })
                                    }
                                    onSelectProduct={(product) => selectProductForLine(idx, product)}
                                  />
                                </td>
                                <td className="p-2 align-top">
                                  <input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    value={line.quantity}
                                    onChange={(e) =>
                                      updateOrderLine(idx, { quantity: Number(e.target.value) })
                                    }
                                    className="w-full px-2 py-1.5 border border-slate-200 rounded text-right font-mono tabular-nums"
                                  />
                                </td>
                                <td className="p-2 align-top">
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={line.salePrice}
                                    onChange={(e) =>
                                      updateOrderLine(idx, { salePrice: Number(e.target.value) })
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
                                    value={line.discountPercent}
                                    onChange={(e) =>
                                      updateOrderLine(idx, {
                                        discountPercent: Math.min(
                                          100,
                                          Math.max(0, Number(e.target.value) || 0)
                                        ),
                                      })
                                    }
                                    className="w-full px-2 py-1.5 border border-slate-200 rounded text-right font-mono tabular-nums"
                                  />
                                </td>
                                <td className="p-3 align-top text-right font-mono tabular-nums font-medium text-slate-900">
                                  {formatCurrency(lineTotal, currency)}
                                </td>
                                <td className="p-2 align-top text-center">
                                  <button
                                    type="button"
                                    onClick={() => removeOrderLine(idx)}
                                    className="text-slate-400 hover:text-red-600 p-1"
                                    title="Remove row"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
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
              </div>

              {/* Delivery Details & Summary */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-8 space-y-4">
                    <div className="flex items-center gap-2">
                      <ClipboardList className="w-4 h-4 text-slate-500" />
                      <h2 className="text-sm font-semibold text-slate-900">
                        Order & Delivery Details
                      </h2>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Your Business Name
                        </label>
                        <input
                          type="text"
                          required
                          value={buyerBusinessName}
                          onChange={(e) => setBuyerBusinessName(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Your Phone
                        </label>
                        <input
                          type="tel"
                          value={buyerPhone}
                          onChange={(e) => setBuyerPhone(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Delivery Address
                        </label>
                        <textarea
                          rows={2}
                          required
                          value={buyerAddress}
                          onChange={(e) => setBuyerAddress(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Notes (Optional)
                        </label>
                        <textarea
                          rows={2}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Delivery timing or special request"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-4 flex flex-col justify-between gap-4 lg:border-l lg:border-slate-200 lg:pl-6">
                    <div className="space-y-2 text-sm">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Order Summary
                      </h3>
                      <div className="flex items-center justify-between text-slate-600">
                        <span>Items</span>
                        <span className="font-mono tabular-nums">
                          {computedSummary.validItems.length}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-600">
                        <span>Subtotal</span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(computedSummary.grossTotal, currency)}
                        </span>
                      </div>
                      {computedSummary.discountTotal > 0 && (
                        <div className="flex items-center justify-between text-slate-600">
                          <span>Discounts</span>
                          <span className="font-mono tabular-nums">
                            -{formatCurrency(computedSummary.discountTotal, currency)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between font-semibold text-slate-900 text-base pt-2 border-t border-slate-200">
                        <span>Order Total</span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(computedSummary.orderTotal, currency)}
                        </span>
                      </div>
                    </div>

                    {computedSummary.hasUnmatchedLines && (
                      <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
                        Select products from the chosen seller&apos;s catalog list. Unmatched entries are excluded.
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={computedSummary.validItems.length === 0 || submitting}
                      className="w-full py-2.5 px-4 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:bg-slate-300 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <Send className="w-4 h-4" />
                      {submitting ? 'Submitting…' : 'Submit Online Order'}
                    </button>
                  </div>
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      {tab === 'sent' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Sent Orders</h2>
          </div>
          {sentOrders.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">
              You have not placed any online orders yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {sentOrders.map((order) => (
                <div key={order.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-sm font-semibold text-slate-900">
                          {order.orderNumber}
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[11px] font-medium rounded border capitalize ${STATUS_STYLES[order.status]}`}
                        >
                          {order.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">
                        To: <span className="font-medium text-slate-900">{order.wholesalerName}</span>
                        {order.wholesalerPhone ? ` · ${order.wholesalerPhone}` : ''}
                        {order.wholesalerAddress ? ` · ${order.wholesalerAddress}` : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                        {formatCurrency(order.totalAmount, currency)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {order.createdAt.slice(0, 16).replace('T', ' ')}
                      </p>
                    </div>
                  </div>
                  <div className="text-xs text-slate-600 space-y-1 bg-slate-50 rounded-lg p-3">
                    {order.items.map((item, idx) => (
                      <div
                        key={`${item.productId}-${idx}`}
                        className="flex items-center justify-between gap-2"
                      >
                        <span>
                          {item.name} × {item.quantity}
                          {item.discountPercent && item.discountPercent > 0
                            ? ` (${item.discountPercent}% disc)`
                            : ''}
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(item.lineTotal, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={buildOrderWhatsAppUrl(order, currency)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 inline-flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp Wholesaler
                    </a>
                    {order.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => updateOnlineOrderStatus(order.id, 'cancelled')}
                        className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50"
                      >
                        Cancel Order
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'incoming' && isWholesaler && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Incoming Orders</h2>
          </div>
          {incomingOrders.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">
              No incoming orders received yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {incomingOrders.map((order) => (
                <div key={order.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-sm font-semibold text-slate-900">
                          {order.orderNumber}
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[11px] font-medium rounded border capitalize ${STATUS_STYLES[order.status]}`}
                        >
                          {order.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">
                        From:{' '}
                        <span className="font-medium text-slate-900">{order.buyerBusinessName}</span>
                        {order.buyerPhone ? ` · ${order.buyerPhone}` : ''}
                        {order.buyerAddress ? ` · ${order.buyerAddress}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {order.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              requestInvoiceFromOrder(order);
                              onNavigate?.('sales');
                            }}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 inline-flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => updateOnlineOrderStatus(order.id, 'cancelled')}
                            className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 inline-flex items-center gap-1.5"
                          >
                            <X className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </>
                      )}
                      {order.status === 'confirmed' && (
                        <button
                          type="button"
                          onClick={() => {
                            requestInvoiceFromOrder(order);
                            onNavigate?.('sales');
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 inline-flex items-center gap-1.5"
                        >
                          <ClipboardList className="w-3.5 h-3.5" />
                          Create Invoice
                        </button>
                      )}
                      <span className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                        {formatCurrency(order.totalAmount, currency)}
                      </span>
                    </div>
                  </div>
                  <div className="text-xs text-slate-600 space-y-1 bg-slate-50 rounded-lg p-3">
                    {order.items.map((item, idx) => (
                      <div
                        key={`${item.productId}-${idx}`}
                        className="flex items-center justify-between gap-2"
                      >
                        <span>
                          {item.name} × {item.quantity}
                          {item.discountPercent && item.discountPercent > 0
                            ? ` (${item.discountPercent}% disc)`
                            : ''}
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(item.lineTotal, currency)}
                        </span>
                      </div>
                    ))}
                    {order.notes && (
                      <p className="pt-2 border-t border-slate-200 text-slate-500">
                        Note: {order.notes}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

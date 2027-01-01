import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatCurrency } from '../lib/accountingEngine';
import type { Product } from '../types/accounting';

interface Props {
  value: string;
  products: Product[];
  mode: 'sales' | 'purchases';
  currency: string;
  placeholder?: string;
  required?: boolean;
  compact?: boolean;
  allowCustom?: boolean;
  onTextChange: (text: string) => void;
  onSelectProduct: (product: Product) => void;
}

function useMinSearchChars(): number {
  const getMinChars = () => {
    if (typeof window === 'undefined') return 2;
    return window.matchMedia('(max-width: 639px)').matches ? 3 : 2;
  };

  const [minChars, setMinChars] = useState<number>(getMinChars);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const handleChange = () => setMinChars(mq.matches ? 3 : 2);
    handleChange();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', handleChange);
      return () => mq.removeEventListener('change', handleChange);
    }
    mq.addListener(handleChange);
    return () => mq.removeListener(handleChange);
  }, []);

  return minChars;
}

export function ProductAutocomplete({
  value,
  products,
  mode,
  currency,
  placeholder = 'Type product name…',
  required = false,
  compact = false,
  allowCustom = true,
  onTextChange,
  onSelectProduct,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const minChars = useMinSearchChars();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);

  const trimmedQuery = value.trim().toLowerCase();
  const meetsMinChars = trimmedQuery.length >= minChars;

  const suggestions = useMemo(() => {
    if (!meetsMinChars) return [];
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(trimmedQuery) ||
          (p.categoryName || '').toLowerCase().includes(trimmedQuery)
      )
      .slice(0, 12);
  }, [products, trimmedQuery, meetsMinChars]);

  const updatePosition = () => {
    const el = inputRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxW = Math.max(200, window.innerWidth - 16);
    const width = Math.min(Math.max(rect.width, 260), maxW);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setCoords({
      top: rect.bottom + 4,
      left,
      width,
    });
  };

  useEffect(() => {
    if (!meetsMinChars && open) {
      setOpen(false);
      return;
    }
    if (!open) return;
    updatePosition();
    const onScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, value, meetsMinChars]);

  const handleSelect = (product: Product) => {
    onSelectProduct(product);
    setOpen(false);
    setActiveIndex(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!meetsMinChars) {
      if (e.key === 'Escape') setOpen(false);
      return;
    }
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      updatePosition();
      return;
    }
    if (!open || suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = suggestions[activeIndex];
      if (target) handleSelect(target);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        required={required}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        onFocus={() => {
          if (value.trim().length >= minChars) {
            setOpen(true);
            setActiveIndex(0);
            updatePosition();
          } else {
            setOpen(false);
          }
        }}
        onBlur={() => {
          setOpen(false);
        }}
        onChange={(e) => {
          const nextValue = e.target.value;
          onTextChange(nextValue);
          const shouldOpen = nextValue.trim().length >= minChars;
          setOpen(shouldOpen);
          if (shouldOpen) {
            setActiveIndex(0);
            updatePosition();
          }
        }}
        onKeyDown={handleKeyDown}
        className={
          compact
            ? 'w-full min-w-0 px-1 py-1.5 text-[10px] leading-tight border-0 bg-transparent rounded-none text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600'
            : 'w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600'
        }
      />
      {open &&
        meetsMinChars &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <ul
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              maxWidth: 'calc(100vw - 24px)',
              zIndex: 9999,
            }}
            className="bg-white border border-slate-200 rounded-lg shadow-lg max-h-60 overflow-y-auto py-1 text-xs"
          >
            {suggestions.length === 0 ? (
              <li className="px-3 py-2 text-slate-500">
                {allowCustom
                  ? <>No matching products. Keep typing to use &quot;{value}&quot; as a custom item.</>
                  : 'No matching products found for the selected seller.'}
              </li>
            ) : (
              suggestions.map((p, i) => {
                const isActive = i === activeIndex;
                const price = mode === 'sales' ? p.salePrice : p.costPrice;
                return (
                  <li
                    key={p.id}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelect(p);
                    }}
                    onMouseEnter={() => setActiveIndex(i)}
                    className={`px-3 py-2 cursor-pointer flex items-center justify-between gap-3 ${
                      isActive ? 'bg-teal-50 text-teal-900' : 'text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{p.name}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {p.categoryName || 'General'}
                        {p.trackInventory ? ` · Qty: ${p.stockQty}` : ''}
                        {mode === 'sales' && p.discountPercent ? ` · ${p.discountPercent}% disc` : ''}
                      </div>
                    </div>
                    <div className="font-mono tabular-nums font-medium text-slate-900 shrink-0">
                      {formatCurrency(price, currency)}
                    </div>
                  </li>
                );
              })
            )}
          </ul>,
          document.body
        )}
    </>
  );
}

import React, { useState } from 'react';
import { Store, ChevronDown } from 'lucide-react';

/**
 * Single-button Store filter dropdown that collapses per-store pills into an expandable list.
 */
export default function StoreFilterDropdown({
  stores = [],
  value = 'all',
  onChange,
  allStats = null,
  renderBadge = null,
  renderMeta = null,
  darkContainer = false
}) {
  const [open, setOpen] = useState(false);

  if (stores.length === 0) return null;

  const selectedStore = stores.find((st) => String(st.store_id) === String(value)) || null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full sm:w-auto min-w-[240px] text-left px-3.5 py-2.5 rounded-xl border shadow-xs flex items-center justify-between gap-3 cursor-pointer transition bg-zinc-950 text-white hover:bg-zinc-900 ${
          darkContainer ? 'border-amber-500/50' : 'border-amber-500/40'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Store className="w-[18px] h-[18px] text-amber-400 shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-[13px] shrink-0">Store</span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-zinc-800 text-amber-300 truncate">
              {selectedStore ? `[${selectedStore.store_code}] ${selectedStore.store_name}` : `All Stores (${stores.length})`}
            </span>
          </div>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-amber-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="mt-1.5 bg-white border border-zinc-200 rounded-xl shadow-lg p-1.5 space-y-1 max-h-72 overflow-y-auto z-30">
          <button
            type="button"
            onClick={() => {
              onChange?.('all');
              setOpen(false);
            }}
            className={`w-full text-left px-3 py-2 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2 cursor-pointer transition ${
              value === 'all'
                ? 'bg-zinc-900 text-amber-300 font-semibold'
                : 'hover:bg-zinc-100 text-zinc-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-zinc-800 text-amber-300 shrink-0">
                ALL
              </span>
              <span className="font-semibold">All Stores ({stores.length})</span>
            </div>
            {allStats && <span className="text-[11px] font-semibold">{allStats}</span>}
          </button>

          {stores.map((st) => {
            const selected = String(value) === String(st.store_id);
            return (
              <button
                key={st.store_id}
                type="button"
                onClick={() => {
                  onChange?.(String(st.store_id));
                  setOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2 cursor-pointer transition ${
                  selected
                    ? 'bg-zinc-900 text-amber-300 font-semibold'
                    : 'hover:bg-zinc-100 text-zinc-800'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded shrink-0 ${
                      selected ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-900 text-amber-300'
                    }`}
                  >
                    [{st.store_code}]
                  </span>
                  <span className="font-semibold truncate">{st.store_name}</span>
                  {renderBadge?.(st)}
                </div>
                {renderMeta && (
                  <div className={`text-[11px] shrink-0 ${selected ? 'text-amber-200/90' : 'text-zinc-500'}`}>
                    {renderMeta(st, selected)}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

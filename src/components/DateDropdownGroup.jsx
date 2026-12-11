import React, { useEffect, useState } from 'react';
import { getCurrentDateParts, getTimeBoundedDateOptions } from '../api';

export default function DateDropdownGroup({
  value,
  onChange,
  showDay = true,
  showMonth = true,
  label = '',
  minYear = 2000,
  allowFuture = false
}) {
  const [nowParts, setNowParts] = useState(() => getCurrentDateParts());

  // Automatically advance unlocked day / month / year when real wall-clock crosses midnight
  useEffect(() => {
    const syncToday = () => {
      const next = getCurrentDateParts();
      setNowParts((prev) => (prev.iso === next.iso ? prev : next));
    };
    const timer = setInterval(syncToday, 30000);
    window.addEventListener('focus', syncToday);
    document.addEventListener('visibilitychange', syncToday);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', syncToday);
      document.removeEventListener('visibilitychange', syncToday);
    };
  }, []);

  const { yr, mon, day, yearOptions, monthOptions, dayOptions, normalizedValue } = getTimeBoundedDateOptions(value, {
    showDay,
    showMonth,
    minYear,
    allowFuture,
    nowParts
  });

  useEffect(() => {
    if (value && normalizedValue !== String(value)) {
      onChange(normalizedValue);
    }
  }, [value, normalizedValue, onChange]);

  const emit = (nextYr, nextMon, nextDay) => {
    const nextRaw =
      !showDay && !showMonth ? String(nextYr) : !showDay ? `${nextYr}-${nextMon}` : `${nextYr}-${nextMon}-${nextDay}`;
    const bounded = getTimeBoundedDateOptions(nextRaw, {
      showDay,
      showMonth,
      minYear,
      allowFuture,
      nowParts: getCurrentDateParts()
    });
    onChange(bounded.normalizedValue);
  };

  const selectCls =
    'bg-zinc-900 border border-zinc-700 hover:border-amber-500/60 text-white rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none cursor-pointer';

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      {label && <span className="text-[11px] font-semibold text-zinc-400 mr-0.5">{label}</span>}
      {showDay && (
        <select value={day} onChange={(e) => emit(yr, mon, e.target.value)} className={selectCls} aria-label="Day">
          {dayOptions.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      )}
      {showMonth && (
        <select value={mon} onChange={(e) => emit(yr, e.target.value, day)} className={selectCls} aria-label="Month">
          {monthOptions.map((m) => (
            <option key={m.val} value={m.val}>
              {m.label}
            </option>
          ))}
        </select>
      )}
      <select value={yr} onChange={(e) => emit(e.target.value, mon, day)} className={selectCls} aria-label="Year">
        {yearOptions.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
    </div>
  );
}

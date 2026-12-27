import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock, X } from 'lucide-react';
import type { Language } from '../types/trip';
import { useModalBackHandler } from '../utils/backNavigation';

const ITEM_HEIGHT = 40;

interface TimePickerFieldProps {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  label?: string;
  separator?: 'h' | ':';
  minuteStep?: 1 | 5;
  referenceStartTime?: string;
  allowClear?: boolean;
  lang?: Language;
  className?: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseTimeValue(
  raw: string | undefined,
  fallbackH = 10,
  fallbackM = 0
): { h: number; m: number; valid: boolean } {
  if (!raw) return { h: fallbackH, m: fallbackM, valid: false };
  const match = raw.trim().match(/^(\d{1,2})\s*[h:]\s*(\d{1,2})?/i);
  if (!match) return { h: fallbackH, m: fallbackM, valid: false };
  const h = Number(match[1]);
  const m = match[2] !== undefined ? Number(match[2]) : 0;
  if (
    Number.isFinite(h) &&
    h >= 0 &&
    h <= 23 &&
    Number.isFinite(m) &&
    m >= 0 &&
    m <= 59
  ) {
    return { h, m, valid: true };
  }
  return { h: fallbackH, m: fallbackM, valid: false };
}

function formatTimeValue(h: number, m: number, separator: 'h' | ':'): string {
  return `${pad2(h)}${separator}${pad2(m)}`;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

export function TimePickerField({
  id,
  value,
  onChange,
  placeholder = '10h00',
  label,
  separator = 'h',
  minuteStep = 5,
  referenceStartTime,
  allowClear = false,
  lang = 'fr',
  className = '',
}: TimePickerFieldProps) {
  const [open, setOpen] = useState(false);

  const minutesList = useMemo(
    () =>
      minuteStep === 1
        ? Array.from({ length: 60 }, (_, i) => i)
        : Array.from({ length: 12 }, (_, i) => i * 5),
    [minuteStep]
  );

  const initialParsed = useMemo(() => {
    const parsed = parseTimeValue(value);
    if (parsed.valid) return parsed;
    if (referenceStartTime) {
      const ref = parseTimeValue(referenceStartTime, 10, 0);
      if (ref.valid) {
        const total = (ref.h * 60 + ref.m + 60) % (24 * 60);
        return { h: Math.floor(total / 60), m: total % 60, valid: false };
      }
    }
    return parseTimeValue(placeholder, 10, 0);
  }, [value, referenceStartTime, placeholder]);

  const snapMinute = (m: number): number => {
    if (minuteStep === 1) return Math.min(59, Math.max(0, m));
    const snapped = Math.round(m / 5) * 5;
    return snapped >= 60 ? 55 : Math.max(0, snapped);
  };

  const [draftH, setDraftH] = useState<number>(initialParsed.h);
  const [draftM, setDraftM] = useState<number>(() => snapMinute(initialParsed.m));

  const wheelHRef = useRef<HTMLDivElement | null>(null);
  const wheelMRef = useRef<HTMLDivElement | null>(null);
  const scrollTimerH = useRef<number | null>(null);
  const scrollTimerM = useRef<number | null>(null);

  useModalBackHandler(open, () => setOpen(false));

  const openPicker = () => {
    const parsed = parseTimeValue(value);
    let h = initialParsed.h;
    let m = initialParsed.m;
    if (parsed.valid) {
      h = parsed.h;
      m = parsed.m;
    } else if (referenceStartTime) {
      const ref = parseTimeValue(referenceStartTime, 10, 0);
      if (ref.valid) {
        const total = (ref.h * 60 + ref.m + 60) % (24 * 60);
        h = Math.floor(total / 60);
        m = total % 60;
      }
    }
    const snappedM = snapMinute(m);
    setDraftH(h);
    setDraftM(snappedM);
    setOpen(true);
  };

  // Position wheels immediately on open
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      if (wheelHRef.current) {
        wheelHRef.current.scrollTo({ top: draftH * ITEM_HEIGHT, behavior: 'auto' });
      }
      if (wheelMRef.current) {
        const mIdx = Math.max(0, minutesList.indexOf(draftM));
        wheelMRef.current.scrollTo({ top: mIdx * ITEM_HEIGHT, behavior: 'auto' });
      }
    });
    return () => {
      window.cancelAnimationFrame(raf);
      if (scrollTimerH.current !== null) window.clearTimeout(scrollTimerH.current);
      if (scrollTimerM.current !== null) window.clearTimeout(scrollTimerM.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const scrollToHour = (h: number) => {
    setDraftH(h);
    wheelHRef.current?.scrollTo({ top: h * ITEM_HEIGHT, behavior: 'smooth' });
  };

  const scrollToMinute = (m: number) => {
    setDraftM(m);
    const idx = Math.max(0, minutesList.indexOf(m));
    wheelMRef.current?.scrollTo({ top: idx * ITEM_HEIGHT, behavior: 'smooth' });
  };

  const handleScrollH = () => {
    if (scrollTimerH.current !== null) window.clearTimeout(scrollTimerH.current);
    scrollTimerH.current = window.setTimeout(() => {
      const el = wheelHRef.current;
      if (!el) return;
      const idx = Math.min(23, Math.max(0, Math.round(el.scrollTop / ITEM_HEIGHT)));
      setDraftH(idx);
    }, 55);
  };

  const handleScrollM = () => {
    if (scrollTimerM.current !== null) window.clearTimeout(scrollTimerM.current);
    scrollTimerM.current = window.setTimeout(() => {
      const el = wheelMRef.current;
      if (!el) return;
      const idx = Math.min(
        minutesList.length - 1,
        Math.max(0, Math.round(el.scrollTop / ITEM_HEIGHT))
      );
      setDraftM(minutesList[idx]);
    }, 55);
  };

  const applyDurationFromRef = (deltaMinutes: number) => {
    const ref = parseTimeValue(referenceStartTime, 10, 0);
    const total = (ref.h * 60 + ref.m + deltaMinutes) % (24 * 60);
    const nextH = Math.floor(total / 60);
    const nextM = snapMinute(total % 60);
    setDraftH(nextH);
    setDraftM(nextM);
    wheelHRef.current?.scrollTo({ top: nextH * ITEM_HEIGHT, behavior: 'smooth' });
    const mIdx = Math.max(0, minutesList.indexOf(nextM));
    wheelMRef.current?.scrollTo({ top: mIdx * ITEM_HEIGHT, behavior: 'smooth' });
  };

  const handleConfirm = () => {
    onChange(formatTimeValue(draftH, draftM, separator));
    setOpen(false);
  };

  const handleClear = () => {
    onChange('');
    setOpen(false);
  };

  const refParsed = referenceStartTime ? parseTimeValue(referenceStartTime) : null;
  const showDurations = Boolean(refParsed?.valid);

  const modal = open ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label || (lang === 'fr' ? 'Choisir un horaire' : 'Pick a time')}
      className="fixed inset-0 z-[90] flex items-end justify-center bg-[#143B2B]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div
        className="w-full max-w-sm overflow-hidden rounded-t-3xl border border-[#ECE7DE] bg-[#FAF8F4] shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2.5 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-[#D8CEBE]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#ECE7DE] bg-white px-5 pt-3 pb-3">
          <div>
            <p className="text-[10.5px] font-medium uppercase tracking-wider text-[#8F7038]">
              {label || (lang === 'fr' ? 'Horaire' : 'Time')}
            </p>
            <p className="font-editorial text-[24px] font-medium leading-tight tabular-nums text-[#143B2B]">
              {formatTimeValue(draftH, draftM, separator)}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {allowClear && value.trim().length > 0 && (
              <button
                type="button"
                onClick={handleClear}
                className="rounded-full border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-1 text-[11px] font-normal text-[#7C2D36] transition hover:border-[#7C2D36]/40"
              >
                {lang === 'fr' ? 'Effacer' : 'Clear'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={lang === 'fr' ? 'Fermer' : 'Close'}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4] text-[#5F7067] hover:text-[#143B2B]"
            >
              <X className="h-4 w-4 stroke-[1.6]" />
            </button>
          </div>
        </div>

        <div className="space-y-3.5 px-5 py-4">
          {/* Quick duration pills when editing an end time */}
          {showDurations && (
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: '+30 min', mins: 30 },
                { label: '+1h', mins: 60 },
                { label: '+1h30', mins: 90 },
                { label: '+2h', mins: 120 },
              ].map((d) => (
                <button
                  key={d.mins}
                  type="button"
                  onClick={() => applyDurationFromRef(d.mins)}
                  className="rounded-full border border-[#E2D9C8] bg-white py-1.5 text-[11.5px] font-medium text-[#143B2B] transition hover:border-[#143B2B] active:bg-[#143B2B] active:text-[#FAF8F4]"
                >
                  {d.label}
                </button>
              ))}
            </div>
          )}

          {/* Dual scroll wheels */}
          <div className="relative grid h-[200px] grid-cols-[1fr_28px_1fr] items-center overflow-hidden rounded-2xl border border-[#ECE7DE] bg-white px-3">
            {/* Highlighted center band */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 left-2.5 top-1/2 h-[40px] -translate-y-1/2 rounded-xl border border-[#E5DCCB] bg-[#F4F0E8]"
            />

            {/* Top & bottom subtle fade */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-10 h-12 bg-gradient-to-b from-white via-white/75 to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-12 bg-gradient-to-t from-white via-white/75 to-transparent"
            />

            {/* Hours wheel */}
            <div
              ref={wheelHRef}
              onScroll={handleScrollH}
              className="no-scrollbar relative z-20 h-[200px] snap-y snap-mandatory overflow-y-auto py-[80px]"
            >
              {HOURS.map((h) => {
                const selected = h === draftH;
                return (
                  <button
                    key={h}
                    type="button"
                    onClick={() => scrollToHour(h)}
                    className={`flex h-[40px] w-full snap-center items-center justify-center tabular-nums transition-all ${
                      selected
                        ? 'text-[22px] font-semibold text-[#143B2B]'
                        : 'text-[17px] font-light text-[#8A9690]'
                    }`}
                  >
                    {pad2(h)}
                  </button>
                );
              })}
            </div>

            {/* Separator */}
            <div className="relative z-20 text-center text-[19px] font-semibold text-[#B39258]">
              {separator}
            </div>

            {/* Minutes wheel */}
            <div
              ref={wheelMRef}
              onScroll={handleScrollM}
              className="no-scrollbar relative z-20 h-[200px] snap-y snap-mandatory overflow-y-auto py-[80px]"
            >
              {minutesList.map((m) => {
                const selected = m === draftM;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => scrollToMinute(m)}
                    className={`flex h-[40px] w-full snap-center items-center justify-center tabular-nums transition-all ${
                      selected
                        ? 'text-[22px] font-semibold text-[#143B2B]'
                        : 'text-[17px] font-light text-[#8A9690]'
                    }`}
                  >
                    {pad2(m)}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={handleConfirm}
            className="w-full rounded-2xl bg-[#143B2B] py-3 text-[13px] font-medium text-[#FAF8F4] shadow-[0_3px_10px_rgba(20,59,43,0.18)] transition hover:bg-[#1E543E] active:scale-[0.99]"
          >
            {lang === 'fr' ? 'Valider l’horaire' : 'Confirm time'}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        id={id}
        type="button"
        onClick={openPicker}
        className={`flex w-full items-center justify-between gap-1.5 rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-left tabular-nums transition hover:border-[#B39258] focus:border-[#143B2B] focus:outline-none ${className}`}
      >
        <span className={value ? 'text-[#143B2B]' : 'text-[#5F7067]/55'}>
          {value || placeholder}
        </span>
        <Clock className="h-3.5 w-3.5 shrink-0 stroke-[1.6] text-[#B39258]" />
      </button>

      {modal &&
        (typeof document !== 'undefined' ? createPortal(modal, document.body) : modal)}
    </>
  );
}

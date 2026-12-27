import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Check,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  Ticket,
  TrainFront,
  Trash2,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { formatCurrencyAmount } from '../data/currencies';
import {
  getTransportModeLabel,
  isValidTransportMode,
} from '../data/transports';
import {
  getBookingLabel,
  getCategoryLabel,
  getDayLabel,
  UI_TEXT,
} from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import type {
  BookingStatus,
  Expense,
  ExpenseCategory,
  StepExpenseItem,
  TransportMode,
  TripStep,
} from '../types/trip';
import { useModalBackHandler } from '../utils/backNavigation';
import { formatExpensePeopleLabel } from '../utils/expensePeople';
import { ExpenseModal } from './ExpenseModal';
import { TransportModeIcon } from './TransportModeIcon';

const BOOKING_STYLE: Record<BookingStatus, string> = {
  a_reserver: 'border-[#B39258]/50 bg-[#F8F3E9] text-[#83662F]',
  reserve: 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]',
  sur_place: 'border-[#ECE7DE] bg-[#F4F0E8] text-[#143B2B]',
  entree_libre: 'border-[#ECE7DE] bg-white text-[#5F7067]',
};

function buildMapsUrl(
  step: TripStep,
  destination: string,
  isLondonDefault?: boolean
): string {
  const raw = (step.location || step.title).trim();
  const segments = raw.split('→').map((s) => s.trim()).filter(Boolean);
  let target = segments.length > 1 ? segments[segments.length - 1] : raw;

  if (isLondonDefault) {
    if (/casablanca|cmn/i.test(target)) {
      target = 'London Heathrow Airport, UK';
    } else if (!/london|londres|heathrow|uk/i.test(target)) {
      target = `${target}, London, UK`;
    }
  } else if (
    destination &&
    !target.toLowerCase().includes(destination.toLowerCase())
  ) {
    target = target ? `${target}, ${destination}` : destination;
  }

  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    target
  )}&travelmode=transit`;
}

interface StepDetailModalProps {
  step: TripStep;
  index: number;
  total: number;
  onClose: () => void;
  onToggleDone: () => void;
  onCycleBooking: () => void;
  onEdit: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onMoveToDay: (dayId: string) => void;
}

export function StepDetailModal({
  step,
  index,
  total,
  onClose,
  onToggleDone,
  onCycleBooking,
  onEdit,
  onMoveUp,
  onMoveDown,
  onMoveToDay,
}: StepDetailModalProps) {
  const {
    lang,
    days,
    state,
    canEdit,
    addStepExpense,
    updateStepExpense,
    deleteStepExpense,
  } = useTrip();

  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingStepExpense, setEditingStepExpense] = useState<
    StepExpenseItem | undefined
  >(undefined);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const dragStartYRef = useRef<number | null>(null);
  const dragActiveRef = useRef<boolean>(false);
  const lastTouchYRef = useRef<number>(0);
  const lastTouchTimeRef = useRef<number>(0);
  const releaseVelocityRef = useRef<number>(0);
  const currentDragYRef = useRef<number>(0);

  useModalBackHandler(!expenseModalOpen, onClose);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || isClosing) return;
    const target = e.target as Node | null;
    const inHeader = Boolean(headerRef.current && target && headerRef.current.contains(target));
    const atBodyTop = !bodyRef.current || bodyRef.current.scrollTop <= 1;
    if (!inHeader && !atBodyTop) return;

    const y = e.touches[0].clientY;
    const now = Date.now();
    dragStartYRef.current = y;
    lastTouchYRef.current = y;
    lastTouchTimeRef.current = now;
    releaseVelocityRef.current = 0;
    currentDragYRef.current = 0;
    dragActiveRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null || e.touches.length !== 1) return;
    const y = e.touches[0].clientY;
    const now = Date.now();
    const dy = y - dragStartYRef.current;

    if (!dragActiveRef.current) {
      // Only activate swipe-down if moving downward beyond a tiny dead zone
      if (dy < 8) {
        if (dy < -8) {
          dragStartYRef.current = null;
        }
        return;
      }
      const target = e.target as Node | null;
      const inHeader = Boolean(headerRef.current && target && headerRef.current.contains(target));
      if (!inHeader && bodyRef.current && bodyRef.current.scrollTop > 1) {
        dragStartYRef.current = null;
        return;
      }
      dragActiveRef.current = true;
      setIsDragging(true);
    }

    const dt = now - lastTouchTimeRef.current;
    if (dt >= 4) {
      const instantV = (y - lastTouchYRef.current) / dt;
      // Exponential smoothing for stable instantaneous signed velocity (px/ms)
      releaseVelocityRef.current = releaseVelocityRef.current * 0.35 + instantV * 0.65;
      lastTouchYRef.current = y;
      lastTouchTimeRef.current = now;
    }

    const clamped = Math.max(0, dy);
    currentDragYRef.current = clamped;
    setDragY(clamped);
  };

  const handleTouchEnd = () => {
    if (dragStartYRef.current === null) return;
    const finalY = currentDragYRef.current;
    const velocity = releaseVelocityRef.current;
    const pullingBackUp = velocity < -0.1;
    const shouldClose =
      dragActiveRef.current &&
      !pullingBackUp &&
      (finalY > 130 || (finalY > 48 && velocity > 0.45));

    dragStartYRef.current = null;
    dragActiveRef.current = false;
    releaseVelocityRef.current = 0;
    currentDragYRef.current = 0;
    setIsDragging(false);

    if (shouldClose) {
      setIsClosing(true);
      setDragY(window.innerHeight || 600);
      window.setTimeout(() => {
        onClose();
      }, 180);
    } else {
      setDragY(0);
    }
  };

  const t = UI_TEXT[lang];
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const day = days.find((d) => d.id === step.dayId);
  const dayLbl = day ? getDayLabel(day, lang) : null;

  const isMeal = step.kind === 'repas';
  const isTransport = step.kind === 'transport';
  const transportMode: TransportMode = isValidTransportMode(step.transportMode)
    ? step.transportMode
    : 'autre';

  const mapsUrl = buildMapsUrl(
    step,
    state.meta.destination,
    state.meta.isLondonDefault
  );

  const totalCost =
    typeof step.costGbp === 'number'
      ? step.costGbp
      : step.expenses && step.expenses.length > 0
        ? step.expenses.reduce((sum, item) => sum + item.amount, 0)
        : undefined;

  const backdropAlpha = Math.max(0.08, 0.45 * (1 - Math.min(dragY, 320) / 360));

  const modalContent = (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={step.title}
        id={`step-detail-modal-${step.id}`}
        className="fixed inset-0 z-50 flex items-end justify-center p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
        style={{ backgroundColor: `rgba(20, 59, 43, ${backdropAlpha.toFixed(3)})` }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
      <div
        className={`flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-[#ECE7DE] bg-[#FAF8F4] shadow-2xl sm:rounded-3xl ${
          isDragging ? 'transition-none' : 'transition-transform duration-200 ease-out'
        }`}
        style={{
          transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
        }}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        {/* Top drag handle + Header (always draggable to dismiss) */}
        <div ref={headerRef} className="bg-white">
          <div className="flex cursor-grab justify-center pt-2.5 pb-1 touch-none active:cursor-grabbing sm:hidden">
            <span className="h-1 w-10 rounded-full bg-[#D8CEBE]" />
          </div>

          {/* Header */}
          <div className="border-b border-[#ECE7DE] px-5 pt-2.5 pb-4 sm:pt-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {day && dayLbl && (
                <span className="rounded-full bg-[#FAF8F4] px-2.5 py-0.5 text-[10.5px] font-medium uppercase tracking-wider text-[#8F7038] border border-[#ECE7DE]">
                  {lang === 'fr' ? 'J' : 'D'}
                  {day.dayNumber} · {dayLbl.weekdayShort} {dayLbl.dateShort}
                </span>
              )}
              <span className="text-[12px] font-medium tabular-nums text-[#8F7038]">
                {step.timeStart}
                {step.timeEnd ? ` – ${step.timeEnd}` : ''}
              </span>
              {isMeal ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#EFE1C6] px-2 py-0.5 text-[10.5px] font-medium text-[#7A531C]">
                  <UtensilsCrossed className="h-2.5 w-2.5 stroke-[1.7]" />
                  <span>{t.meal}</span>
                </span>
              ) : isTransport ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E4EFE9] px-2 py-0.5 text-[10.5px] font-medium text-[#143B2B]">
                  <TransportModeIcon
                    mode={transportMode}
                    className="h-2.5 w-2.5 stroke-[1.8]"
                  />
                  <span>{getTransportModeLabel(transportMode, lang)}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF5F1] px-2 py-0.5 text-[10.5px] font-medium text-[#143B2B]">
                  <Ticket className="h-2.5 w-2.5 stroke-[1.7]" />
                  <span>{lang === 'fr' ? 'Activité' : 'Activity'}</span>
                </span>
              )}
              {step.isTowerHamletsBenefit && (
                <span className="rounded-full bg-[#F8F3E9] px-2 py-0.5 text-[10.5px] font-medium text-[#83662F]">
                  TH £1
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={lang === 'fr' ? 'Fermer' : 'Close'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4] text-[#5F7067] transition hover:text-[#143B2B]"
            >
              <X className="h-4 w-4 stroke-[1.6]" />
            </button>
          </div>

          <h2
            className={`font-editorial mt-2.5 text-[24px] font-medium leading-snug ${
              step.done ? 'text-[#8A9690]' : 'text-[#143B2B]'
            }`}
          >
            {step.title}
          </h2>

          {/* Quick action bar: Done toggle + Booking status + Edit aligned on 1 row */}
          <div className="mt-3 flex items-center gap-1.5">
            {canEdit ? (
              <button
                type="button"
                id={`detail-done-btn-${step.id}`}
                onClick={onToggleDone}
                aria-pressed={step.done}
                className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-[11.5px] font-medium transition ${
                  step.done
                    ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                    : 'border-[#D8CEBE] bg-[#FAF8F4] text-[#143B2B] hover:border-[#143B2B]'
                }`}
              >
                <Check className="h-3.5 w-3.5 stroke-[2.2]" />
                <span>
                  {step.done
                    ? lang === 'fr'
                      ? 'Fait'
                      : 'Done'
                    : lang === 'fr'
                      ? 'Marquer fait'
                      : 'Mark done'}
                </span>
              </button>
            ) : step.done ? (
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#EEF5F1] px-2.5 py-1 text-[11.5px] font-medium text-[#143B2B]">
                <Check className="h-3 w-3 stroke-[2.2]" />
                <span>{lang === 'fr' ? 'Fait' : 'Done'}</span>
              </span>
            ) : null}

            {canEdit ? (
              <button
                type="button"
                id={`detail-booking-btn-${step.id}`}
                onClick={onCycleBooking}
                className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-[11.5px] font-medium transition ${
                  BOOKING_STYLE[step.bookingStatus]
                }`}
              >
                {getBookingLabel(step.bookingStatus, lang)}
              </button>
            ) : (
              <span
                className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-[11.5px] font-medium ${
                  BOOKING_STYLE[step.bookingStatus]
                }`}
              >
                {getBookingLabel(step.bookingStatus, lang)}
              </span>
            )}

            {canEdit && (
              <button
                type="button"
                id={`detail-edit-btn-${step.id}`}
                onClick={onEdit}
                className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#ECE7DE] bg-white px-2.5 py-1.5 text-[11.5px] font-normal text-[#143B2B] transition hover:border-[#B39258]"
              >
                <Pencil className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                <span>{t.edit}</span>
              </button>
            )}
          </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          ref={bodyRef}
          className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4"
        >
          {/* Location & Maps */}
          {step.location && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#ECE7DE] bg-white px-3.5 py-3">
              <div className="flex min-w-0 items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 stroke-[1.6] text-[#B39258]" />
                <p className="text-[13px] font-light leading-snug text-[#143B2B]">
                  {step.location}
                </p>
              </div>
              <a
                id={`detail-maps-btn-${step.id}`}
                href={mapsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-1.5 text-[11.5px] font-normal text-[#143B2B] transition hover:border-[#B39258]"
              >
                <Navigation className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                <span>{t.maps}</span>
              </a>
            </div>
          )}

          {/* Participants */}
          {step.participants && step.participants.length > 0 && (
            <div className="flex items-center gap-2 rounded-2xl border border-[#ECE7DE] bg-white px-3.5 py-2.5 text-[12.5px] text-[#143B2B]">
              <Users className="h-4 w-4 shrink-0 stroke-[1.6] text-[#B39258]" />
              <span className="font-light text-[#5F7067]">
                {lang === 'fr' ? 'Participants :' : 'Participants:'}
              </span>
              <span className="font-normal">{step.participants.join(', ')}</span>
            </div>
          )}

          {/* Transport / Access */}
          {step.transport && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-[#ECE7DE] bg-white px-3.5 py-3 text-[12.5px] font-light leading-relaxed text-[#5F7067]">
              {isTransport ? (
                <TransportModeIcon
                  mode={transportMode}
                  className="mt-0.5 h-4 w-4 shrink-0 stroke-[1.6] text-[#143B2B]"
                />
              ) : (
                <TrainFront className="mt-0.5 h-4 w-4 shrink-0 stroke-[1.6] text-[#B39258]" />
              )}
              <span>{step.transport}</span>
            </div>
          )}

          {/* Description / Notes */}
          {step.description && (
            <div className="rounded-2xl border border-[#ECE7DE] bg-white px-3.5 py-3">
              <p className="text-[13.5px] font-light leading-[1.65] text-[#143B2B]/90 whitespace-pre-line">
                {step.description}
              </p>
            </div>
          )}

          {/* Expenses section */}
          <div className="rounded-2xl border border-[#ECE7DE] bg-white px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-[#8F7038]">
                {lang === 'fr' ? 'Dépenses liées' : 'Linked expenses'}
              </span>
              {typeof totalCost === 'number' && (
                <span className="text-[13px] font-medium tabular-nums text-[#143B2B]">
                  {totalCost === 0
                    ? t.free
                    : formatCurrencyAmount(
                        totalCost,
                        state.currencies.tripCurrency,
                        locale
                      )}
                </span>
              )}
            </div>

            {step.expenses && step.expenses.length > 0 ? (
              <div className="mt-2 divide-y divide-[#F2EDE4]">
                {step.expenses.map((item, itemIdx) => {
                  const who = formatExpensePeopleLabel(item, lang);
                  const stepDefaultCat =
                    step.kind === 'transport'
                      ? 'transports'
                      : step.kind === 'repas'
                        ? 'repas'
                        : 'activites';
                  const showCat = Boolean(
                    item.category && item.category !== stepDefaultCat
                  );
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 py-2 text-[12.5px]"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="truncate font-normal text-[#143B2B]">
                          {item.label ||
                            `${lang === 'fr' ? 'Dépense' : 'Expense'} ${itemIdx + 1}`}
                        </span>
                        {showCat && item.category && (
                          <span className="rounded-full bg-[#EEF5F1] px-2 py-0.5 text-[10.5px] font-normal text-[#143B2B]">
                            {getCategoryLabel(item.category, lang)}
                          </span>
                        )}
                        {item.paymentMethod && (
                          <span className="rounded-full bg-[#F5F1E8] px-2 py-0.5 text-[10.5px] font-light text-[#8F7038]">
                            {item.paymentMethod}
                          </span>
                        )}
                        {who && (
                          <span className="rounded-full bg-[#F5F1E8] px-2 py-0.5 text-[10.5px] font-light text-[#5F7067]">
                            {who}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="font-normal tabular-nums text-[#143B2B]">
                          {formatCurrencyAmount(
                            item.amount,
                            state.currencies.tripCurrency,
                            locale
                          )}
                        </span>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStepExpense(item);
                                setExpenseModalOpen(true);
                              }}
                              aria-label={
                                lang === 'fr'
                                  ? 'Modifier la dépense'
                                  : 'Edit expense'
                              }
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#ECE7DE] bg-[#FAF8F4] text-[#143B2B] hover:border-[#B39258]"
                            >
                              <Pencil className="h-3.5 w-3.5 stroke-[1.5]" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteStepExpense(step.id, item.id)}
                              aria-label={
                                lang === 'fr'
                                  ? 'Supprimer la dépense'
                                  : 'Delete expense'
                              }
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#7C2D36]/20 bg-[#FCF5F5] text-[#7C2D36]"
                            >
                              <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="mt-1.5 text-[12px] font-light text-[#5F7067]">
                {lang === 'fr'
                  ? 'Aucune dépense enregistrée pour cette étape.'
                  : 'No expenses recorded for this step.'}
              </p>
            )}

            {step.costNote && (
              <p className="mt-2 text-[11.5px] font-light text-[#83662F]">
                {step.costNote}
              </p>
            )}
          </div>

          {/* Reorder / Move day controls (editors) */}
          {canEdit && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#ECE7DE] bg-white px-3.5 py-2.5">
              <span className="text-[11.5px] font-light text-[#5F7067]">
                {lang === 'fr' ? 'Déplacer' : 'Move'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onMoveUp}
                  disabled={index === 0}
                  aria-label="Move up"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#ECE7DE] bg-[#FAF8F4] text-[#143B2B] disabled:opacity-30"
                >
                  <ArrowUp className="h-3.5 w-3.5 stroke-[1.6]" />
                </button>
                <button
                  type="button"
                  onClick={onMoveDown}
                  disabled={index === total - 1}
                  aria-label="Move down"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#ECE7DE] bg-[#FAF8F4] text-[#143B2B] disabled:opacity-30"
                >
                  <ArrowDown className="h-3.5 w-3.5 stroke-[1.6]" />
                </button>
                <select
                  id={`detail-move-day-${step.id}`}
                  value={step.dayId}
                  onChange={(e) => onMoveToDay(e.target.value)}
                  className="h-8 rounded-lg border border-[#ECE7DE] bg-[#FAF8F4] px-2 text-[11.5px] font-normal text-[#143B2B]"
                >
                  {days.map((d) => {
                    const dl = getDayLabel(d, lang);
                    return (
                      <option key={d.id} value={d.id}>
                        {lang === 'fr' ? 'J' : 'D'}
                        {d.dayNumber} · {dl.dateShort}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Sticky bottom primary CTA: Add expense */}
        {canEdit && (
          <div className="border-t border-[#ECE7DE] bg-white px-5 py-3 safe-bottom">
            <button
              type="button"
              id={`detail-add-expense-btn-${step.id}`}
              onClick={() => {
                setEditingStepExpense(undefined);
                setExpenseModalOpen(true);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#143B2B] py-3 text-[13px] font-medium text-[#FAF8F4] shadow-[0_3px_10px_rgba(20,59,43,0.18)] transition hover:bg-[#1E543E] active:scale-[0.99]"
            >
              <Plus className="h-4 w-4 stroke-[2.2] text-[#D7BD8A]" />
              <span>
                {lang === 'fr' ? 'Ajouter une dépense' : 'Add an expense'}
              </span>
            </button>
          </div>
        )}
      </div>
      </div>

      {expenseModalOpen &&
        (() => {
          const defaultCat = (
            isTransport ? 'transports' : isMeal ? 'repas' : 'activites'
          ) as ExpenseCategory;
          const initialExp: Expense | undefined = editingStepExpense
            ? {
                id: editingStepExpense.id,
                dayId: step.dayId,
                title: editingStepExpense.label,
                category: editingStepExpense.category ?? defaultCat,
                amountGbp: editingStepExpense.amount,
                paid:
                  editingStepExpense.paid ??
                  (Boolean(step.done) || step.bookingStatus === 'reserve'),
                paymentMethod: editingStepExpense.paymentMethod,
                forAll: editingStepExpense.forAll,
                people: editingStepExpense.people,
                person:
                  !editingStepExpense.forAll &&
                  editingStepExpense.people &&
                  editingStepExpense.people.length === 1
                    ? editingStepExpense.people[0]
                    : undefined,
                note: editingStepExpense.note,
                linkedStepId: step.id,
                linkedStepExpenseId: editingStepExpense.id,
              }
            : undefined;

          return (
            <ExpenseModal
              defaultDayId={step.dayId}
              initialExpense={initialExp}
              defaultCategory={defaultCat}
              defaultForAll={!(step.participants && step.participants.length > 0)}
              defaultPeople={step.participants}
              defaultPaid={Boolean(step.done) || step.bookingStatus === 'reserve'}
              hideDaySelector
              modalSubtitle={step.title}
              onClose={() => {
                setExpenseModalOpen(false);
                setEditingStepExpense(undefined);
              }}
              onDelete={
                editingStepExpense
                  ? () => deleteStepExpense(step.id, editingStepExpense.id)
                  : undefined
              }
              onSave={(expData) => {
                const payload = {
                  label: expData.title,
                  amount: expData.amountGbp,
                  category: expData.category,
                  paymentMethod: expData.paymentMethod,
                  paid: expData.paid,
                  note: expData.note,
                  forAll: expData.forAll,
                  people: expData.people,
                };
                if (editingStepExpense) {
                  updateStepExpense(step.id, editingStepExpense.id, payload);
                } else {
                  addStepExpense(step.id, payload);
                }
              }}
            />
          );
        })()}
    </>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}

import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  TrainFront,
  Trash2,
  Users,
  UtensilsCrossed,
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
  const raw = step.location.trim();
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

interface StepCardProps {
  step: TripStep;
  index: number;
  total: number;
  onToggleDone: () => void;
  onCycleBooking: () => void;
  onEdit: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onMoveToDay: (dayId: string) => void;
}

export function StepCard({
  step,
  index,
  total,
  onToggleDone,
  onCycleBooking,
  onEdit,
  onMoveUp,
  onMoveDown,
  onMoveToDay,
}: StepCardProps) {
  const {
    lang,
    days,
    state,
    canEdit,
    addStepExpense,
    updateStepExpense,
    deleteStepExpense,
  } = useTrip();
  const t = UI_TEXT[lang];
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const [expanded, setExpanded] = useState(false);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingStepExpense, setEditingStepExpense] = useState<
    StepExpenseItem | undefined
  >(undefined);
  const mapsUrl = buildMapsUrl(
    step,
    state.meta.destination,
    state.meta.isLondonDefault
  );
  const isMeal = step.kind === 'repas';
  const isTransport = step.kind === 'transport';
  const transportMode: TransportMode = isValidTransportMode(step.transportMode)
    ? step.transportMode
    : 'autre';

  return (
    <article
      id={`step-card-${step.id}`}
      data-kind={isMeal ? 'repas' : isTransport ? 'transport' : 'activite'}
      data-transport-mode={isTransport ? transportMode : undefined}
      className={`rounded-2xl border px-4 transition-colors ${
        step.done
          ? 'border-[#EFECE5] bg-white py-3.5'
          : isMeal
            ? 'border-[#E6D4B8] bg-[#FBF5EA] py-3.5'
            : isTransport
              ? 'border-[#D4DFD9] bg-[#F5F9F7] py-3.5'
              : 'ivy-card py-4'
      }`}
    >
      {/* Top quiet row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`text-[12px] font-normal tabular-nums ${
              step.done
                ? 'text-[#A3AEA8]'
                : isMeal
                  ? 'text-[#8C6226]'
                  : 'text-[#8F7038]'
            }`}
          >
            {step.timeStart}
            {step.timeEnd ? ` – ${step.timeEnd}` : ''}
          </span>

          {isMeal && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
                step.done
                  ? 'bg-[#F2F4F2] text-[#8A9690]'
                  : 'bg-[#EFE1C6] text-[#7A531C]'
              }`}
            >
              <UtensilsCrossed className="h-2.5 w-2.5 stroke-[1.7]" />
              <span>{t.meal}</span>
            </span>
          )}

          {isTransport && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
                step.done
                  ? 'bg-[#F2F4F2] text-[#8A9690]'
                  : 'bg-[#E4EFE9] text-[#143B2B]'
              }`}
            >
              <TransportModeIcon
                mode={transportMode}
                className="h-2.5 w-2.5 stroke-[1.8]"
              />
              <span>{getTransportModeLabel(transportMode, lang)}</span>
            </span>
          )}

          {canEdit ? (
            <button
              type="button"
              id={`booking-btn-${step.id}`}
              onClick={onCycleBooking}
              className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition ${
                step.done
                  ? 'border-[#E6EAE7] bg-[#F2F4F2] text-[#8A9690]'
                  : BOOKING_STYLE[step.bookingStatus]
              }`}
            >
              {getBookingLabel(step.bookingStatus, lang)}
            </button>
          ) : (
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium ${
                step.done
                  ? 'border-[#E6EAE7] bg-[#F2F4F2] text-[#8A9690]'
                  : BOOKING_STYLE[step.bookingStatus]
              }`}
            >
              {getBookingLabel(step.bookingStatus, lang)}
            </span>
          )}

          {step.isTowerHamletsBenefit && (
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                step.done
                  ? 'bg-[#F2F4F2] text-[#8A9690]'
                  : 'bg-[#F8F3E9] text-[#83662F]'
              }`}
            >
              TH £1
            </span>
          )}

          {step.participants && step.participants.length > 0 && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                step.done
                  ? 'bg-[#F2F4F2] text-[#8A9690]'
                  : 'bg-[#F4F0E8] text-[#5F7067]'
              }`}
            >
              <Users className="h-2.5 w-2.5 shrink-0 stroke-[1.7]" />
              <span>{step.participants.join(', ')}</span>
            </span>
          )}
        </div>

        {canEdit ? (
          <button
            type="button"
            id={`done-btn-${step.id}`}
            onClick={onToggleDone}
            aria-pressed={step.done}
            aria-label="Toggle done"
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition ${
              step.done
                ? 'border-[#748B7F] bg-[#748B7F] text-[#FAF8F4]'
                : isMeal
                  ? 'border-[#D9C39F] bg-white/80 text-transparent hover:border-[#8C6226]'
                  : isTransport
                    ? 'border-[#C5D6CD] bg-white/85 text-transparent hover:border-[#143B2B]'
                    : 'border-[#DDD6C9] bg-white text-transparent hover:border-[#143B2B]'
            }`}
          >
            <Check className="h-3.5 w-3.5 stroke-[2]" />
          </button>
        ) : step.done ? (
          <span
            aria-label="Done"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#748B7F] bg-[#748B7F] text-[#FAF8F4]"
          >
            <Check className="h-3 w-3 stroke-[2]" />
          </span>
        ) : null}
      </div>

      {/* Editorial title */}
      <h3
        className={`font-editorial mt-2 font-medium leading-[1.22] ${
          step.done
            ? isMeal || isTransport
              ? 'text-[20px] text-[#8A9690]'
              : 'text-[22px] text-[#8A9690]'
            : isMeal
              ? 'text-[20px] text-[#4E3514]'
              : isTransport
                ? 'text-[20px] text-[#143B2B]'
                : 'text-[22px] text-[#143B2B]'
        }`}
      >
        {step.title}
      </h3>

      {/* Location + compact Maps button */}
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <p
          className={`flex min-w-0 items-center gap-1.5 text-[12.5px] font-light ${
            step.done
              ? 'text-[#A3AEA8]'
              : isMeal
                ? 'text-[#735A38]'
                : isTransport
                  ? 'text-[#3D594B]'
                  : 'text-[#5F7067]'
          }`}
        >
          <MapPin
            className={`h-3.5 w-3.5 shrink-0 stroke-[1.5] ${
              step.done ? 'text-[#B5BEB9]' : 'text-[#B39258]'
            }`}
          />
          <span className="truncate">{step.location}</span>
        </p>

        <a
          id={`maps-btn-${step.id}`}
          href={mapsUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={`Maps: ${step.title}`}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-normal transition ${
            isMeal
              ? 'border-[#E2CFAF] bg-white/80 text-[#5C3F17] hover:border-[#B39258]'
              : isTransport
                ? 'border-[#D4DFD9] bg-white/85 text-[#143B2B] hover:border-[#B39258]'
                : 'border-[#ECE7DE] bg-[#FAF8F4] text-[#143B2B] hover:border-[#B39258]'
          }`}
        >
          <Navigation className="h-3 w-3 stroke-[1.6] text-[#B39258]" />
          <span>{t.maps}</span>
        </a>
      </div>

      {/* Compact meta bar + expand trigger */}
      <div
        className={`mt-2.5 flex items-center justify-between gap-2 border-t pt-2 ${
          isMeal
            ? 'border-[#ECE0CA]'
            : isTransport
              ? 'border-[#DFEAE4]'
              : 'border-[#F2EDE4]'
        }`}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-[11.5px] font-light text-[#5F7067]">
          {isTransport ? (
            <>
              {step.transport ? (
                <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-[#3D594B]">
                  <TransportModeIcon
                    mode={transportMode}
                    className="h-3 w-3 shrink-0 stroke-[1.6] text-[#143B2B]/75"
                  />
                  <span className="truncate">{step.transport}</span>
                </span>
              ) : (
                <span className="text-[#5F7067]">{t.transport}</span>
              )}
              {typeof step.costGbp === 'number' && (
                <>
                  <span className="text-[#C5D6CD]">•</span>
                  <span className="shrink-0 font-normal text-[#143B2B]">
                    {step.costGbp === 0
                      ? t.free
                      : formatCurrencyAmount(
                          step.costGbp,
                          state.currencies.tripCurrency,
                          locale
                        )}
                  </span>
                </>
              )}
            </>
          ) : (
            <>
              {typeof step.costGbp === 'number' && (
                <span className="font-normal text-[#143B2B]">
                  {step.costGbp === 0
                    ? t.free
                    : formatCurrencyAmount(
                        step.costGbp,
                        state.currencies.tripCurrency,
                        locale
                      )}
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {canEdit && (
            <button
              type="button"
              id={`add-expense-card-btn-${step.id}`}
              onClick={() => setExpenseModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-full border border-[#ECE7DE] bg-[#FAF8F4] px-2 py-0.5 text-[11px] font-normal text-[#143B2B] transition hover:border-[#B39258]"
            >
              <Plus className="h-3 w-3 stroke-[1.8] text-[#B39258]" />
              <span>{lang === 'fr' ? 'Dépense' : 'Expense'}</span>
            </button>
          )}
          <button
            type="button"
            id={`expand-step-btn-${step.id}`}
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-normal text-[#8F7038]"
          >
            <span>{expanded ? t.less : t.details}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5 stroke-[1.6]" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 stroke-[1.6]" />
            )}
          </button>
        </div>
      </div>

      {/* Progressive disclosure */}
      {expanded && (
        <div
          className={`mt-3.5 space-y-3.5 border-t pt-3.5 ${
            isMeal
              ? 'border-[#ECE0CA]'
              : isTransport
                ? 'border-[#DFEAE4]'
                : 'border-[#F2EDE4]'
          }`}
        >
          {step.transport && (
            <p className="flex items-start gap-2 text-[12.5px] font-light leading-relaxed text-[#5F7067]">
              {isTransport ? (
                <TransportModeIcon
                  mode={transportMode}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 stroke-[1.6] text-[#143B2B]"
                />
              ) : (
                <TrainFront className="mt-0.5 h-3.5 w-3.5 shrink-0 stroke-[1.5] text-[#B39258]" />
              )}
              <span>{step.transport}</span>
            </p>
          )}

          <p className="text-[13.5px] font-light leading-[1.65] text-[#143B2B]/90">
            {step.description}
          </p>

          {step.expenses && step.expenses.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-[#ECE7DE] bg-white/80 px-3.5 py-2.5 text-[12px]">
              <div className="flex items-center justify-between text-[10.5px] font-medium uppercase tracking-wider text-[#8F7038]">
                <span>
                  {lang === 'fr' ? 'Dépenses détaillées' : 'Itemized expenses'}
                </span>
                <span className="tabular-nums text-[#143B2B]">
                  {formatCurrencyAmount(
                    step.costGbp ??
                      step.expenses.reduce((sum, item) => sum + item.amount, 0),
                    state.currencies.tripCurrency,
                    locale
                  )}
                </span>
              </div>
              <div className="divide-y divide-[#F2EDE4]">
                {step.expenses.map((item, itemIdx) => {
                  const who = formatExpensePeopleLabel(item, lang);
                  const stepDefaultCat =
                    step.kind === 'transport'
                      ? 'transports'
                      : step.kind === 'repas'
                        ? 'repas'
                        : 'activites';
                  const showCat = Boolean(item.category && item.category !== stepDefaultCat);
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 py-1.5"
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
                              className="flex h-6 w-6 items-center justify-center rounded-md border border-[#ECE7DE] bg-[#FAF8F4] text-[#143B2B] hover:border-[#B39258]"
                            >
                              <Pencil className="h-3 w-3 stroke-[1.5]" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteStepExpense(step.id, item.id)}
                              aria-label={
                                lang === 'fr'
                                  ? 'Supprimer la dépense'
                                  : 'Delete expense'
                              }
                              className="flex h-6 w-6 items-center justify-center rounded-md border border-[#7C2D36]/20 bg-[#FCF5F5] text-[#7C2D36]"
                            >
                              <Trash2 className="h-3 w-3 stroke-[1.5]" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingStepExpense(undefined);
                    setExpenseModalOpen(true);
                  }}
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#B39258]/60 bg-[#FAF8F4] py-1.5 text-[11.5px] font-medium text-[#143B2B] transition hover:border-[#143B2B]"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[1.8] text-[#B39258]" />
                  <span>
                    {lang === 'fr' ? 'Ajouter une dépense' : 'Add an expense'}
                  </span>
                </button>
              )}
            </div>
          )}

          {step.costNote && (
            <p className="text-[12px] font-light text-[#83662F]">
              {step.costNote}
            </p>
          )}

          {canEdit && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onMoveUp}
                  disabled={index === 0}
                  aria-label="Move up"
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#ECE7DE] bg-white text-[#143B2B] disabled:opacity-30"
                >
                  <ArrowUp className="h-3.5 w-3.5 stroke-[1.5]" />
                </button>
                <button
                  type="button"
                  onClick={onMoveDown}
                  disabled={index === total - 1}
                  aria-label="Move down"
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#ECE7DE] bg-white text-[#143B2B] disabled:opacity-30"
                >
                  <ArrowDown className="h-3.5 w-3.5 stroke-[1.5]" />
                </button>

                <select
                  id={`move-day-${step.id}`}
                  value={step.dayId}
                  onChange={(e) => onMoveToDay(e.target.value)}
                  className="h-7 rounded-lg border border-[#ECE7DE] bg-[#FAF8F4] px-2 text-[11px] font-normal text-[#143B2B]"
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

              <button
                type="button"
                id={`edit-step-btn-${step.id}`}
                onClick={onEdit}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[#ECE7DE] bg-white px-2.5 text-[11.5px] font-normal text-[#143B2B]"
              >
                <Pencil className="h-3 w-3 stroke-[1.5] text-[#B39258]" />
                <span>{t.edit}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {expenseModalOpen && (() => {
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
    </article>
  );
}

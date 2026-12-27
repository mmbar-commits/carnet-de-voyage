import { useEffect, useMemo, useRef } from 'react';
import { getDayLabel } from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import { getTodayIsoInTimezone } from '../utils/tripDay';
import { WeatherIcon } from './WeatherBadge';

interface DaySelectorProps {
  activeDayId?: string;
  onSelectDay?: (dayId: string) => void;
}

export function DaySelector({ activeDayId, onSelectDay }: DaySelectorProps = {}) {
  const { lang, days, selectedDayId, setSelectedDayId, state, weatherByDay } = useTrip();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const currentDayId = activeDayId ?? selectedDayId;
  const handleSelect = onSelectDay ?? setSelectedDayId;
  const todayIso = useMemo(
    () => getTodayIsoInTimezone(state.meta.timezone),
    [state.meta.timezone]
  );

  useEffect(() => {
    const el = buttonRefs.current[currentDayId];
    const container = scrollRef.current;
    if (el && container) {
      const targetLeft =
        el.offsetLeft - (container.clientWidth - el.clientWidth) / 2;
      container.scrollTo({
        left: Math.max(0, targetLeft),
        behavior: 'smooth',
      });
    }
  }, [currentDayId]);

  const hasAnyIndicator = days.some((d) => {
    const dSteps = state.steps.filter((s) => s.dayId === d.id);
    return (
      Boolean(weatherByDay[d.id]) ||
      Boolean(d.isCritical) ||
      (dSteps.length > 0 && dSteps.every((s) => s.done))
    );
  });

  return (
    <div
      id="day-selector-sticky"
      className="sticky top-0 z-20 -mx-5 border-b border-[#ECE7DE]/90 bg-[#FAF8F4]/95 px-5 py-2.5 backdrop-blur-md"
    >
      <div
        ref={scrollRef}
        id="day-selector-strip"
        role="tablist"
        aria-label={`${days.length}-day selector`}
        className="no-scrollbar relative flex gap-2 overflow-x-auto"
      >
        {days.map((day) => {
          const isSelected = day.id === currentDayId;
          const isPast = /^\d{4}-\d{2}-\d{2}$/.test(day.id) && day.id < todayIso;
          const daySteps = state.steps.filter((s) => s.dayId === day.id);
          const allDone = daySteps.length > 0 && daySteps.every((s) => s.done);
          const lbl = getDayLabel(day, lang);
          const dayWeather = weatherByDay[day.id];

          return (
            <button
              key={day.id}
              ref={(node) => {
                buttonRefs.current[day.id] = node;
              }}
              id={`day-pill-${day.id}`}
              role="tab"
              aria-selected={isSelected}
              type="button"
              onClick={() => handleSelect(day.id)}
              className={`relative flex min-w-[62px] shrink-0 flex-col items-center rounded-xl border px-2 transition-all ${
                hasAnyIndicator ? 'py-1.5' : 'py-2'
              } ${
                isSelected
                  ? isPast
                    ? 'border-[#4B6358] bg-[#4B6358] text-[#FAF8F4]'
                    : 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                  : isPast
                    ? 'border-[#E6EAE7] bg-[#F2F4F2]/90 text-[#8A9690] hover:border-[#C8D0CC]'
                    : 'border-[#ECE7DE] bg-white/80 text-[#143B2B] hover:border-[#B39258]/70'
              }`}
            >
              <span
                className={`text-[9.5px] font-normal uppercase tracking-widest ${
                  isSelected
                    ? isPast
                      ? 'text-[#D6DFDA]'
                      : 'text-[#D7BD8A]'
                    : isPast
                      ? 'text-[#A3AEA8]'
                      : 'text-[#5F7067]'
                }`}
              >
                {lbl.weekdayShort}
              </span>
              <span className="mt-0.5 text-[12.5px] font-medium tabular-nums leading-tight">
                {lbl.dateShort}
              </span>
              {hasAnyIndicator && (
                <div className="mt-1 flex h-3 items-center justify-center gap-1">
                  {dayWeather && (
                    <WeatherIcon
                      kind={dayWeather.kind}
                      className={`h-3 w-3 shrink-0 stroke-[1.6] ${
                        isSelected
                          ? isPast
                            ? 'text-[#D6DFDA]'
                            : 'text-[#D7BD8A]'
                          : isPast
                            ? 'text-[#9CA7A1]'
                            : 'text-[#B39258]'
                      }`}
                    />
                  )}
                  {day.isCritical && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        isSelected
                          ? 'bg-[#E9A6AE]'
                          : isPast
                            ? 'bg-[#C4A5A8]'
                            : 'bg-[#7C2D36]/80'
                      }`}
                    />
                  )}
                  {allDone && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        isSelected
                          ? isPast
                            ? 'bg-[#D6DFDA]'
                            : 'bg-[#D7BD8A]'
                          : isPast
                            ? 'bg-[#9CA7A1]'
                            : 'bg-[#B39258]'
                      }`}
                    />
                  )}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

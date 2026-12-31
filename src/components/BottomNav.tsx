import { BookOpen, CalendarDays, Info, ListChecks, Wallet } from 'lucide-react';
import { UI_TEXT } from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import type { TabId } from '../types/trip';

const NAV_ICONS: { id: TabId; icon: typeof CalendarDays }[] = [
  { id: 'planning', icon: CalendarDays },
  { id: 'carnet', icon: BookOpen },
  { id: 'budget', icon: Wallet },
  { id: 'activites', icon: ListChecks },
  { id: 'infos', icon: Info },
];

export function BottomNav() {
  const { lang, activeTab, setActiveTab, canViewBudget } = useTrip();
  const labels = UI_TEXT[lang].nav;
  const visibleItems = canViewBudget
    ? NAV_ICONS
    : NAV_ICONS.filter((item) => item.id !== 'budget');

  return (
    <nav
      aria-label="Navigation"
      className="safe-bottom relative z-40 shrink-0 border-t border-[#ECE7DE] bg-[#FAF8F4]/95 backdrop-blur-md"
    >
      <div
        className={`mx-auto grid max-w-md px-2 pt-2 pb-1 ${
          visibleItems.length === 4 ? 'grid-cols-4' : 'grid-cols-5'
        }`}
      >
        {visibleItems.map(({ id, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              id={`nav-tab-${id}`}
              type="button"
              onClick={() => {
                if (isActive) {
                  window.dispatchEvent(
                    new CustomEvent('carnet:tab-reclick', {
                      detail: { tab: id },
                    })
                  );
                  if (id === 'activites' || id === 'infos') {
                    document
                      .getElementById('app-scroll-container')
                      ?.scrollTo({ top: 0, behavior: 'smooth' });
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                  return;
                }
                setActiveTab(id);
                document.getElementById('app-scroll-container')?.scrollTo({ top: 0 });
                window.scrollTo({ top: 0 });
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 rounded-xl py-1 transition-colors ${
                isActive
                  ? 'text-[#143B2B]'
                  : 'text-[#5F7067]/75 hover:text-[#143B2B]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute -top-2 h-[2px] w-6 rounded-full bg-[#B39258]"
                />
              )}
              <Icon
                className={`h-[18px] w-[18px] ${
                  isActive ? 'stroke-[1.9]' : 'stroke-[1.4]'
                }`}
              />
              <span
                className={`text-[10.5px] tracking-wide ${
                  isActive ? 'font-medium text-[#143B2B]' : 'font-light'
                }`}
              >
                {labels[id]}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

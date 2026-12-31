import { useState } from 'react';
import {
  Archive,
  ChevronDown,
  Cloud,
  CloudOff,
  Eye,
  RefreshCw,
  Sparkles,
  User,
  UserCheck,
} from 'lucide-react';
import { DEFAULT_LONDON_META } from '../data/tripFactory';
import { UI_TEXT } from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import { AiAssistantModal } from './AiAssistantModal';

export function Header() {
  const [assistantOpen, setAssistantOpen] = useState(false);
  const {
    state,
    lang,
    syncStatus,
    setActiveTab,
    authUser,
    authRequired,
    closeActiveTrip,
    canEdit,
    isArchived,
    canToggleArchive,
    setTripArchived,
    previewReadOnly,
    setPreviewReadOnly,
    setAccountModalOpen,
    setTripsModalOpen,
  } = useTrip();
  const t = UI_TEXT[lang];

  const displayTitle =
    state.meta.isLondonDefault &&
    lang === 'en' &&
    state.meta.title === DEFAULT_LONDON_META.title
      ? t.appTitle
      : state.meta.title;

  const displaySubtitle =
    state.meta.isLondonDefault &&
    lang === 'en' &&
    state.meta.subtitle === DEFAULT_LONDON_META.subtitle
      ? t.appSubtitle
      : state.meta.subtitle;

  return (
    <header className="relative z-30 shrink-0 border-b border-[#ECE7DE]/90 bg-[#FAF8F4]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-md items-center justify-between gap-1.5 px-4 py-3">
        <button
          type="button"
          id="header-trip-switcher-btn"
          onClick={() => {
            if (authRequired) {
              closeActiveTrip();
            } else {
              setTripsModalOpen(true);
            }
          }}
          title={authRequired ? t.hub.backToTrips : t.trips.title}
          aria-label={authRequired ? t.hub.backToTrips : t.trips.title}
          className="group flex min-w-0 items-center gap-2.5 rounded-xl text-left transition focus:outline-none"
        >
          <div
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 flex-col items-center justify-center rounded-lg border border-[#B39258]/60 bg-[#143B2B] text-[#FAF8F4] transition group-hover:border-[#B39258]"
          >
            <span className="font-editorial text-[9.5px] font-medium tracking-[0.14em] leading-none">
              {state.meta.monogramTop}
            </span>
            <span className="my-0.5 h-[0.75px] w-4 bg-[#B39258]" />
            <span className="font-editorial text-[8.5px] font-normal tracking-[0.1em] text-[#D7BD8A] leading-none">
              {state.meta.monogramBottom}
            </span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <h1 className="font-editorial truncate text-[20px] font-medium leading-none tracking-tight text-[#143B2B]">
                {displayTitle}
              </h1>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 stroke-[1.6] text-[#B39258] transition group-hover:translate-y-0.5" />
            </div>
            <p className="mt-1 truncate text-[11px] font-light tracking-wide text-[#5F7067]">
              {displaySubtitle}
            </p>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          {/* Gemini AI Assistant button */}
          <button
            type="button"
            id="header-ai-assistant-btn"
            onClick={() => setAssistantOpen(true)}
            title={lang === 'fr' ? 'Assistant Gemini' : 'Gemini Assistant'}
            aria-label={lang === 'fr' ? 'Assistant Gemini' : 'Gemini Assistant'}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#B39258]/40 bg-[#F8F3E9] text-[#143B2B] transition hover:border-[#B39258] hover:bg-[#EFE7D6]"
          >
            <Sparkles className="h-3.5 w-3.5 stroke-[1.7] text-[#B39258]" />
          </button>

          {/* Account / Role button */}
          <button
            type="button"
            id="header-account-btn"
            onClick={() => {
              if (authUser) {
                setActiveTab('infos');
              } else {
                setAccountModalOpen(true);
              }
            }}
            title={authUser ? authUser.email : t.auth.signInBtn}
            aria-label={t.auth.sectionTitle}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#5F7067] transition hover:bg-white hover:text-[#143B2B]"
          >
            {!canEdit ? (
              <Eye className="h-4 w-4 stroke-[1.5] text-[#8F7038]" />
            ) : authUser ? (
              <UserCheck className="h-4 w-4 stroke-[1.6] text-[#143B2B]" />
            ) : (
              <User className="h-4 w-4 stroke-[1.5] text-[#5F7067]" />
            )}
          </button>

          <button
            type="button"
            id="header-sync-btn"
            onClick={() => setActiveTab('infos')}
            title={
              syncStatus.mode === 'synced'
                ? `${t.infos.syncedAt} (${syncStatus.familyCode})`
                : syncStatus.mode === 'syncing'
                  ? 'Sync...'
                  : t.infos.syncLocal
            }
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#5F7067] transition hover:bg-white hover:text-[#143B2B]"
            aria-label="Sync status"
          >
            {syncStatus.mode === 'syncing' ? (
              <RefreshCw className="h-4 w-4 animate-spin stroke-[1.5] text-[#B39258]" />
            ) : syncStatus.mode === 'synced' ? (
              <Cloud className="h-4 w-4 stroke-[1.5] text-[#143B2B]" />
            ) : (
              <CloudOff className="h-4 w-4 stroke-[1.5] text-[#5F7067]/70" />
            )}
          </button>
        </div>
      </div>

      {!canEdit && (
        <div
          id="readonly-banner"
          className="border-t border-[#E6D9BE] bg-[#F8F3E9] px-5 py-1.5"
        >
          <div className="mx-auto flex max-w-md items-center justify-between gap-2 text-[11.5px] text-[#83662F]">
            {isArchived && !previewReadOnly ? (
              <>
                <span className="inline-flex items-center gap-1.5 font-normal">
                  <Archive className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                  <span>
                    {lang === 'fr'
                      ? 'Voyage archivé · Lecture seule'
                      : 'Archived trip · Read-only'}
                  </span>
                </span>
                {canToggleArchive && (
                  <button
                    type="button"
                    id="unarchive-trip-banner-btn"
                    onClick={() => setTripArchived(false)}
                    className="shrink-0 font-medium text-[#143B2B] underline decoration-[#B39258] underline-offset-2"
                  >
                    {lang === 'fr' ? 'Réactiver' : 'Unlock'}
                  </button>
                )}
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 font-normal">
                  <Eye className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                  <span>{t.auth.readOnlyBanner}</span>
                </span>
                {previewReadOnly && (
                  <button
                    type="button"
                    id="exit-readonly-preview-btn"
                    onClick={() => setPreviewReadOnly(false)}
                    className="font-medium text-[#143B2B] underline decoration-[#B39258] underline-offset-2"
                  >
                    {t.auth.exitPreview}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {assistantOpen && (
        <AiAssistantModal onClose={() => setAssistantOpen(false)} />
      )}
    </header>
  );
}

import { useState, type FormEvent } from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  KeyRound,
  Loader2,
  LogOut,
  Plus,
  Send,
  X,
} from 'lucide-react';
import {
  DEFAULT_LONDON_META,
  DEFAULT_LONDON_TRIP_ID,
} from '../data/tripFactory';
import { UI_TEXT } from '../i18n/translations';
import { requestJoinTripRemote } from '../store/sync';
import { useTrip } from '../store/TripContext';
import type { MemberRole, TripSummary } from '../types/trip';
import { getTripTimeStatus } from '../utils/tripDay';
import { CreateTripWizard } from './CreateTripWizard';

export function TripsHub() {
  const {
    lang,
    authUser,
    trips,
    tripsLoading,
    hubNotice,
    clearHubNotice,
    openTrip,
    joinTripByCode,
    signOut,
  } = useTrip();

  const t = UI_TEXT[lang];

  const [showCreateForm, setShowCreateForm] = useState(false);

  const [showJoinForm, setShowJoinForm] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [requestableCode, setRequestableCode] = useState<string | null>(null);
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestSentInfo, setRequestSentInfo] = useState<{
    code: string;
    tripTitle: string;
  } | null>(null);

  const getRoleLabel = (role?: MemberRole) => {
    if (!role) return null;
    if (role === 'admin') return t.auth.adminRole;
    if (role === 'editor') return t.auth.editorRole;
    return t.auth.viewerRole;
  };

  const getTripDisplay = (trip: TripSummary) => {
    const isLondonEn =
      trip.id === DEFAULT_LONDON_TRIP_ID &&
      lang === 'en' &&
      trip.title === DEFAULT_LONDON_META.title;

    const displayTitle = isLondonEn ? t.appTitle : trip.title;
    const displaySubtitle =
      isLondonEn && trip.subtitle === DEFAULT_LONDON_META.subtitle
        ? t.appSubtitle
        : trip.subtitle ||
          (trip.startDate && trip.endDate
            ? `${trip.startDate} – ${trip.endDate}`
            : trip.destination);

    return { displayTitle, displaySubtitle };
  };

  const handleJoinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim();
    if (!cleaned) return;

    setJoinBusy(true);
    setJoinError(null);
    setRequestableCode(null);
    setRequestSentInfo(null);
    try {
      const res = await joinTripByCode(cleaned);
      if (!res.ok) {
        setJoinError(res.error || 'Access denied');
        if (res.isPrivateDenied) {
          setRequestableCode(res.normalizedCode || cleaned.toUpperCase());
        }
        return;
      }
      setJoinCode('');
      setShowJoinForm(false);
    } finally {
      setJoinBusy(false);
    }
  };

  const handleSendJoinRequest = async () => {
    if (!requestableCode) return;
    setRequestBusy(true);
    try {
      const res = await requestJoinTripRemote(requestableCode, lang);
      if (!res.ok) {
        if (res.error === 'TRIP_NOT_FOUND') {
          setJoinError(
            lang === 'fr'
              ? `Aucun voyage trouvé pour le code « ${requestableCode} ».`
              : `No trip found for code "${requestableCode}".`
          );
          setRequestableCode(null);
          return;
        }
        if (res.error === 'ALREADY_MEMBER') {
          const retry = await joinTripByCode(requestableCode);
          if (retry.ok) {
            setJoinCode('');
            setShowJoinForm(false);
            setRequestableCode(null);
            setJoinError(null);
          }
          return;
        }
        setJoinError(
          lang === 'fr'
            ? 'Impossible d’envoyer la demande pour le moment. Réessayez dans un instant.'
            : 'Unable to send the access request right now. Please try again shortly.'
        );
        return;
      }
      setJoinError(null);
      setRequestSentInfo({
        code: requestableCode,
        tripTitle: res.tripTitle || requestableCode,
      });
      setRequestableCode(null);
      setJoinCode('');
    } finally {
      setRequestBusy(false);
    }
  };

  return (
    <div id="trips-hub" className="min-h-dvh overflow-x-hidden bg-[#FAF8F4] text-[#143B2B]">
      {/* Sticky Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#ECE7DE]/90 bg-[#FAF8F4]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-md items-center justify-between gap-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 flex-col items-center justify-center rounded-lg border border-[#B39258]/60 bg-[#143B2B] text-[#FAF8F4]"
            >
              <span className="font-editorial text-[9.5px] font-medium tracking-[0.14em] leading-none">
                CV
              </span>
              <span className="my-0.5 h-[0.75px] w-4 bg-[#B39258]" />
              <Compass className="h-2.5 w-2.5 stroke-[1.6] text-[#D7BD8A]" />
            </div>
            <div className="min-w-0">
              <p className="font-editorial truncate text-[17px] font-medium leading-none tracking-tight text-[#143B2B]">
                {t.hub.brandName}
              </p>
              {authUser?.email && (
                <p
                  id="hub-user-email"
                  className="mt-1 truncate text-[11px] font-light text-[#5F7067]"
                >
                  {authUser.email}
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              id="hub-signout-btn"
              onClick={() => void signOut()}
              title={t.auth.signOutBtn}
              aria-label={t.auth.signOutBtn}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-white text-[#5F7067] transition hover:border-[#B39258] hover:text-[#7C2D36]"
            >
              <LogOut className="h-3.5 w-3.5 stroke-[1.6]" />
            </button>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="mx-auto max-w-md px-5 pt-6 pb-12">
        {/* Heading */}
        <div>
          <p className="text-[10.5px] font-normal uppercase tracking-[0.18em] text-[#B39258]">
            {t.hub.eyebrow}
          </p>
          <h1 className="font-editorial mt-1 text-[32px] font-normal leading-tight text-[#143B2B]">
            {t.hub.title}
          </h1>
          <p className="mt-1 text-[12.5px] font-light leading-relaxed text-[#5F7067]">
            {t.hub.subtitle}
          </p>
        </div>

        {/* Optional Hub Notice */}
        {hubNotice && (
          <div
            id="hub-notice-banner"
            className="mt-4 flex items-start justify-between gap-2 rounded-2xl border border-[#E6D9BE] bg-[#F8F3E9] px-3.5 py-2.5 text-[12px] text-[#7C2D36]"
          >
            <span>{hubNotice}</span>
            <button
              type="button"
              onClick={clearHubNotice}
              aria-label={t.hub.dismissNotice}
              className="shrink-0 rounded-full p-0.5 text-[#5F7067] hover:text-[#143B2B]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Trips list / Skeleton / Empty state */}
        <section aria-label={t.hub.title} className="mt-5">
          {tripsLoading ? (
            <div id="hub-trips-skeleton" className="space-y-3" aria-busy="true">
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="ivy-card flex animate-pulse items-center justify-between gap-3 rounded-2xl p-4"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3.5">
                    <div className="h-11 w-11 shrink-0 rounded-xl bg-[#ECE7DE]" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="h-4 w-3/5 rounded-full bg-[#ECE7DE]" />
                      <div className="h-3 w-2/5 rounded-full bg-[#F4F0E8]" />
                    </div>
                  </div>
                  <div className="h-5 w-14 shrink-0 rounded-full bg-[#F4F0E8]" />
                </div>
              ))}
            </div>
          ) : trips.length > 0 ? (
            (() => {
              const activeTrips: TripSummary[] = [];
              const pastTrips: TripSummary[] = [];
              for (const trip of trips) {
                const status = getTripTimeStatus(trip.startDate, trip.endDate);
                if (status === 'past' || trip.archived) {
                  pastTrips.push(trip);
                } else {
                  activeTrips.push(trip);
                }
              }

              const renderTripCard = (trip: TripSummary, isPastSection: boolean) => {
                const roleLabel = getRoleLabel(trip.role);
                const { displayTitle, displaySubtitle } = getTripDisplay(trip);
                const status = getTripTimeStatus(trip.startDate, trip.endDate);
                const statusBadge =
                  status === 'past'
                    ? {
                        label: lang === 'fr' ? 'Terminé' : 'Completed',
                        className: 'bg-[#F2EFE8] text-[#6B7670]',
                      }
                    : status === 'upcoming'
                      ? {
                          label: lang === 'fr' ? 'À venir' : 'Upcoming',
                          className: 'bg-[#F8F3E9] text-[#8F7038]',
                        }
                      : {
                          label: lang === 'fr' ? 'En cours' : 'Ongoing',
                          className: 'bg-[#EAF3EE] text-[#143B2B]',
                        };

                return (
                  <button
                    key={trip.id}
                    id={`hub-trip-card-${trip.id}`}
                    type="button"
                    onClick={() => openTrip(trip.id)}
                    className={`ivy-card group flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-left transition hover:border-[#B39258] hover:shadow-[0_6px_20px_rgba(20,59,43,0.06)] active:scale-[0.99] ${
                      isPastSection ? 'opacity-90' : ''
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <div
                        aria-hidden="true"
                        className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl border transition group-hover:border-[#B39258] ${
                          isPastSection
                            ? 'border-[#D8CEBC] bg-[#3E554B] text-[#FAF8F4]'
                            : 'border-[#B39258]/70 bg-[#143B2B] text-[#FAF8F4]'
                        }`}
                      >
                        <span className="font-editorial text-[11px] font-medium tracking-[0.14em] leading-none">
                          {trip.monogramTop}
                        </span>
                        <span className="my-1 h-[0.75px] w-5 bg-[#B39258]" />
                        <span className="font-editorial text-[9.5px] font-normal tracking-[0.1em] text-[#D7BD8A] leading-none">
                          {trip.monogramBottom}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <p className="font-editorial truncate text-[21px] font-medium leading-tight text-[#143B2B]">
                          {displayTitle}
                        </p>
                        <p className="mt-0.5 truncate text-[12px] font-light text-[#5F7067]">
                          {displaySubtitle}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${statusBadge.className}`}
                          >
                            {statusBadge.label}
                          </span>
                          {trip.archived && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#E6D9BE] bg-[#F8F3E9] px-2 py-0.5 text-[10px] font-medium text-[#83662F]">
                              <Archive className="h-2.5 w-2.5 stroke-[1.8]" />
                              <span>{lang === 'fr' ? 'Archivé' : 'Archived'}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {roleLabel && (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-normal ${
                            trip.role === 'admin'
                              ? 'bg-[#143B2B] text-[#FAF8F4]'
                              : trip.role === 'editor'
                                ? 'border border-[#B39258]/50 bg-[#F8F3E9] text-[#143B2B]'
                                : 'bg-[#F8F3E9] text-[#83662F]'
                          }`}
                        >
                          {roleLabel}
                        </span>
                      )}
                      <ChevronRight className="h-4 w-4 stroke-[1.6] text-[#B39258] transition group-hover:translate-x-0.5" />
                    </div>
                  </button>
                );
              };

              return (
                <div id="hub-trips-list" className="space-y-5">
                  {activeTrips.length > 0 && (
                    <div className="space-y-2.5">
                      {pastTrips.length > 0 && (
                        <p className="px-1 text-[10.5px] font-medium uppercase tracking-[0.16em] text-[#B39258]">
                          {lang === 'fr' ? 'En cours & à venir' : 'Ongoing & upcoming'} ·{' '}
                          {activeTrips.length}
                        </p>
                      )}
                      <div className="space-y-3">
                        {activeTrips.map((trip) => renderTripCard(trip, false))}
                      </div>
                    </div>
                  )}

                  {pastTrips.length > 0 && (
                    <div className="space-y-2.5">
                      <p className="px-1 text-[10.5px] font-medium uppercase tracking-[0.16em] text-[#8A9690]">
                        {lang === 'fr' ? 'Voyages passés' : 'Past trips'} · {pastTrips.length}
                      </p>
                      <div className="space-y-3">
                        {pastTrips.map((trip) => renderTripCard(trip, true))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()
          ) : (
            <div
              id="hub-empty-state"
              className="ivy-card rounded-3xl px-5 py-7 text-center"
            >
              <div
                aria-hidden="true"
                className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E6D9BE] bg-[#F8F3E9] text-[#B39258]"
              >
                <Compass className="h-5 w-5 stroke-[1.5]" />
              </div>
              <h2 className="font-editorial mt-3.5 text-[23px] font-normal leading-snug text-[#143B2B]">
                {t.hub.emptyTitle}
              </h2>
              <p className="mt-2 break-words text-[12.5px] font-light leading-relaxed text-[#5F7067]">
                {t.hub.emptyDescBefore}{' '}
                <span className="break-all font-medium text-[#143B2B]">
                  {authUser?.email}
                </span>
                . {t.hub.emptyDescAfter}
              </p>
            </div>
          )}
        </section>

        {/* + Nouveau voyage quiz wizard */}
        <section className="mt-5">
          <button
            type="button"
            id="hub-new-trip-toggle-btn"
            onClick={() => setShowCreateForm(true)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[#D8CEBC] bg-white/85 py-3 text-[13px] font-normal text-[#143B2B] transition hover:border-[#B39258] hover:bg-white"
          >
            <Plus className="h-4 w-4 stroke-[1.6] text-[#B39258]" />
            <span>{t.trips.newTripBtn}</span>
          </button>

          <CreateTripWizard
            open={showCreateForm}
            onClose={() => setShowCreateForm(false)}
            onCreated={() => setShowCreateForm(false)}
          />
        </section>

        {/* Collapsible Rejoindre par code */}
        <section className="mt-3">
          <button
            type="button"
            id="hub-join-toggle-btn"
            onClick={() => {
              setShowJoinForm((v) => !v);
              setJoinError(null);
              setRequestableCode(null);
              setRequestSentInfo(null);
            }}
            aria-expanded={showJoinForm}
            className="flex w-full items-center justify-between gap-2 rounded-2xl border border-[#ECE7DE] bg-white/80 px-4 py-3 text-[12.5px] font-normal text-[#143B2B] transition hover:border-[#B39258] hover:bg-white"
          >
            <span className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              <span>{t.hub.joinToggle}</span>
            </span>
            <ChevronDown
              className={`h-4 w-4 stroke-[1.5] text-[#5F7067] transition ${
                showJoinForm ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showJoinForm && (
            <form
              id="hub-join-trip-form"
              onSubmit={(e) => void handleJoinSubmit(e)}
              className="ivy-card mt-2.5 space-y-3 rounded-2xl p-4"
            >
              <p className="text-[12px] font-light leading-relaxed text-[#5F7067]">
                {t.hub.joinHelper}
              </p>

              <div className="flex min-w-0 gap-2">
                <input
                  id="hub-join-code-input"
                  type="text"
                  required
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder={t.trips.joinPlaceholder}
                  className="min-w-0 flex-1 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-medium uppercase tracking-wider text-[#143B2B] focus:border-[#143B2B] focus:bg-white focus:outline-none"
                />
                <button
                  id="hub-join-submit-btn"
                  type="submit"
                  disabled={joinBusy}
                  className="shrink-0 rounded-xl bg-[#143B2B] px-3.5 py-2 text-[12px] font-normal text-[#FAF8F4] transition hover:bg-[#1E543E] disabled:opacity-50"
                >
                  {joinBusy ? t.hub.joiningBtn : t.trips.joinBtn}
                </button>
              </div>

              {joinError && (
                <div
                  id="hub-join-error"
                  className={`space-y-2.5 rounded-xl px-3 py-2.5 text-[12px] font-light leading-relaxed ${
                    requestableCode
                      ? 'border border-[#E6D9BE] bg-[#F8F3E9] text-[#143B2B]'
                      : 'bg-[#FCF5F5] text-[#7C2D36]'
                  }`}
                >
                  <p className="break-words">{joinError}</p>
                  {requestableCode && (
                    <button
                      type="button"
                      id="hub-request-join-btn"
                      disabled={requestBusy}
                      onClick={() => void handleSendJoinRequest()}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#143B2B] px-3.5 py-2 text-[12px] font-normal text-[#FAF8F4] transition hover:bg-[#1E543E] disabled:opacity-50"
                    >
                      {requestBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D7BD8A]" />
                      ) : (
                        <Send className="h-3.5 w-3.5 stroke-[1.6] text-[#D7BD8A]" />
                      )}
                      <span>
                        {requestBusy
                          ? lang === 'fr'
                            ? 'Envoi de la demande…'
                            : 'Sending request…'
                          : lang === 'fr'
                            ? 'Demander l’accès à l’Admin'
                            : 'Request access from Admin'}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {requestSentInfo && (
                <div
                  id="hub-join-request-sent"
                  className="flex items-start gap-2 rounded-xl border border-[#C6DFD2] bg-[#EDF5F0] px-3 py-2.5 text-[12px] font-light leading-relaxed text-[#143B2B]"
                >
                  <Check className="mt-0.5 h-4 w-4 shrink-0 stroke-[2] text-[#143B2B]" />
                  <p className="break-words">
                    {lang === 'fr'
                      ? `Demande envoyée ! L’Admin du voyage « ${requestSentInfo.tripTitle} » a été prévenu. Dès qu’il acceptera votre demande, le voyage apparaîtra ici.`
                      : `Request sent! The Admin of "${requestSentInfo.tripTitle}" has been notified. As soon as they approve your request, the trip will appear here.`}
                  </p>
                </div>
              )}
            </form>
          )}
        </section>
      </main>
    </div>
  );
}

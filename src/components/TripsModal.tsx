import { useState, type FormEvent } from 'react';
import { Archive, Check, KeyRound, Plus, X } from 'lucide-react';
import { UI_TEXT } from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import type { MemberRole, TripSummary } from '../types/trip';
import { useModalBackHandler } from '../utils/backNavigation';
import { getTripTimeStatus } from '../utils/tripDay';
import { CreateTripWizard } from './CreateTripWizard';

export function TripsModal() {
  const {
    lang,
    trips,
    syncStatus,
    tripsModalOpen,
    setTripsModalOpen,
    switchTrip,
    joinTripByCode,
  } = useTrip();

  useModalBackHandler(tripsModalOpen, () => setTripsModalOpen(false));

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

  if (!tripsModalOpen) return null;

  const t = UI_TEXT[lang];

  const getRoleLabel = (role?: MemberRole) => {
    if (!role) return null;
    if (role === 'admin') return t.auth.adminRole;
    if (role === 'editor') return t.auth.editorRole;
    return t.auth.viewerRole;
  };

  const handleClose = () => {
    setJoinError(null);
    setTripsModalOpen(false);
  };

  const handleSelectTrip = (tripId: string) => {
    switchTrip(tripId);
    setShowCreateForm(false);
    setJoinError(null);
    setTripsModalOpen(false);
  };

  const handleJoinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim();
    if (!cleaned) return;
    setJoinError(null);
    const res = await joinTripByCode(cleaned);
    if (!res.ok) {
      setJoinError(res.error || 'Error');
      return;
    }
    setJoinCode('');
    setShowCreateForm(false);
    setTripsModalOpen(false);
  };

  return (
    <div
      id="trips-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trips-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#143B2B]/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-[#ECE7DE] bg-[#FAF8F4] px-5 pt-5 pb-7 shadow-2xl sm:rounded-3xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-[10.5px] font-normal uppercase tracking-[0.16em] text-[#B39258]">
              {t.trips.eyebrow}
            </span>
            <h2
              id="trips-modal-title"
              className="font-editorial mt-0.5 text-[28px] font-normal leading-tight text-[#143B2B]"
            >
              {t.trips.title}
            </h2>
          </div>
          <button
            type="button"
            id="trips-modal-close-btn"
            onClick={handleClose}
            aria-label={t.cancel}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#ECE7DE] bg-white text-[#5F7067] hover:text-[#143B2B]"
          >
            <X className="h-4 w-4 stroke-[1.6]" />
          </button>
        </div>

        {/* Trips list */}
        {(() => {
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

          const renderItem = (trip: TripSummary) => {
            const isActive = trip.id === syncStatus.familyCode;
            const roleLabel = getRoleLabel(trip.role);
            const status = getTripTimeStatus(trip.startDate, trip.endDate);
            return (
              <button
                key={trip.id}
                id={`trip-item-${trip.id}`}
                type="button"
                onClick={() => handleSelectTrip(trip.id)}
                className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left transition ${
                  isActive
                    ? 'border-[#143B2B] bg-white shadow-[0_2px_8px_rgba(20,59,43,0.06)]'
                    : 'border-[#ECE7DE] bg-white/80 hover:border-[#B39258]/80 hover:bg-white'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-lg border ${
                      isActive
                        ? 'border-[#B39258]/80 bg-[#143B2B] text-[#FAF8F4]'
                        : 'border-[#ECE7DE] bg-[#FAF8F4] text-[#143B2B]'
                    }`}
                  >
                    <span className="font-editorial text-[9.5px] font-medium tracking-[0.14em] leading-none">
                      {trip.monogramTop}
                    </span>
                    <span className="my-0.5 h-[0.75px] w-4 bg-[#B39258]" />
                    <span
                      className={`font-editorial text-[8.5px] font-normal tracking-[0.1em] leading-none ${
                        isActive ? 'text-[#D7BD8A]' : 'text-[#8F7038]'
                      }`}
                    >
                      {trip.monogramBottom}
                    </span>
                  </div>

                  <div className="min-w-0">
                    <p className="font-editorial truncate text-[19px] font-medium leading-tight text-[#143B2B]">
                      {trip.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] font-light text-[#5F7067]">
                      {trip.subtitle || trip.destination}
                    </p>
                    {(status === 'past' || trip.archived) && (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {status === 'past' && (
                          <span className="rounded-full bg-[#F2EFE8] px-2 py-0.5 text-[9.5px] font-medium text-[#6B7670]">
                            {lang === 'fr' ? 'Terminé' : 'Completed'}
                          </span>
                        )}
                        {trip.archived && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[#F8F3E9] px-2 py-0.5 text-[9.5px] font-medium text-[#83662F]">
                            <Archive className="h-2.5 w-2.5" />
                            <span>{lang === 'fr' ? 'Archivé' : 'Archived'}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {roleLabel && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-normal ${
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
                  {isActive && (
                    <span
                      aria-label={t.trips.activeBadge}
                      className="flex h-6 w-6 items-center justify-center rounded-full bg-[#143B2B] text-[#FAF8F4]"
                    >
                      <Check className="h-3.5 w-3.5 stroke-[2]" />
                    </span>
                  )}
                </div>
              </button>
            );
          };

          return (
            <div className="mt-4 space-y-4">
              {activeTrips.length > 0 && (
                <div className="space-y-2">
                  {pastTrips.length > 0 && (
                    <p className="px-1 text-[10px] font-medium uppercase tracking-[0.16em] text-[#B39258]">
                      {lang === 'fr' ? 'En cours & à venir' : 'Ongoing & upcoming'}
                    </p>
                  )}
                  <div className="space-y-2.5">{activeTrips.map(renderItem)}</div>
                </div>
              )}
              {pastTrips.length > 0 && (
                <div className="space-y-2">
                  <p className="px-1 text-[10px] font-medium uppercase tracking-[0.16em] text-[#8A9690]">
                    {lang === 'fr' ? 'Voyages passés' : 'Past trips'}
                  </p>
                  <div className="space-y-2.5">{pastTrips.map(renderItem)}</div>
                </div>
              )}
            </div>
          );
        })()}

        {/* + Nouveau voyage quiz wizard */}
        <div className="mt-4">
          <button
            type="button"
            id="trips-new-toggle-btn"
            onClick={() => setShowCreateForm(true)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[#D8CEBC] bg-white/80 py-2.5 text-[12.5px] font-normal text-[#143B2B] transition hover:border-[#B39258] hover:bg-white"
          >
            <Plus className="h-4 w-4 stroke-[1.6] text-[#B39258]" />
            <span>{t.trips.newTripBtn}</span>
          </button>

          <CreateTripWizard
            open={showCreateForm}
            onClose={() => setShowCreateForm(false)}
            onCreated={() => {
              setShowCreateForm(false);
              setTripsModalOpen(false);
            }}
          />
        </div>

        {/* Join by code */}
        <form
          onSubmit={(e) => void handleJoinSubmit(e)}
          className="mt-5 border-t border-[#ECE7DE] pt-4"
        >
          <label
            htmlFor="join-trip-code-input"
            className="mb-1.5 flex items-center gap-1.5 text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
          >
            <KeyRound className="h-3.5 w-3.5 stroke-[1.5] text-[#B39258]" />
            <span>{t.trips.joinHeading}</span>
          </label>
          <div className="flex gap-2">
            <input
              id="join-trip-code-input"
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder={t.trips.joinPlaceholder}
              className="min-w-0 flex-1 rounded-xl border border-[#ECE7DE] bg-white px-3 py-2 text-[12px] font-medium uppercase tracking-wider text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
            />
            <button
              id="join-trip-submit-btn"
              type="submit"
              className="shrink-0 rounded-xl border border-[#ECE7DE] bg-white px-3.5 py-2 text-[12px] font-normal text-[#143B2B] hover:border-[#B39258]"
            >
              {t.trips.joinBtn}
            </button>
          </div>
          {joinError && (
            <p className="mt-2 rounded-xl bg-[#FCF5F5] px-3 py-2 text-[11.5px] text-[#7C2D36]">
              {joinError}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}

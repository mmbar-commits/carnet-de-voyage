import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  Play,
  Plus,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { getDayLabel } from '../i18n/translations';
import { generateVideoStoryboardRemote } from '../store/sync';
import { useTrip } from '../store/TripContext';
import type { TripDay, TripState } from '../types/trip';
import { useModalBackHandler } from '../utils/backNavigation';
import {
  renderSouvenirVideo,
  type SouvenirRenderResult,
  type SouvenirSceneInput,
  type VideoAspect,
  type VideoMusicMode,
} from '../utils/souvenirVideoEngine';

interface SouvenirVideoModalProps {
  open: boolean;
  onClose: () => void;
}

function buildFallbackStoryboard(
  state: TripState,
  days: TripDay[],
  lang: 'fr' | 'en'
): SouvenirSceneInput[] {
  const isFr = lang === 'fr';
  const scenes: SouvenirSceneInput[] = [];
  const maxScenes = 7;

  // Spread scenes evenly across days that have non-transport steps or memories
  const candidateDays = days.filter((d) => {
    const hasSteps = state.steps.some((s) => s.dayId === d.id && s.kind !== 'transport');
    const hasMem = Boolean(state.memories[d.id]?.note?.trim());
    return hasSteps || hasMem;
  });

  const pool = candidateDays.length > 0 ? candidateDays : days;
  const stride = Math.max(1, Math.floor(pool.length / maxScenes));

  for (let i = 0; i < pool.length && scenes.length < maxScenes; i += stride) {
    const d = pool[i];
    const dl = getDayLabel(d, lang);
    const dSteps = state.steps
      .filter((s) => s.dayId === d.id && s.kind !== 'transport')
      .sort((a, b) => a.order - b.order);
    const doneSteps = dSteps.filter((s) => s.done);
    const primaryStep = doneSteps[0] ?? dSteps[0];
    const memory = state.memories[d.id]?.note?.trim();

    scenes.push({
      id: `scene-${d.id}-${i}`,
      dayNumber: d.dayNumber,
      dayLabel: `${isFr ? 'J' : 'D'}${d.dayNumber} · ${dl.dateShort}`,
      title: primaryStep?.title || d.title || dl.dateShort,
      caption: memory
        ? memory.split(/\n/)[0].slice(0, 90)
        : primaryStep?.location || d.title || '',
      mediaHint: i % 3 === 1 ? 'video' : 'photo',
    });
  }

  return scenes;
}

export function SouvenirVideoModal({ open, onClose }: SouvenirVideoModalProps) {
  const { lang, state, days } = useTrip();
  const isFr = lang === 'fr';

  useModalBackHandler(open, onClose);

  const [scenes, setScenes] = useState<SouvenirSceneInput[]>([]);
  const [aspect, setAspect] = useState<VideoAspect>('portrait');
  const [music, setMusic] = useState<VideoMusicMode>('piano');
  const [customAudioFile, setCustomAudioFile] = useState<File | undefined>(undefined);

  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [rendering, setRendering] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [result, setResult] = useState<(SouvenirRenderResult & { url: string }) | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const createdUrlsRef = useRef<string[]>([]);

  // Initialize storyboard on first open
  useEffect(() => {
    if (open && scenes.length === 0) {
      setScenes(buildFallbackStoryboard(state, days, lang));
    }
  }, [open, scenes.length, state, days, lang]);

  // Cleanup object URLs & active renders on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      for (const u of createdUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      createdUrlsRef.current = [];
    };
  }, []);

  const readyCount = useMemo(
    () => scenes.filter((s) => Boolean(s.previewUrl)).length,
    [scenes]
  );

  const statsLine = useMemo(() => {
    const nonTransport = state.steps.filter((s) => s.kind !== 'transport');
    const done = nonTransport.filter((s) => s.done);
    const effective = done.length > 0 ? done : nonTransport;
    const places = new Set(
      effective.map((s) => (s.location || s.title).trim().toLowerCase()).filter(Boolean)
    );
    return isFr
      ? `${days.length} jours · ${effective.length} étapes · ${places.size} lieux`
      : `${days.length} days · ${effective.length} steps · ${places.size} places`;
  }, [days.length, isFr, state.steps]);

  if (!open) return null;

  const handleGenerateAiStoryboard = async () => {
    setAiBusy(true);
    setAiError(null);
    try {
      const recapDays = days.map((d) => {
        const dSteps = state.steps
          .filter((s) => s.dayId === d.id && s.kind !== 'transport')
          .sort((a, b) => a.order - b.order);
        const done = dSteps.filter((s) => s.done);
        const chosen = done.length > 0 ? done : dSteps;
        const dl = getDayLabel(d, lang);
        return {
          dayNumber: d.dayNumber,
          dateLong: dl.dateLong,
          dayTitle: d.title,
          steps: chosen.map((s) => (s.location ? `${s.title} (${s.location})` : s.title)),
          memory: state.memories[d.id]?.note?.trim() || undefined,
        };
      });

      const aiScenes = await generateVideoStoryboardRemote({
        tripTitle: state.meta.title,
        destination: state.meta.destination,
        dateRange:
          state.meta.subtitle || `${state.meta.startDate} – ${state.meta.endDate}`,
        recapDays,
        people: state.people,
        language: lang,
      });

      setScenes((prev) =>
        aiScenes.map((sc, idx) => {
          // Preserve already attached media if same dayNumber exists
          const existing = prev.find((p) => p.dayNumber === sc.dayNumber && p.previewUrl);
          return {
            id: `ai-scene-${idx}-${Date.now()}`,
            dayNumber: sc.dayNumber,
            dayLabel: sc.dayLabel,
            title: sc.title,
            caption: sc.caption,
            mediaHint: sc.mediaHint,
            file: existing?.file,
            previewUrl: existing?.previewUrl,
            mediaType: existing?.mediaType,
          };
        })
      );
    } catch (err: unknown) {
      setAiError(
        err instanceof Error
          ? err.message
          : isFr
            ? 'Impossible de générer le storyboard IA.'
            : 'Unable to generate AI storyboard.'
      );
    } finally {
      setAiBusy(false);
    }
  };

  const handlePickMedia = (sceneId: string, file?: File) => {
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    const url = URL.createObjectURL(file);
    createdUrlsRef.current.push(url);
    setScenes((prev) =>
      prev.map((sc) =>
        sc.id === sceneId
          ? {
              ...sc,
              file,
              previewUrl: url,
              mediaType: isVideo ? 'video' : 'image',
            }
          : sc
      )
    );
    setResult(null);
  };

  const handleMoveScene = (idx: number, dir: -1 | 1) => {
    setScenes((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleRemoveScene = (id: string) => {
    setScenes((prev) => prev.filter((sc) => sc.id !== id));
  };

  const handleAddScene = () => {
    const nextNum = scenes.length + 1;
    setScenes((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        dayNumber: Math.min(days.length || 1, nextNum),
        dayLabel: isFr ? `Souvenir ${nextNum}` : `Memory ${nextNum}`,
        title: isFr ? 'Un beau moment' : 'A special moment',
        caption: '',
        mediaHint: 'photo',
      },
    ]);
  };

  const buildVideoConfig = () => ({
    aspect,
    music,
    customAudioFile,
    monogramTop: state.meta.monogramTop,
    monogramBottom: state.meta.monogramBottom,
    tripTitle: state.meta.title,
    destination: state.meta.destination,
    dateRange: state.meta.subtitle || `${state.meta.startDate} – ${state.meta.endDate}`,
    travelers: state.people.join(' · '),
    closingQuote:
      state.tripRecap?.closingQuote ||
      (isFr
        ? `Des souvenirs précieux à ${state.meta.destination}`
        : `Precious memories in ${state.meta.destination}`),
    statsLine,
    lang,
  });

  const handleRunEngine = async (record: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas || readyCount === 0) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setRenderError(null);
    setProgressPct(0);
    setProgressLabel('');
    if (record) {
      setResult(null);
      setRendering(true);
    } else {
      setPreviewing(true);
    }

    try {
      const res = await renderSouvenirVideo({
        canvas,
        scenes,
        config: buildVideoConfig(),
        record,
        signal: controller.signal,
        onProgress: (pct, lbl) => {
          setProgressPct(pct);
          setProgressLabel(lbl);
        },
      });
      if (record && res) {
        const url = URL.createObjectURL(res.blob);
        createdUrlsRef.current.push(url);
        setResult({ ...res, url });
      }
    } catch (err: unknown) {
      setRenderError(
        err instanceof Error
          ? err.message
          : isFr
            ? 'Erreur pendant le montage vidéo.'
            : 'Error during video rendering.'
      );
    } finally {
      setRendering(false);
      setPreviewing(false);
    }
  };

  const handleCancelRun = () => {
    abortRef.current?.abort();
    setRendering(false);
    setPreviewing(false);
  };

  const handleDownload = () => {
    if (!result) return;
    const slug = state.meta.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '');
    const a = document.createElement('a');
    a.href = result.url;
    a.download = `${slug || 'carnet-souvenir'}.${result.extension}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleShare = async () => {
    if (!result || typeof navigator.share !== 'function') return;
    const slug = state.meta.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '');
    const file = new File(
      [result.blob],
      `${slug || 'carnet-souvenir'}.${result.extension}`,
      { type: result.mimeType }
    );
    try {
      if (navigator.canShare && !navigator.canShare({ files: [file] })) {
        handleDownload();
        return;
      }
      await navigator.share({
        title: state.meta.title,
        text: isFr
          ? `Vidéo souvenir — ${state.meta.title}`
          : `Souvenir video — ${state.meta.title}`,
        files: [file],
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const isBusy = rendering || previewing;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="souvenir-video-title"
      className="fixed inset-0 z-[75] flex items-end justify-center bg-[#143B2B]/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onClose();
      }}
    >
      <div
        className="flex max-h-[94dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[#E7E2D8] bg-[#FAF8F4] shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E7E2D8] bg-white px-5 pt-4 pb-3">
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-[#B39258]">
              {isFr ? 'Studio Souvenir · 100 % privé' : 'Souvenir Studio · 100% private'}
            </p>
            <h2
              id="souvenir-video-title"
              className="font-editorial truncate text-[24px] font-medium leading-tight text-[#143B2B]"
            >
              {isFr ? 'Vidéo souvenir' : 'Souvenir Video'}
            </h2>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label={isFr ? 'Fermer' : 'Close'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E7E2D8] bg-[#FAF8F4] text-[#5F7067] hover:text-[#143B2B] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
          {/* Live Canvas Preview / Render Area */}
          <div className={isBusy ? 'block' : 'hidden'}>
            <div className="ivy-card space-y-2.5 rounded-2xl p-3">
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#143B2B]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B39258]" />
                  <span>
                    {rendering
                      ? isFr
                        ? `Montage en cours… ${progressPct}%`
                        : `Rendering… ${progressPct}%`
                      : isFr
                        ? `Aperçu en cours… ${progressPct}%`
                        : `Previewing… ${progressPct}%`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={handleCancelRun}
                  className="inline-flex items-center gap-1 rounded-full border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-1 text-[11px] font-medium text-[#7C2D36]"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                  <span>{isFr ? 'Arrêter' : 'Stop'}</span>
                </button>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECE7DE]">
                <div
                  className="h-full rounded-full bg-[#143B2B] transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              {progressLabel && (
                <p className="truncate text-[11px] font-light text-[#5F7067]">
                  {progressLabel}
                </p>
              )}
              <div className="flex justify-center">
                <canvas
                  ref={canvasRef}
                  className={`rounded-xl bg-[#0F251C] shadow-md ${
                    aspect === 'portrait' ? 'h-72 w-auto' : 'h-auto w-full'
                  }`}
                />
              </div>
              {rendering && (
                <p className="text-center text-[10.5px] font-light text-[#8F7038]">
                  {isFr
                    ? 'Gardez cet écran ouvert quelques secondes pendant l’enregistrement.'
                    : 'Keep this screen open for a few seconds while recording.'}
                </p>
              )}
            </div>
          </div>

          {/* Generated Result Player */}
          {result && !isBusy && (
            <div className="ivy-card space-y-3 rounded-2xl border-[#C6DFD2] bg-[#F5FAF7] p-4">
              <div className="flex items-center gap-2 text-[12.5px] font-medium text-[#143B2B]">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#143B2B] text-[#FAF8F4]">
                  <Check className="h-3 w-3 stroke-[2.5]" />
                </span>
                <span>
                  {isFr ? 'Votre vidéo souvenir est prête !' : 'Your souvenir video is ready!'}
                </span>
              </div>
              <video
                src={result.url}
                controls
                playsInline
                className={`mx-auto rounded-xl bg-black ${
                  aspect === 'portrait' ? 'max-h-80 w-auto' : 'w-full'
                }`}
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  id="souvenir-video-download-btn"
                  onClick={handleDownload}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#143B2B] py-2.5 text-[12.5px] font-medium text-[#FAF8F4]"
                >
                  <Download className="h-4 w-4 text-[#D7BD8A]" />
                  <span>{isFr ? 'Télécharger' : 'Download'}</span>
                </button>
                <button
                  type="button"
                  id="souvenir-video-share-btn"
                  onClick={() => void handleShare()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D8CEBC] bg-white py-2.5 text-[12.5px] font-medium text-[#143B2B]"
                >
                  <Share2 className="h-4 w-4 text-[#B39258]" />
                  <span>{isFr ? 'Partager' : 'Share'}</span>
                </button>
              </div>
            </div>
          )}

          {renderError && (
            <p className="rounded-xl bg-[#FCF5F5] px-3 py-2 text-[12px] font-light text-[#7C2D36]">
              {renderError}
            </p>
          )}

          {/* Step 1: Storyboard + Media Picker */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-[#B39258]">
                  {isFr ? '1. Moments & médias' : '1. Moments & media'}
                </p>
                <p className="text-[11.5px] font-light text-[#5F7067]">
                  {readyCount}/{scenes.length}{' '}
                  {isFr ? 'scènes illustrées' : 'scenes with media'}
                </p>
              </div>
              <button
                type="button"
                id="souvenir-ai-storyboard-btn"
                disabled={aiBusy || isBusy}
                onClick={() => void handleGenerateAiStoryboard()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#DFD1B5] bg-[#F8F3E9] px-3 py-1.5 text-[11.5px] font-medium text-[#143B2B] transition hover:border-[#B39258] disabled:opacity-50"
              >
                {aiBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B39258]" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#B39258]" />
                )}
                <span>
                  {aiBusy
                    ? isFr
                      ? 'Sélection IA…'
                      : 'AI picking…'
                    : isFr
                      ? 'Proposer avec l’IA'
                      : 'Suggest with AI'}
                </span>
              </button>
            </div>

            {aiError && (
              <p className="rounded-xl bg-[#FCF5F5] px-3 py-2 text-[12px] font-light text-[#7C2D36]">
                {aiError}
              </p>
            )}

            <div className="space-y-2.5">
              {scenes.map((sc, idx) => (
                <div
                  key={sc.id}
                  className="ivy-card flex items-start gap-3 rounded-2xl p-3"
                >
                  {/* Media picker thumbnail */}
                  <label className="relative flex h-20 w-16 shrink-0 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-[#D8CEBC] bg-[#FAF8F4] text-center transition hover:border-[#B39258]">
                    <input
                      type="file"
                      accept="image/*,video/*"
                      disabled={isBusy}
                      className="hidden"
                      onChange={(e) => {
                        handlePickMedia(sc.id, e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    {sc.previewUrl ? (
                      sc.mediaType === 'video' ? (
                        <>
                          <video
                            src={sc.previewUrl}
                            muted
                            playsInline
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute right-1 bottom-1 rounded-full bg-[#143B2B]/85 p-1 text-white">
                            <Video className="h-2.5 w-2.5" />
                          </span>
                        </>
                      ) : (
                        <img
                          src={sc.previewUrl}
                          alt={sc.title}
                          className="h-full w-full object-cover"
                        />
                      )
                    ) : (
                      <div className="flex flex-col items-center gap-1 px-1 text-[#8F7038]">
                        {sc.mediaHint === 'video' ? (
                          <Video className="h-4 w-4 stroke-[1.6]" />
                        ) : (
                          <ImageIcon className="h-4 w-4 stroke-[1.6]" />
                        )}
                        <span className="text-[9.5px] font-medium leading-tight">
                          {isFr ? 'Choisir' : 'Pick'}
                        </span>
                      </div>
                    )}
                  </label>

                  {/* Scene text inputs */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="rounded-full bg-[#F8F3E9] px-2 py-0.5 text-[10px] font-medium text-[#8F7038]">
                        {sc.dayLabel}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0 || isBusy}
                          onClick={() => handleMoveScene(idx, -1)}
                          aria-label={isFr ? 'Monter' : 'Move up'}
                          className="rounded-full p-1 text-[#5F7067] hover:bg-[#FAF8F4] disabled:opacity-30"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === scenes.length - 1 || isBusy}
                          onClick={() => handleMoveScene(idx, 1)}
                          aria-label={isFr ? 'Descendre' : 'Move down'}
                          className="rounded-full p-1 text-[#5F7067] hover:bg-[#FAF8F4] disabled:opacity-30"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRemoveScene(sc.id)}
                          aria-label={isFr ? 'Retirer' : 'Remove'}
                          className="rounded-full p-1 text-[#7C2D36] hover:bg-[#FCF5F5] disabled:opacity-30"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={sc.title}
                      disabled={isBusy}
                      onChange={(e) =>
                        setScenes((prev) =>
                          prev.map((p) =>
                            p.id === sc.id ? { ...p, title: e.target.value } : p
                          )
                        )
                      }
                      className="w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-[13px] font-medium text-[#143B2B] focus:border-[#ECE7DE] focus:bg-[#FAF8F4] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={sc.caption}
                      disabled={isBusy}
                      placeholder={
                        isFr ? 'Petite légende souvenir (optionnel)…' : 'Short caption (optional)…'
                      }
                      onChange={(e) =>
                        setScenes((prev) =>
                          prev.map((p) =>
                            p.id === sc.id ? { ...p, caption: e.target.value } : p
                          )
                        )
                      }
                      className="w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-[11.5px] font-light text-[#5F7067] focus:border-[#ECE7DE] focus:bg-[#FAF8F4] focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              disabled={isBusy}
              onClick={handleAddScene}
              className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#D8CEBC] bg-white/70 py-2.5 text-[12px] font-medium text-[#143B2B] transition hover:border-[#B39258] disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5 text-[#B39258]" />
              <span>{isFr ? 'Ajouter un moment' : 'Add a moment'}</span>
            </button>
          </div>

          {/* Step 2: Format & Music */}
          <div className="ivy-card space-y-3 rounded-2xl p-4">
            <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-[#B39258]">
              {isFr ? '2. Format & ambiance' : '2. Format & music'}
            </p>

            {/* Format */}
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['portrait', isFr ? 'Portrait 9:16 (Mobile)' : 'Portrait 9:16 (Mobile)'],
                  ['landscape', isFr ? 'Paysage 16:9 (TV)' : 'Landscape 16:9 (TV)'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  disabled={isBusy}
                  onClick={() => setAspect(val)}
                  className={`rounded-xl border py-2 text-[11.5px] font-medium transition ${
                    aspect === val
                      ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                      : 'border-[#ECE7DE] bg-[#FAF8F4] text-[#5F7067]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Music */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ['piano', isFr ? 'Piano' : 'Piano'],
                    ['acoustic', isFr ? 'Balade' : 'Acoustic'],
                    ['custom', isFr ? 'Audio' : 'Custom'],
                    ['none', isFr ? 'Muet' : 'Mute'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    disabled={isBusy}
                    onClick={() => setMusic(val)}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl border py-1.5 text-[11px] font-medium transition ${
                      music === val
                        ? 'border-[#B39258] bg-[#B39258] text-white'
                        : 'border-[#ECE7DE] bg-[#FAF8F4] text-[#5F7067]'
                    }`}
                  >
                    {val !== 'none' && <Music className="h-3 w-3" />}
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              {music === 'custom' && (
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-[#D8CEBC] bg-[#FAF8F4] px-3 py-2 text-[11.5px] text-[#143B2B]">
                  <span className="truncate">
                    {customAudioFile
                      ? customAudioFile.name
                      : isFr
                        ? 'Choisir un fichier MP3 / M4A…'
                        : 'Choose an MP3 / M4A file…'}
                  </span>
                  <input
                    type="file"
                    accept="audio/*"
                    disabled={isBusy}
                    className="hidden"
                    onChange={(e) => setCustomAudioFile(e.target.files?.[0])}
                  />
                  <span className="shrink-0 font-medium text-[#B39258]">
                    {isFr ? 'Parcourir' : 'Browse'}
                  </span>
                </label>
              )}
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 items-center gap-2 border-t border-[#E7E2D8] bg-[#FAF8F4] px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={readyCount === 0 || isBusy}
            onClick={() => void handleRunEngine(false)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D8CEBC] bg-white px-4 py-3 text-[12.5px] font-medium text-[#143B2B] transition hover:border-[#B39258] disabled:opacity-40"
          >
            <Play className="h-3.5 w-3.5 fill-current text-[#B39258]" />
            <span>{isFr ? 'Aperçu' : 'Preview'}</span>
          </button>
          <button
            type="button"
            id="souvenir-video-render-btn"
            disabled={readyCount === 0 || isBusy}
            onClick={() => void handleRunEngine(true)}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#143B2B] py-3 text-[13px] font-medium text-[#FAF8F4] shadow-xs transition hover:bg-[#1E543E] disabled:opacity-40"
          >
            <Film className="h-4 w-4 text-[#D7BD8A]" />
            <span>
              {isFr
                ? `Générer la vidéo (${readyCount})`
                : `Generate video (${readyCount})`}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

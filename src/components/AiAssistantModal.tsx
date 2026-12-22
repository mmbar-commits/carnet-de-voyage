import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  FileText,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  askTripAssistantRemote,
  type AssistantAction,
  type AssistantAttachment,
} from '../store/sync';
import { useTrip } from '../store/TripContext';
import { useModalBackHandler } from '../utils/backNavigation';
import { formatTravelersForAi } from '../utils/compatibility';
import { getTodayIsoInTimezone } from '../utils/tripDay';

interface AiAssistantModalProps {
  onClose: () => void;
}

interface PendingAttachment extends AssistantAttachment {
  id: string;
  previewUrl?: string;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  attachments?: Array<{ name: string; mimeType: string; previewUrl?: string }>;
  actions?: AssistantAction[];
  status?: 'pending' | 'applied' | 'dismissed';
  error?: boolean;
}

const MAX_ATTACHMENTS = 3;
const MAX_PDF_BYTES = 4.5 * 1024 * 1024;

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function compressImageFile(file: File): Promise<{ data: string; mimeType: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        const base64 = dataUrl.split(',')[1] ?? '';
        URL.revokeObjectURL(url);
        resolve({ data: base64, mimeType: 'image/jpeg', previewUrl: dataUrl });
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Invalid image'));
    };
    img.src = url;
  });
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function AiAssistantModal({ onClose }: AiAssistantModalProps) {
  useModalBackHandler(true, onClose);
  const {
    lang,
    state,
    days,
    selectedDayId,
    canEdit,
    canViewBudget,
    addStep,
    updateStep,
    deleteStep,
    addFlight,
    addExpense,
    addChecklistItem,
    toggleChecklistItem,
    addPracticalNote,
  } = useTrip();

  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [viewportBox, setViewportBox] = useState<{
    height: number;
    offsetTop: number;
    keyboardOpen: boolean;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const speechSupported = Boolean(getSpeechRecognitionCtor());

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [input]);

  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const syncViewport = () => {
      const keyboardOpen = window.innerHeight - vv.height > 120;
      setViewportBox({
        height: Math.round(vv.height),
        offsetTop: Math.round(vv.offsetTop),
        keyboardOpen,
      });
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [turns, busy, viewportBox?.height]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  const suggestions = canEdit
    ? lang === 'fr'
      ? [
          'Ajoute un dîner ce soir à 19h30',
          'Quel est notre programme du jour ?',
          'Qu’est-ce qu’il reste à réserver ?',
        ]
      : [
          'Add dinner tonight at 19h30',
          'What is our plan for today?',
          'What still needs booking?',
        ]
    : lang === 'fr'
      ? [
          'Quel est le programme aujourd’hui ?',
          'Quels sont nos horaires de vol ?',
          'Qu’est-ce qu’il reste à réserver ?',
        ]
      : [
          'What is the plan today?',
          'What are our flight times?',
          'What still needs booking?',
        ];

  const toggleVoice = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = lang === 'fr' ? 'fr-FR' : 'en-GB';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const buildTripContext = () => {
    const budgetData = canViewBudget
      ? (() => {
          const total =
            Math.round(
              state.expenses.reduce((sum, e) => sum + e.amountGbp, 0) * 100
            ) / 100;
          const paid =
            Math.round(
              state.expenses
                .filter((e) => e.paid)
                .reduce((sum, e) => sum + e.amountGbp, 0) * 100
            ) / 100;
          return {
            budgetSummary: {
              tripCurrency: state.currencies.tripCurrency,
              homeCurrency: state.currencies.homeCurrency,
              exchangeRateToHome: state.rates.madPerGbp,
              totalTripCurrency: total,
              paidTripCurrency: paid,
              remainingTripCurrency: Math.round((total - paid) * 100) / 100,
              expenseCount: state.expenses.length,
            },
            expenses: state.expenses.map((e) => ({
              id: e.id,
              dayId: e.dayId,
              title: e.title,
              category: e.category,
              amount: e.amountGbp,
              paid: e.paid,
              person: e.forAll ? 'Tous' : e.people?.join(', ') || e.person,
            })),
          };
        })()
      : {};

    return {
      title: state.meta.title,
      destination: state.meta.destination,
      currency: state.currencies.tripCurrency,
      people: formatTravelersForAi(state.people, state.travelerAges, lang),
      ...budgetData,
      days: days.map((d) => ({
        id: d.id,
        dayNumber: d.dayNumber,
        dateShort: d.dateShort,
        weekdayFull: d.weekdayFull,
        title: d.title,
      })),
      steps: state.steps.map((s) => ({
        id: s.id,
        dayId: s.dayId,
        timeStart: s.timeStart,
        timeEnd: s.timeEnd,
        kind: s.kind ?? 'activite',
        title: s.title,
        location: s.location,
        bookingStatus: s.bookingStatus,
        costGbp: canViewBudget ? s.costGbp : undefined,
        done: s.done,
      })),
      flights: (state.flights ?? []).map((f) => ({
        direction: f.direction,
        flightNumber: f.flightNumber,
        airline: f.airline,
        date: f.date,
        from: f.from,
        to: f.to,
        departure: f.departure,
        arrival: f.arrival,
        fromTerminal: f.fromTerminal,
        toTerminal: f.toTerminal,
      })),
      checklist: state.checklist.map((c) => ({
        id: c.id,
        label: c.label,
        checked: c.checked,
      })),
    };
  };

  const handleFilesSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setAttachError(null);

    const remaining = MAX_ATTACHMENTS - pendingAttachments.length;
    if (remaining <= 0) {
      setAttachError(
        lang === 'fr'
          ? `Maximum ${MAX_ATTACHMENTS} fichiers par message.`
          : `Maximum ${MAX_ATTACHMENTS} files per message.`
      );
      e.target.value = '';
      return;
    }

    const picked = Array.from(fileList).slice(0, remaining);
    const added: PendingAttachment[] = [];

    for (const file of picked) {
      const mime = file.type.toLowerCase();
      if (mime === 'application/pdf') {
        if (file.size > MAX_PDF_BYTES) {
          setAttachError(
            lang === 'fr'
              ? `Le PDF « ${file.name} » dépasse 4,5 Mo.`
              : `PDF "${file.name}" exceeds 4.5 MB.`
          );
          continue;
        }
        try {
          const data = await readFileAsBase64(file);
          added.push({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            mimeType: 'application/pdf',
            data,
          });
        } catch {
          setAttachError(
            lang === 'fr'
              ? `Impossible de lire « ${file.name} ».`
              : `Could not read "${file.name}".`
          );
        }
      } else if (mime.startsWith('image/')) {
        try {
          const compressed = await compressImageFile(file);
          added.push({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            mimeType: compressed.mimeType,
            data: compressed.data,
            previewUrl: compressed.previewUrl,
          });
        } catch {
          setAttachError(
            lang === 'fr'
              ? `Impossible de charger l’image « ${file.name} ».`
              : `Could not load image "${file.name}".`
          );
        }
      } else {
        setAttachError(
          lang === 'fr'
            ? 'Format non pris en charge (images ou PDF uniquement).'
            : 'Unsupported format (images or PDF only).'
        );
      }
    }

    if (added.length > 0) {
      setPendingAttachments((prev) => [...prev, ...added].slice(0, MAX_ATTACHMENTS));
    }
    e.target.value = '';
  };

  const removePendingAttachment = (id: string) => {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== id));
    setAttachError(null);
  };

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    const filesToSend = [...pendingAttachments];
    if ((!text && filesToSend.length === 0) || busy) return;

    const displayUserText =
      text ||
      (lang === 'fr'
        ? filesToSend.length > 1
          ? `Analyser ces ${filesToSend.length} documents de réservation`
          : 'Analyser ce document de réservation'
        : filesToSend.length > 1
          ? `Analyze these ${filesToSend.length} booking documents`
          : 'Analyze this booking document');

    const userTurn: ChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: displayUserText,
      attachments:
        filesToSend.length > 0
          ? filesToSend.map((f) => ({
              name: f.name,
              mimeType: f.mimeType,
              previewUrl: f.previewUrl,
            }))
          : undefined,
    };

    const historyPayload = turns.slice(-6).map((t) => ({
      role: t.role,
      text: t.text,
    }));

    setTurns((prev) => [...prev, userTurn]);
    setInput('');
    setPendingAttachments([]);
    setAttachError(null);
    setBusy(true);

    try {
      const res = await askTripAssistantRemote({
        message: text,
        history: historyPayload,
        attachments:
          filesToSend.length > 0
            ? filesToSend.map((f) => ({
                name: f.name,
                mimeType: f.mimeType,
                data: f.data,
              }))
            : undefined,
        canEdit,
        language: lang,
        todayIso: getTodayIsoInTimezone(state.meta.timezone),
        selectedDayId: selectedDayId || days[0]?.id || '',
        trip: buildTripContext(),
      });

      const assistantTurn: ChatTurn = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: res.reply,
        actions: canEdit && res.actions.length > 0 ? res.actions : undefined,
        status: canEdit && res.actions.length > 0 ? 'pending' : undefined,
      };
      setTurns((prev) => [...prev, assistantTurn]);
    } catch (err: unknown) {
      setTurns((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text:
            err instanceof Error
              ? err.message
              : lang === 'fr'
                ? 'Impossible de contacter l’assistant pour le moment.'
                : 'Unable to reach the assistant right now.',
          error: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const applyActions = (turnId: string, actions: AssistantAction[]) => {
    if (!canEdit) return;
    const validDayIds = new Set(days.map((d) => d.id));
    const fallbackDayId = selectedDayId || days[0]?.id || '';

    for (const action of actions) {
      switch (action.type) {
        case 'add_step': {
          const dayId = validDayIds.has(action.dayId) ? action.dayId : fallbackDayId;
          if (!dayId || !action.title?.trim()) break;
          addStep({
            dayId,
            kind: action.kind ?? 'activite',
            transportMode: action.kind === 'transport' ? action.transportMode ?? 'autre' : undefined,
            timeStart: action.timeStart?.trim() || '10h00',
            timeEnd: action.timeEnd?.trim() || undefined,
            title: action.title.trim(),
            location: action.location?.trim() || state.meta.destination,
            transport: action.transport?.trim() || undefined,
            description: action.description?.trim() || '',
            ayaRating: 'Adapté',
            ayaNote: '',
            adamRating: 'Adapté',
            adamNote: '',
            minAge: typeof action.minAge === 'number' ? action.minAge : undefined,
            bookingStatus: action.bookingStatus ?? 'entree_libre',
            done: false,
            costGbp:
              typeof action.costGbp === 'number' && !Number.isNaN(action.costGbp)
                ? Math.max(0, action.costGbp)
                : undefined,
            costNote: action.costNote?.trim() || undefined,
          });
          break;
        }
        case 'update_step': {
          if (!action.stepId) break;
          const patch: Record<string, unknown> = {};
          if (action.dayId && validDayIds.has(action.dayId)) patch.dayId = action.dayId;
          if (action.kind) patch.kind = action.kind;
          if (action.timeStart) patch.timeStart = action.timeStart.trim();
          if (action.timeEnd !== undefined) patch.timeEnd = action.timeEnd.trim() || undefined;
          if (action.title) patch.title = action.title.trim();
          if (action.location !== undefined) patch.location = action.location.trim();
          if (action.transport !== undefined) patch.transport = action.transport.trim() || undefined;
          if (action.description !== undefined) patch.description = action.description.trim();
          if (action.bookingStatus) patch.bookingStatus = action.bookingStatus;
          if (typeof action.costGbp === 'number' && !Number.isNaN(action.costGbp)) {
            patch.costGbp = Math.max(0, action.costGbp);
          }
          if (typeof action.done === 'boolean') patch.done = action.done;
          updateStep(action.stepId, patch);
          break;
        }
        case 'delete_step': {
          if (action.stepId) deleteStep(action.stepId);
          break;
        }
        case 'add_flight': {
          if (!action.flightNumber?.trim()) break;
          addFlight({
            direction: action.direction ?? 'outbound',
            flightNumber: action.flightNumber.trim(),
            airline: action.airline?.trim() || undefined,
            date: action.date?.trim() || state.meta.startDate || '',
            from: action.from?.trim() || '—',
            to: action.to?.trim() || '—',
            departure: action.departure?.trim() || '--:--',
            arrival: action.arrival?.trim() || '--:--',
            fromTerminal: action.fromTerminal?.trim() || undefined,
            toTerminal: action.toTerminal?.trim() || undefined,
            gateNote: action.gateNote?.trim() || undefined,
            baggageNote: action.baggageNote?.trim() || undefined,
          });
          break;
        }
        case 'add_expense': {
          if (!action.title?.trim() || typeof action.amountGbp !== 'number') break;
          const dayId =
            action.dayId === 'global'
              ? 'global'
              : action.dayId && validDayIds.has(action.dayId)
                ? action.dayId
                : fallbackDayId || 'global';
          const forAll = Boolean(action.forAll);
          const people = !forAll && Array.isArray(action.people) ? action.people.filter(Boolean) : undefined;
          addExpense({
            dayId,
            title: action.title.trim(),
            category: action.category ?? 'activites',
            amountGbp: Math.max(0, Math.round(action.amountGbp * 100) / 100),
            paid: Boolean(action.paid),
            forAll: forAll || undefined,
            people: people && people.length > 0 ? people : undefined,
            person: !forAll && people?.length === 1 ? people[0] : undefined,
            note: action.note?.trim() || undefined,
          });
          break;
        }
        case 'add_checklist': {
          if (action.label?.trim()) {
            addChecklistItem(action.label.trim(), action.category ?? 'bagages');
          }
          break;
        }
        case 'toggle_checklist': {
          if (action.itemId) toggleChecklistItem(action.itemId);
          break;
        }
        case 'add_note': {
          if (action.title?.trim() || action.content?.trim()) {
            addPracticalNote({
              title: action.title?.trim() || 'Note',
              content: action.content?.trim() || '',
              mapsQuery: action.mapsQuery?.trim() || undefined,
            });
          }
          break;
        }
      }
    }

    setTurns((prev) =>
      prev.map((t) => (t.id === turnId ? { ...t, status: 'applied' } : t))
    );
  };

  const dismissActions = (turnId: string) => {
    setTurns((prev) =>
      prev.map((t) => (t.id === turnId ? { ...t, status: 'dismissed' } : t))
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-assistant-title"
      style={
        viewportBox
          ? {
              top: `${viewportBox.offsetTop}px`,
              height: `${viewportBox.height}px`,
            }
          : undefined
      }
      className="fixed inset-x-0 top-0 bottom-0 z-[75] flex items-end justify-center bg-[#143B2B]/40 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        className={`flex w-full max-w-lg flex-col overflow-hidden border border-[#E7E2D8] bg-[#FAF8F4] shadow-xl sm:h-[80dvh] sm:rounded-3xl ${
          viewportBox?.keyboardOpen
            ? 'h-full rounded-none border-0'
            : 'h-[88%] max-h-full rounded-t-3xl'
        }`}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#E7E2D8] bg-white px-5 pt-4 pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#143B2B] text-[#D7BD8A]">
              <Sparkles className="h-4 w-4 stroke-[1.6]" />
            </span>
            <div className="min-w-0">
              <h2
                id="ai-assistant-title"
                className="font-editorial truncate text-[21px] font-medium leading-none text-[#143B2B]"
              >
                {lang === 'fr' ? 'Assistant Gemini' : 'Gemini Assistant'}
              </h2>
              <p className="mt-0.5 truncate text-[11px] font-light text-[#5F7067]">
                {state.meta.title}
                {!canEdit
                  ? lang === 'fr'
                    ? ' · Lecture seule'
                    : ' · Read-only'
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {turns.length > 0 && (
              <button
                type="button"
                onClick={() => setTurns([])}
                aria-label={lang === 'fr' ? 'Nouvelle discussion' : 'Clear chat'}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4] text-[#5F7067] hover:text-[#143B2B]"
              >
                <RotateCcw className="h-3.5 w-3.5 stroke-[1.6]" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4] text-[#143B2B]"
            >
              <X className="h-4 w-4 stroke-[1.6]" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4"
        >
          {turns.length === 0 && (
            <div className="space-y-4 py-4">
              <div className="rounded-2xl border border-[#ECE7DE] bg-white p-4 text-[13px] font-light leading-relaxed text-[#5F7067]">
                <p className="font-medium text-[#143B2B]">
                  {lang === 'fr'
                    ? 'Comment puis-je vous aider sur ce voyage ?'
                    : 'How can I help with this trip?'}
                </p>
                <p className="mt-1">
                  {canEdit
                    ? lang === 'fr'
                      ? 'Demandez-moi d’ajouter ou modifier une étape, joignez une capture ou un PDF de réservation (📎), ou consultez votre programme et budget.'
                      : 'Ask me to add or edit steps, attach a booking screenshot or PDF (📎), or check your schedule and budget.'
                    : lang === 'fr'
                      ? 'Posez-moi vos questions sur le programme, les vols, les réservations ou le budget.'
                      : 'Ask me anything about the itinerary, flights, bookings, or schedule.'}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void sendMessage(s)}
                    className="rounded-full border border-[#ECE7DE] bg-white px-3.5 py-2 text-left text-[12px] font-normal text-[#143B2B] transition hover:border-[#B39258]"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {turns.map((turn) => (
            <div
              key={turn.id}
              className={`flex flex-col ${
                turn.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                  turn.role === 'user'
                    ? 'bg-[#143B2B] font-normal text-[#FAF8F4]'
                    : turn.error
                      ? 'border border-[#7C2D36]/25 bg-[#FDF3F4] font-light text-[#7C2D36]'
                      : 'border border-[#ECE7DE] bg-white font-light text-[#143B2B]'
                }`}
              >
                {turn.attachments && turn.attachments.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {turn.attachments.map((att, idx) =>
                      att.previewUrl ? (
                        <img
                          key={idx}
                          src={att.previewUrl}
                          alt={att.name}
                          className="h-14 w-14 rounded-lg border border-white/25 object-cover"
                        />
                      ) : (
                        <span
                          key={idx}
                          className="inline-flex max-w-[180px] items-center gap-1.5 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-normal text-[#FAF8F4]"
                        >
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[#D7BD8A]" />
                          <span className="truncate">{att.name}</span>
                        </span>
                      )
                    )}
                  </div>
                )}

                <p className="whitespace-pre-wrap">
                  {turn.text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
                    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
                      <strong key={i} className="font-semibold">
                        {part.slice(2, -2)}
                      </strong>
                    ) : (
                      <span key={i}>{part}</span>
                    )
                  )}
                </p>
              </div>

              {turn.actions && turn.actions.length > 0 && (
                <div className="mt-2 w-full max-w-[92%] space-y-2 rounded-2xl border border-[#DFD6C5] bg-[#F8F3E9] p-3 text-[12px]">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8F7038]">
                    {lang === 'fr'
                      ? `Modifications proposées (${turn.actions.length})`
                      : `Proposed updates (${turn.actions.length})`}
                  </p>
                  <ul className="space-y-1.5 text-[#143B2B]">
                    {turn.actions.map((act, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B39258]" />
                        <span>{act.summary}</span>
                      </li>
                    ))}
                  </ul>

                  {turn.status === 'pending' && (
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => dismissActions(turn.id)}
                        className="rounded-xl border border-[#ECE7DE] bg-white px-3 py-1.5 text-[11.5px] font-light text-[#5F7067]"
                      >
                        {lang === 'fr' ? 'Ignorer' : 'Dismiss'}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyActions(turn.id, turn.actions!)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#143B2B] px-3.5 py-1.5 text-[11.5px] font-medium text-[#FAF8F4]"
                      >
                        <Check className="h-3.5 w-3.5 stroke-[2]" />
                        <span>
                          {lang === 'fr' ? 'Appliquer' : 'Apply'}
                        </span>
                      </button>
                    </div>
                  )}

                  {turn.status === 'applied' && (
                    <p className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#143B2B]">
                      <Check className="h-3.5 w-3.5 stroke-[2] text-[#2F6B4F]" />
                      <span>
                        {lang === 'fr' ? 'Appliqué au voyage' : 'Applied to trip'}
                      </span>
                    </p>
                  )}

                  {turn.status === 'dismissed' && (
                    <p className="text-[11px] font-light text-[#5F7067]">
                      {lang === 'fr' ? 'Ignoré' : 'Dismissed'}
                    </p>
                  )}
                </div>
              )}
            </div>
          ))}

          {busy && (
            <div className="flex items-center gap-2 text-[12px] font-light text-[#5F7067]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B39258]" />
              <span>{lang === 'fr' ? 'Gemini analyse...' : 'Gemini is analyzing...'}</span>
            </div>
          )}
        </div>

        {/* Pinned Input Bar */}
        <div className="shrink-0 border-t border-[#E7E2D8] bg-white px-4 pt-2.5 pb-[max(0.85rem,env(safe-area-inset-bottom))]">
          {attachError && (
            <p className="mb-2 rounded-xl bg-[#FDF3F4] px-3 py-1.5 text-[11.5px] text-[#7C2D36]">
              {attachError}
            </p>
          )}

          {pendingAttachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {pendingAttachments.map((att) => (
                <div
                  key={att.id}
                  className="relative flex items-center gap-1.5 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] py-1 pr-2 pl-1.5 text-[11.5px] text-[#143B2B]"
                >
                  {att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      className="h-7 w-7 rounded-lg object-cover"
                    />
                  ) : (
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F8F3E9] text-[#B39258]">
                      <FileText className="h-4 w-4 stroke-[1.6]" />
                    </span>
                  )}
                  <span className="max-w-[120px] truncate font-normal">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => removePendingAttachment(att.id)}
                    aria-label="Remove attachment"
                    className="ml-0.5 rounded-full p-0.5 text-[#5F7067] hover:bg-white hover:text-[#7C2D36]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              multiple
              onChange={(e) => void handleFilesSelected(e)}
              className="hidden"
            />

            <button
              type="button"
              id="ai-assistant-attach-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy || pendingAttachments.length >= MAX_ATTACHMENTS}
              title={
                lang === 'fr'
                  ? 'Joindre une image ou un PDF de réservation'
                  : 'Attach booking image or PDF'
              }
              aria-label={
                lang === 'fr'
                  ? 'Joindre une image ou un PDF'
                  : 'Attach image or PDF'
              }
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#ECE7DE] bg-[#FAF8F4] text-[#143B2B] transition hover:border-[#B39258] disabled:opacity-40"
            >
              <Paperclip className="h-4 w-4 stroke-[1.7]" />
            </button>

            <textarea
              ref={textareaRef}
              id="ai-assistant-input"
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void sendMessage(input);
                }
              }}
              placeholder={
                lang === 'fr'
                  ? 'Message ou réservation (image / PDF)...'
                  : 'Message or booking (image / PDF)...'
              }
              className="max-h-[132px] min-h-[40px] min-w-0 flex-1 resize-none overflow-y-auto rounded-2xl border border-[#ECE7DE] bg-[#FAF8F4] px-3.5 py-2.5 text-[13px] leading-snug text-[#143B2B] placeholder:text-[#5F7067]/70 focus:border-[#143B2B] focus:outline-none"
            />

            {speechSupported && (
              <button
                type="button"
                onClick={toggleVoice}
                aria-label={lang === 'fr' ? 'Dictée vocale' : 'Voice input'}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border transition ${
                  listening
                    ? 'border-[#7C2D36] bg-[#FDF3F4] text-[#7C2D36]'
                    : 'border-[#ECE7DE] bg-[#FAF8F4] text-[#143B2B]'
                }`}
              >
                {listening ? (
                  <MicOff className="h-4 w-4 stroke-[1.7]" />
                ) : (
                  <Mic className="h-4 w-4 stroke-[1.7]" />
                )}
              </button>
            )}

            <button
              id="ai-assistant-send-btn"
              type="submit"
              disabled={busy || (!input.trim() && pendingAttachments.length === 0)}
              aria-label={lang === 'fr' ? 'Envoyer' : 'Send'}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#143B2B] text-[#FAF8F4] transition hover:bg-[#1E543E] disabled:opacity-40"
            >
              <Send className="h-4 w-4 stroke-[1.7]" />
            </button>
          </form>
        </div>
      </div>
    </div>,
    document.body
  );
}

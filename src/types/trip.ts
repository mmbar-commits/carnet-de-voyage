export type TabId = 'planning' | 'carnet' | 'activites' | 'budget' | 'infos';

export type Language = 'fr' | 'en';

export type LanguagePreference = 'auto' | Language;

export type BookingStatus =
  | 'a_reserver'
  | 'reserve'
  | 'sur_place'
  | 'entree_libre';

export type ExpenseCategory =
  | 'logement'
  | 'activites'
  | 'repas'
  | 'courses'
  | 'transports'
  | 'shopping'
  | 'cadeaux'
  | 'extras';

export type ActivityTag = 'gratuit' | 'resident_th' | 'interieur' | 'top_4_ans';

export type KidCompatibility = 'Top' | 'Adapté' | 'Calme';

export interface CriticalBanner {
  title: string;
  message: string;
}

export interface TripDay {
  id: string;
  dayNumber: number;
  weekdayShort: string;
  weekdayFull: string;
  dateShort: string;
  dateLong: string;
  title: string;
  neighborhood: string;
  isCritical?: boolean;
  criticalBanner?: CriticalBanner;
}

export type StepKind = 'activite' | 'repas' | 'transport';

export type TransportMode =
  | 'avion'
  | 'train'
  | 'metro'
  | 'voiture'
  | 'taxi'
  | 'bus'
  | 'ferry'
  | 'marche'
  | 'autre';

export interface StepExpenseItem {
  id: string;
  label: string;
  amount: number;
  category?: ExpenseCategory;
  paymentMethod?: string;
  paid?: boolean;
  note?: string;
  people?: string[];
  forAll?: boolean;
}

export interface TripStep {
  id: string;
  dayId: string;
  order: number;
  kind?: StepKind;
  transportMode?: TransportMode;
  timeStart: string;
  timeEnd?: string;
  title: string;
  location: string;
  transport?: string;
  description: string;
  ayaRating: KidCompatibility;
  ayaNote: string;
  adamRating: KidCompatibility;
  adamNote: string;
  minAge?: number;
  travelerRatings?: Record<string, KidCompatibility>;
  travelerNotes?: Record<string, string>;
  bookingStatus: BookingStatus;
  done: boolean;
  costGbp?: number;
  costNote?: string;
  expenses?: StepExpenseItem[];
  isTowerHamletsBenefit?: boolean;
  fullPriceGbp?: number;
  tags?: ActivityTag[];
  bonusActivityId?: string;
  participants?: string[];
}

export interface DayRouteTrack {
  id: string;
  label: string;
  shortLabel: string;
  color: string;
}

export interface DayRouteStop {
  label: string;
  query: string;
  lat: number;
  lng: number;
  participants?: string[];
  trackId?: string;
  trackColor?: string;
  pinLabel?: string;
}

export interface DayRoute {
  mode: 'w' | 'r';
  stops: DayRouteStop[];
  tracks?: DayRouteTrack[];
}

export interface JournalDayContent {
  dayId: string;
  subtitle: string;
  morning: string;
  lunchTitle: string;
  lunch: string;
  afternoon: string;
  logisticsNote: string;
  marginQuote: string;
  route: DayRoute;
}

export interface AiJournalEntry {
  dayId: string;
  dayTitle?: string;
  subtitle: string;
  marginQuote: string;
  morning: string;
  lunchTitle: string;
  lunch: string;
  afternoon: string;
  logisticsNote: string;
  generatedAt: string;
  language: Language;
}

export interface JournalMemory {
  dayId: string;
  note: string;
  updatedAt?: string;
}

export interface BonusActivity {
  id: string;
  title: string;
  neighborhood: string;
  transport: string;
  duration: string;
  suggestedTime: string;
  description: string;
  ayaRating: KidCompatibility;
  ayaNote: string;
  adamRating: KidCompatibility;
  adamNote: string;
  costGbp: number;
  costLabel: string;
  bookingStatus: BookingStatus;
  tags: ActivityTag[];
}

export type CurrencyCode =
  | 'GBP'
  | 'MAD'
  | 'EUR'
  | 'USD'
  | 'CHF'
  | 'CAD'
  | 'JPY'
  | 'AED'
  | 'TRY'
  | 'THB'
  | 'AUD'
  | 'DKK'
  | 'SEK'
  | 'NOK';

export interface TripCurrencies {
  tripCurrency: CurrencyCode;
  homeCurrency: CurrencyCode;
}

export type DisplayCurrency = 'trip' | 'home';

export interface Expense {
  id: string;
  dayId: string; // TripDay.id or 'global'
  title: string;
  category: ExpenseCategory;
  amountGbp: number;
  paid: boolean;
  paymentMethod?: string;
  person?: string;
  people?: string[];
  forAll?: boolean;
  note?: string;
  linkedStepId?: string;
  linkedStepExpenseId?: string;
  isTowerHamletsBenefit?: boolean;
  savedGbp?: number;
}

export interface ChecklistItem {
  id: string;
  label: string;
  category: 'papiers' | 'reservations' | 'bagages' | 'enfants';
  checked: boolean;
}

export interface ExchangeRates {
  madPerGbp: number;
  eurPerGbp: number;
}

export interface SyncStatus {
  mode: 'local' | 'supabase_ready' | 'syncing' | 'synced' | 'error';
  familyCode: string;
  lastSyncedAt?: string;
  errorMessage?: string;
}

export type MemberRole = 'admin' | 'editor' | 'viewer';

export type TripAccessRole = MemberRole | 'unclaimed' | 'none';

export interface AuthUser {
  id: string;
  email: string;
}

export interface TripMember {
  id: string;
  familyCode: string;
  email: string;
  userId?: string | null;
  role: MemberRole;
  createdAt?: string;
}

export interface TripMeta {
  title: string;
  subtitle: string;
  destination: string;
  monogramTop: string;
  monogramBottom: string;
  startDate: string;
  endDate: string;
  lat: number;
  lng: number;
  timezone: string;
  isLondonDefault?: boolean;
}

export interface PracticalNote {
  id: string;
  title: string;
  content: string;
  mapsQuery?: string;
}

export type FlightDirection = 'outbound' | 'inbound' | 'other';

export interface TripFlight {
  id: string;
  direction: FlightDirection;
  flightNumber: string;
  airline?: string;
  date: string;
  from: string;
  to: string;
  departure: string;
  arrival: string;
  fromTerminal?: string;
  toTerminal?: string;
  gateNote?: string;
  baggageNote?: string;
  statusUrl?: string;
}

export type TripTodoKind = 'activite' | 'repas' | 'amis' | 'autre';
export type TripTodoStatus = 'todo' | 'done' | 'next_trip';

export interface TripTodoItem {
  id: string;
  kind: TripTodoKind;
  status?: TripTodoStatus;
  title: string;
  location?: string;
  note?: string;
  estimatedCost?: number;
  plannedStepId?: string;
  plannedDayId?: string;
  bonusActivityId?: string;
  createdAt: string;
}

export interface TripSummary {
  id: string;
  title: string;
  subtitle: string;
  destination: string;
  monogramTop: string;
  monogramBottom: string;
  startDate: string;
  endDate: string;
  role?: MemberRole;
  archived?: boolean;
}

export interface TripRecapEntry {
  headline: string;
  summary: string;
  highlights: string[];
  closingQuote: string;
  generatedAt: string;
  language: Language;
}

export type GroceryCategory =
  | 'petit_dej'
  | 'repas'
  | 'gouter'
  | 'boissons'
  | 'maison';

export interface GroceryItem {
  id: string;
  label: string;
  category: GroceryCategory;
  checked: boolean;
}

export interface TripState {
  version: number;
  updatedAt: string;
  meta: TripMeta;
  days: TripDay[];
  steps: TripStep[];
  memories: Record<string, JournalMemory>;
  aiJournals?: Record<string, AiJournalEntry>;
  tripRecap?: TripRecapEntry;
  expenses: Expense[];
  checklist: ChecklistItem[];
  groceries?: GroceryItem[];
  rates: ExchangeRates;
  currencies: TripCurrencies;
  budgetGoalGbp?: number;
  people: string[];
  externalPeople?: string[];
  travelerAges?: Record<string, number>;
  paymentMethods: string[];
  paymentMethodOwners?: Record<string, string>;
  practicalNotes: PracticalNote[];
  flights?: TripFlight[];
  todos?: TripTodoItem[];
  hideBudgetForViewers?: boolean;
  hiddenBudgetEmails?: string[];
  archived?: boolean;
}

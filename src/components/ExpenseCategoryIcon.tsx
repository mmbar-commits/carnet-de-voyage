import {
  BedDouble,
  Gift,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Ticket,
  TrainFront,
  UtensilsCrossed,
} from 'lucide-react';
import type { ExpenseCategory } from '../types/trip';

export function ExpenseCategoryIcon({
  category,
  dimmed = false,
  sizeClass = 'h-3.5 w-3.5',
}: {
  category: ExpenseCategory;
  dimmed?: boolean;
  sizeClass?: string;
}) {
  const dimClass = dimmed ? 'opacity-50' : '';
  const base = `${sizeClass} stroke-[1.6] ${dimClass}`;
  switch (category) {
    case 'logement':
      return <BedDouble className={`${base} text-[#143B2B]`} />;
    case 'activites':
      return <Ticket className={`${base} text-[#143B2B]`} />;
    case 'repas':
      return <UtensilsCrossed className={`${base} text-[#B39258]`} />;
    case 'courses':
      return <ShoppingCart className={`${base} text-[#3D594B]`} />;
    case 'transports':
      return <TrainFront className={`${base} text-[#3D594B]`} />;
    case 'shopping':
      return <ShoppingBag className={`${base} text-[#83662F]`} />;
    case 'cadeaux':
      return <Gift className={`${base} text-[#7C2D36]`} />;
    case 'extras':
    default:
      return <Sparkles className={`${base} text-[#5F7067]`} />;
  }
}

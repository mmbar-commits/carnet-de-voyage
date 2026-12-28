import { Plus } from 'lucide-react';

interface AddExpenseButtonProps {
  id?: string;
  label: string;
  onClick: () => void;
  className?: string;
}

export function AddExpenseButton({
  id,
  label,
  onClick,
  className = '',
}: AddExpenseButtonProps) {
  return (
    <button
      type="button"
      id={id}
      onClick={onClick}
      className={`flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#6D907E] bg-[#E8F1EC] py-2.5 text-[12.5px] font-medium text-[#143B2B] transition hover:border-[#143B2B] hover:bg-[#DCE9E1] active:scale-[0.99] ${className}`}
    >
      <Plus className="h-3.5 w-3.5 stroke-[2] text-[#143B2B]" />
      <span>{label}</span>
    </button>
  );
}

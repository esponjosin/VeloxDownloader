import { Check } from 'lucide-react'

interface CheckboxOptionProps {
  label: string
  checked: boolean
  onChange: (value: boolean) => void
  tone?: 'primary' | 'destructive'
}

export function CheckboxOption({
  label,
  checked,
  onChange,
  tone = 'primary',
}: CheckboxOptionProps) {
  const checkedRow =
    tone === 'destructive'
      ? 'border-destructive/35 bg-destructive/[0.06]'
      : 'border-primary/30 bg-primary/[0.05]'
  const idleRow =
    tone === 'destructive'
      ? 'border-white/[0.06] bg-card/70 hover:border-destructive/30 hover:bg-destructive/[0.04]'
      : 'border-white/[0.06] bg-card/70 hover:border-primary/25 hover:bg-white/[0.03]'

  return (
    <label
      className={`group flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-all duration-200 focus-within:ring-2 focus-within:ring-primary/50 focus-within:ring-offset-2 focus-within:ring-offset-background ${
        checked ? checkedRow : idleRow
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border transition-all duration-150 ${
          checked
            ? 'border-primary bg-primary text-primary-foreground'
            : 'border-white/20 bg-background/60 text-transparent group-hover:border-primary/50'
        }`}
      >
        <Check className="h-3 w-3" strokeWidth={3} />
      </span>
      <span className="text-xs font-medium leading-snug text-white/90 transition-colors group-hover:text-white">
        {label}
      </span>
    </label>
  )
}

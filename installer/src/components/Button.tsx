import type { ButtonHTMLAttributes } from 'react'

type Variant = 'primary' | 'secondary' | 'destructive' | 'danger-outline' | 'ghost'
type Size = 'sm' | 'md' | 'lg' | 'icon'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
}

const base =
  'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-all duration-200 ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ' +
  'focus-visible:ring-offset-background active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50'

const variants: Record<Variant, string> = {
  primary:
    'bg-primary text-primary-foreground shadow-[0_0_18px_rgba(0,229,255,0.18)] hover:bg-primary-light hover:shadow-glow-cyan',
  secondary:
    'border border-white/[0.08] bg-white/[0.02] text-white/85 hover:border-white/[0.14] hover:bg-white/[0.06] hover:text-white',
  destructive:
    'bg-destructive text-destructive-foreground hover:bg-destructive/90 hover:shadow-[0_0_20px_rgba(255,51,75,0.25)]',
  'danger-outline':
    'border border-white/[0.08] bg-white/[0.02] text-white/85 hover:border-destructive/40 hover:bg-destructive/10 hover:text-white',
  ghost: 'text-muted-foreground hover:bg-white/[0.06] hover:text-white',
}

const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs',
  md: 'h-9 px-4 text-xs',
  lg: 'h-10 px-4 text-sm',
  icon: 'h-8 w-8',
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={[base, variants[variant], sizes[size], className].filter(Boolean).join(' ')}
      {...props}
    />
  )
}

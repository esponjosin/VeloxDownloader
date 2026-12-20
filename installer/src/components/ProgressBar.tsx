interface ProgressBarProps {
  percent: number
}

export function ProgressBar({ percent }: ProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, percent))
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className="relative h-2 w-full overflow-hidden rounded-full bg-white/[0.06]"
    >
      <div
        className="progress-fill h-full rounded-full"
        style={{ width: `${clamped}%` }}
      />
    </div>
  )
}

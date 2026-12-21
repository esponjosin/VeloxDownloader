import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, motionValue, useAnimationFrame, useMotionValue, useReducedMotion, useTransform, type MotionValue } from 'motion/react';
import { copy, type Lang } from '../i18n';

type Tone = 'muted' | 'cyan' | 'accent' | 'danger';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
/* Smooth deterministic jitter in [-1, 1] so simulations look alive but render identically on replay. */
const noise = (seed: number, t: number) =>
  Math.sin(t * 1.37 + seed * 5.31) * 0.55 + Math.sin(t * 2.13 + seed * 2.73) * 0.3 + Math.sin(t * 0.61 + seed * 9.17) * 0.15;
const jitter = (seed: number, t: number, amount = 0.25) => 1 + amount * noise(seed, t);

function useMvArray(n: number, init = 0) {
  return useMemo(() => Array.from({ length: n }, () => motionValue(init)), [n, init]);
}

/* One rAF loop per demo; skipped entirely when the user prefers reduced motion. */
function useRaf(run: (dt: number, t: number) => void) {
  const reduce = useReducedMotion();
  useAnimationFrame((time, delta) => {
    if (reduce) return;
    run(Math.min(delta, 64) / 1000, time / 1000);
  });
  return !!reduce;
}

function Num({ value, suffix = '' }: { value: MotionValue<number>; suffix?: string }) {
  const [text, setText] = useState(() => String(Math.round(value.get())));
  useEffect(() => {
    setText(String(Math.round(value.get())));
    return value.on('change', (v) => setText(String(Math.round(v))));
  }, [value]);
  return (
    <>
      {text}
      {suffix}
    </>
  );
}

const TONE_CLASS: Record<Tone, string> = {
  muted: 'border-line text-muted bg-white/[0.02]',
  cyan: 'border-primary/40 text-primary bg-primary/10',
  accent: 'border-accent/50 text-[#c4b5fd] bg-accent/10',
  danger: 'border-danger/40 text-danger bg-danger/10',
};
const DOT_CLASS: Record<Tone, string> = {
  muted: 'bg-muted',
  cyan: 'bg-primary pulse-dot',
  accent: 'bg-accent',
  danger: 'bg-danger pulse-dot',
};

function StatusChip({ label, tone = 'muted' }: { label: string; tone?: Tone }) {
  return (
    <span className={`inline-flex items-center gap-1.5 mono text-[10px] leading-none px-2.5 py-1.5 rounded-full border whitespace-nowrap ${TONE_CLASS[tone]}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${DOT_CLASS[tone]}`} />
      {label}
    </span>
  );
}

/* ---------- Parallel chunked downloads ---------- */

const CHUNKS = 8;
const CHUNK_IDS = Array.from({ length: CHUNKS }, (_, i) => i);
type RacePhase = 'connecting' | 'downloading' | 'completed';

function Chunk({ fill, index }: { fill: MotionValue<number>; index: number }) {
  return (
    <div>
      <div className="relative h-12 rounded-lg border border-white/[0.06] bg-white/[0.02] chunk-track overflow-hidden">
        <motion.div className="absolute inset-0 origin-bottom bar-shimmer rounded-md shadow-[0_0_14px_rgba(0,229,255,0.35)]" style={{ scaleY: fill }} />
      </div>
      <div className="mt-1.5 text-center mono text-[9px] text-muted">{String(index + 1).padStart(2, '0')}</div>
    </div>
  );
}

export function ChunkRace({ lang }: { lang: Lang }) {
  const t = copy[lang].demos;
  const fills = useMvArray(CHUNKS);
  const progress = useMotionValue(0);
  const pct = useTransform(progress, (v) => v * 100);
  const speed = useMotionValue(0);
  const browser = useMotionValue(0);
  const opacity = useMotionValue(1);
  const [phase, setPhase] = useState<RacePhase>('connecting');
  const sim = useRef({
    phase: 'connecting' as RacePhase | 'reset',
    elapsed: 0,
    chunks: CHUNK_IDS.map((i) => ({ p: 0, start: 0, rate: 1, seed: i * 1.37 + 0.5 })),
  });

  const reduce = useRaf((dt, t) => {
    const s = sim.current;
    s.elapsed += dt;

    if (s.phase === 'connecting') {
      if (s.elapsed > 1.05) {
        s.phase = 'downloading';
        s.elapsed = 0;
        s.chunks.forEach((c, i) => {
          c.p = 0;
          c.start = i === 0 ? 0 : Math.random() * 0.55;
          c.rate = 1 / (5.6 + Math.random() * 1.9);
          c.seed = i * 1.37 + Math.random() * 4;
          fills[i].set(0);
        });
        setPhase('downloading');
      }
      return;
    }

    if (s.phase === 'downloading') {
      let sum = 0;
      let active = 0;
      s.chunks.forEach((c, i) => {
        if (s.elapsed < c.start) return;
        if (c.p < 1) {
          c.p = clamp01(c.p + dt * c.rate * jitter(c.seed, t, 0.32));
          fills[i].set(c.p);
          active++;
        }
        sum += c.p;
      });
      progress.set(sum / CHUNKS);
      browser.set(Math.min(0.17, browser.get() + dt * 0.025));
      speed.set((86 + 9 * noise(4.2, t)) * clamp01(s.elapsed / 0.6));
      if (active === 0) {
        s.phase = 'completed';
        s.elapsed = 0;
        speed.set(0);
        setPhase('completed');
      }
      return;
    }

    if (s.phase === 'completed') {
      if (s.elapsed > 1.6) {
        s.phase = 'reset';
        s.elapsed = 0;
      }
      return;
    }

    opacity.set(1 - clamp01(s.elapsed / 0.4));
    if (s.elapsed >= 0.4) {
      fills.forEach((mv) => mv.set(0));
      progress.set(0);
      browser.set(0);
      speed.set(0);
      opacity.set(1);
      s.phase = 'connecting';
      s.elapsed = 0;
      setPhase('connecting');
    }
  });

  useEffect(() => {
    if (!reduce) return;
    const statics = [0.86, 0.62, 0.94, 0.71, 0.82, 0.9, 0.68, 0.78];
    let sum = 0;
    fills.forEach((mv, i) => {
      mv.set(statics[i]);
      sum += statics[i];
    });
    progress.set(sum / CHUNKS);
    speed.set(92);
    browser.set(0.17);
    opacity.set(1);
    setPhase('downloading');
  }, [reduce, fills, progress, speed, browser, opacity]);

  const tone: Tone = phase === 'connecting' ? 'accent' : 'cyan';

  return (
    <div className="stage">
      <motion.div style={{ opacity }}>
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 shrink-0 rounded-lg border border-white/[0.06] bg-surface-2 grid place-items-center text-primary">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3v11m0 0-4-4m4 4 4-4" />
                <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
              </svg>
            </span>
            <div className="min-w-0">
              <div className="text-sm font-medium truncate">ubuntu-24.04.2-desktop.iso</div>
              <div className="mono text-[10px] text-muted mt-0.5">5.7 GB<span className="hidden sm:inline"> · {t.chunk.range}</span></div>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="mono text-2xl font-semibold leading-none"><Num value={pct} suffix="%" /></div>
            <div className="mt-2 flex justify-end"><StatusChip label={t.status[phase]} tone={tone} /></div>
          </div>
        </div>

        <div className="flex items-center justify-between label mb-2">
          <span>{t.chunk.parallel}</span>
          <span className="mono text-primary normal-case tracking-normal text-[11px]"><Num value={speed} /> MB/s</span>
        </div>
        <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden mb-3">
          <motion.div className="h-full w-full origin-left rounded-full bar-shimmer" style={{ scaleX: progress }} />
        </div>

        <div className="grid grid-cols-8 gap-1.5 mb-4">
          {CHUNK_IDS.map((i) => (
            <Chunk key={i} fill={fills[i]} index={i} />
          ))}
        </div>

        <div className="pt-3 border-t border-line">
          <div className="flex items-center justify-between label mb-2">
            <span>{t.chunk.browser}</span>
            <span className="mono normal-case tracking-normal text-[11px] text-muted">17%<span className="hidden sm:inline"> · {t.chunk.single}</span></span>
          </div>
          <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
            <motion.div className="h-full w-full origin-left rounded-full bg-white/25" style={{ scaleX: browser }} />
          </div>
        </div>
      </motion.div>
    </div>
  );
}

/* ---------- Speed limiting ---------- */

const LIMIT_MIN = 5;
const LIMIT_MAX = 100;

export function SpeedLimitDemo({ lang }: { lang: Lang }) {
  const t = copy[lang].demos;
  const [limit, setLimit] = useState(40);
  const actual = useMotionValue(38.5);
  const live = useTransform(actual, (v) => v / LIMIT_MAX);

  const reduce = useRaf((dt, t) => {
    const target = limit * (0.93 + 0.06 * (0.5 + 0.5 * noise(2.3, t)));
    actual.set(actual.get() + (target - actual.get()) * Math.min(1, dt * 3.2));
  });

  useEffect(() => {
    if (reduce) actual.set(limit * 0.96);
  }, [reduce, limit, actual]);

  const pct = ((limit - LIMIT_MIN) / (LIMIT_MAX - LIMIT_MIN)) * 100;
  const mode = limit <= 20 ? 'gentle' : limit <= 60 ? 'balanced' : 'fullThrottle';

  return (
    <div className="stage">
      <div className="flex items-end justify-between mb-4">
        <div>
          <div className="label mb-1.5">{t.speed.limit}</div>
          <div className="mono text-4xl font-semibold leading-none">
            {limit}<span className="text-sm text-muted ml-1.5">MB/s</span>
          </div>
        </div>
        <span className="mono text-[10px] px-2.5 py-1.5 rounded-full border border-line bg-white/[0.02] text-muted">{t.speed.modes[mode]}</span>
      </div>

      <div className="flex items-center justify-between label mb-2">
        <span>{t.speed.live}</span>
        <span className="mono normal-case tracking-normal text-[11px] text-primary"><Num value={actual} /> MB/s</span>
      </div>
      <div className="relative h-2 rounded-full bg-white/[0.06] overflow-hidden mb-5">
        <motion.div className="h-full w-full origin-left rounded-full bar-shimmer" style={{ scaleX: live }} />
      </div>

      <div className="group relative h-7 flex items-center">
        <span className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-white/[0.07]" />
        <span className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-1.5 rounded-full overflow-hidden">
          <span className="block h-full w-full origin-left rounded-full bg-gradient-to-r from-primary to-[#2962ff]" style={{ transform: `scaleX(${pct / 100})` }} />
        </span>
        <span className="pointer-events-none absolute inset-x-3 top-0 bottom-0">
          <span
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-bg border-2 border-primary shadow-[0_0_16px_rgba(0,229,255,0.45)] grid place-items-center transition-transform duration-200 group-hover:scale-110 group-focus-within:scale-110 group-focus-within:ring-4 group-focus-within:ring-primary/20"
            style={{ left: `${pct}%` }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-primary" />
          </span>
        </span>
        <input
          type="range"
          min={LIMIT_MIN}
          max={LIMIT_MAX}
          step={1}
          value={limit}
          onChange={(e) => setLimit(Number(e.target.value))}
          aria-label={t.speed.ariaRange}
          className="absolute inset-0 w-full h-full opacity-0 cursor-grab active:cursor-grabbing"
        />
      </div>
      <div className="relative h-4 mt-2 mx-3">
        {[5, 25, 50, 75, 100].map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setLimit(v)}
            aria-label={t.speed.ariaSet(v)}
            className={`absolute -translate-x-1/2 mono text-[9px] transition-colors hover:text-primary ${limit === v ? 'text-primary' : 'text-muted'}`}
            style={{ left: `${((v - LIMIT_MIN) / (LIMIT_MAX - LIMIT_MIN)) * 100}%` }}
          >
            {v}
          </button>
        ))}
      </div>
      <div className="mt-4 pt-3 border-t border-line flex items-center justify-between gap-3">
        <span className="mono text-[10px] text-muted">{t.speed.token}</span>
        <span className="mono text-[10px] text-muted">{t.speed.applies}</span>
      </div>
    </div>
  );
}

/* ---------- Checkpoint resume ---------- */

type ResumePhase = 'downloading' | 'checkpoint' | 'restarted' | 'resuming' | 'completed';
type ResumeState = 'downloading' | 'checkpoint' | 'restarted' | 'resuming' | 'completed' | 'reset' | 'fadein';

export function ResumeDemo({ lang }: { lang: Lang }) {
  const t = copy[lang].demos;
  const progress = useMotionValue(0);
  const pct = useTransform(progress, (v) => v * 100);
  const fillDim = useMotionValue(1);
  const inner = useMotionValue(1);
  const marker = useMotionValue(1);
  const markerOpacity = useMotionValue(0);
  const ring = useMotionValue(1);
  const ringOpacity = useMotionValue(0);
  const [phase, setPhase] = useState<ResumePhase>('downloading');
  const sim = useRef({ state: 'downloading' as ResumeState, elapsed: 0, p: 0 });

  const reduce = useRaf((dt) => {
    const s = sim.current;
    s.elapsed += dt;

    switch (s.state) {
      case 'downloading': {
        s.p = clamp01(s.p + dt * 0.165);
        progress.set(s.p);
        markerOpacity.set(clamp01((s.p - 0.55) / 0.07));
        if (s.p >= 0.62) {
          s.state = 'checkpoint';
          s.elapsed = 0;
          setPhase('checkpoint');
        }
        break;
      }
      case 'checkpoint': {
        const e = s.elapsed;
        const pulse = Math.sin(Math.PI * clamp01(e / 0.85));
        ring.set(1 + 1.6 * easeOut(clamp01(e / 0.85)));
        ringOpacity.set(e < 0.85 ? pulse : 0);
        marker.set(1 + 0.45 * Math.sin(Math.PI * clamp01(e / 0.3)));
        if (e > 1.05) {
          s.state = 'restarted';
          s.elapsed = 0;
          setPhase('restarted');
          ringOpacity.set(0);
          marker.set(1);
        }
        break;
      }
      case 'restarted': {
        fillDim.set(1 - 0.62 * easeOut(clamp01(s.elapsed / 0.32)));
        if (s.elapsed > 1.05) {
          s.state = 'resuming';
          s.elapsed = 0;
          setPhase('resuming');
        }
        break;
      }
      case 'resuming': {
        const e = s.elapsed;
        fillDim.set(0.38 + 0.62 * easeOut(clamp01(e / 0.35)));
        marker.set(1 + 0.7 * Math.sin(Math.PI * clamp01(e / 0.45)));
        ring.set(1 + 1.4 * easeOut(clamp01((e - 0.05) / 0.5)));
        ringOpacity.set(e < 0.55 ? Math.sin(Math.PI * clamp01(e / 0.55)) : 0);
        if (e > 0.6) {
          s.p = clamp01(s.p + dt * 0.19);
          progress.set(s.p);
          if (s.p >= 1) {
            s.state = 'completed';
            s.elapsed = 0;
            marker.set(1);
            setPhase('completed');
          }
        }
        break;
      }
      case 'completed': {
        if (s.elapsed > 1.6) {
          s.state = 'reset';
          s.elapsed = 0;
        }
        break;
      }
      case 'reset': {
        inner.set(1 - clamp01(s.elapsed / 0.4));
        if (s.elapsed >= 0.4) {
          s.p = 0;
          progress.set(0);
          markerOpacity.set(0);
          inner.set(0);
          s.state = 'fadein';
          s.elapsed = 0;
        }
        break;
      }
      case 'fadein': {
        inner.set(clamp01(s.elapsed / 0.35));
        if (s.elapsed >= 0.35) {
          inner.set(1);
          s.state = 'downloading';
          s.elapsed = 0;
          setPhase('downloading');
        }
        break;
      }
    }
  });

  useEffect(() => {
    if (!reduce) return;
    progress.set(0.62);
    fillDim.set(1);
    marker.set(1);
    markerOpacity.set(1);
    ringOpacity.set(0);
    inner.set(1);
    setPhase('checkpoint');
  }, [reduce, progress, fillDim, marker, markerOpacity, ringOpacity, inner]);

  const tone: Tone = phase === 'restarted' ? 'accent' : phase === 'checkpoint' || phase === 'completed' ? 'cyan' : 'muted';

  return (
    <div className="stage">
      <motion.div style={{ opacity: inner }}>
        <div className="flex items-center justify-between mb-4">
          <span className="label">{t.resume.progress}</span>
          <span className="mono text-sm text-primary"><Num value={pct} suffix="%" /></span>
        </div>

        <div className="relative py-1">
          <div className="relative h-2.5 rounded-full bg-white/[0.06]">
            <motion.div className="absolute inset-0 origin-left rounded-full bar-shimmer" style={{ scaleX: progress, opacity: fillDim }} />
            <motion.div style={{ opacity: markerOpacity, left: '62%' }} className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3" aria-hidden="true">
              <span className="absolute inset-0" style={{ left: '0', top: '0' }}>
                <motion.span className="absolute -inset-0.5 rounded-full border border-primary/60" style={{ scale: ring, opacity: ringOpacity }} />
              </span>
              <motion.span className="absolute inset-0 rotate-45 rounded-[2px] bg-bg border-2 border-primary" style={{ scale: marker }} />
            </motion.div>
          </div>
        </div>
      </motion.div>

      <div className="mt-7 flex items-center justify-between gap-2">
        <StatusChip label={t.status[phase]} tone={tone} />
        <span className="mono text-[10px] text-muted">{t.resume.resumesAt}</span>
      </div>

      <div className="mt-4 pt-3 border-t border-line flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 shrink-0 rounded-lg border border-white/[0.06] bg-surface-2 grid place-items-center text-primary">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 4h11l3 3v13H5V4Z" />
              <path d="M9 4v5h6V4M8 20v-6h8v6" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="mono text-[10px] text-ink/85 truncate">checkpoint.velox</div>
            <div className="mono text-[9px] text-muted">{t.resume.savedAt}</div>
          </div>
        </div>
        <span className="mono text-[10px] text-muted shrink-0">{t.resume.left}</span>
      </div>
    </div>
  );
}

/* ---------- CDN link recovery ---------- */

type RecoveryPhase = 'expired' | 'resolving' | 'resolved' | 'retrying';
type RecoveryState = 'expired' | 'resolving' | 'resolved' | 'retrying' | 'reset' | 'fadein';

export function RecoveryDemo({ lang }: { lang: Lang }) {
  const t = copy[lang].demos;
  const inner = useMotionValue(1);
  const expiredOp = useMotionValue(1);
  const scan = useMotionValue(0);
  const dot = useMotionValue(0);
  const dotOp = useMotionValue(0);
  const resolvedReveal = useMotionValue(0);
  const resolvedY = useTransform(resolvedReveal, [0, 1], [8, 0]);
  const retry = useMotionValue(0);
  const dotY = useTransform(dot, [0, 1], [0, 28]);
  const [phase, setPhase] = useState<RecoveryPhase>('expired');
  const sim = useRef({ state: 'expired' as RecoveryState, elapsed: 0 });

  const reduce = useRaf((dt) => {
    const s = sim.current;
    s.elapsed += dt;

    switch (s.state) {
      case 'expired': {
        if (s.elapsed > 1.5) {
          s.state = 'resolving';
          s.elapsed = 0;
          setPhase('resolving');
        }
        break;
      }
      case 'resolving': {
        const e = s.elapsed;
        expiredOp.set(1 - 0.5 * easeOut(clamp01(e / 0.4)));
        const c = clamp01(e / 2.2);
        scan.set(easeOut(c));
        dot.set(c);
        dotOp.set(Math.sin(Math.PI * c));
        if (e > 1.5) resolvedReveal.set(easeOut(clamp01((e - 1.5) / 0.7)));
        if (e > 2.2) {
          resolvedReveal.set(1);
          dotOp.set(0);
          s.state = 'resolved';
          s.elapsed = 0;
          setPhase('resolved');
        }
        break;
      }
      case 'resolved': {
        if (s.elapsed > 1.2) {
          s.state = 'retrying';
          s.elapsed = 0;
          setPhase('retrying');
        }
        break;
      }
      case 'retrying': {
        retry.set(clamp01(s.elapsed / 2.2));
        if (s.elapsed > 2.6) {
          s.state = 'reset';
          s.elapsed = 0;
        }
        break;
      }
      case 'reset': {
        inner.set(1 - clamp01(s.elapsed / 0.45));
        if (s.elapsed >= 0.45) {
          inner.set(0);
          expiredOp.set(1);
          scan.set(0);
          dot.set(0);
          dotOp.set(0);
          resolvedReveal.set(0);
          retry.set(0);
          s.state = 'fadein';
          s.elapsed = 0;
          setPhase('expired');
        }
        break;
      }
      case 'fadein': {
        inner.set(clamp01(s.elapsed / 0.35));
        if (s.elapsed >= 0.35) {
          inner.set(1);
          s.state = 'expired';
          s.elapsed = 0;
        }
        break;
      }
    }
  });

  useEffect(() => {
    if (!reduce) return;
    inner.set(1);
    expiredOp.set(0.5);
    scan.set(1);
    dotOp.set(0);
    resolvedReveal.set(1);
    retry.set(0);
    setPhase('resolved');
  }, [reduce, inner, expiredOp, scan, dotOp, resolvedReveal, retry]);

  const tone: Tone = phase === 'expired' ? 'danger' : phase === 'resolving' ? 'accent' : 'cyan';

  return (
    <div className="stage">
      <motion.div style={{ opacity: inner }}>
        <div className="flex items-center justify-between mb-4">
          <span className="label">{t.recovery.title}</span>
          <StatusChip label={t.status[phase]} tone={tone} />
        </div>

        <motion.div style={{ opacity: expiredOp }} className="rounded-xl border border-danger/25 bg-danger/[0.05] p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="mono text-[11px] text-ink/85 truncate">cdn.filehost.io/9f2a…/release.zip</div>
              <div className="mono text-[10px] text-danger/85 mt-1">{t.recovery.expired}</div>
            </div>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ff334b" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
              <path d="M12 8v5m0 3.5v.01" />
              <path d="M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            </svg>
          </div>
          <div className="mt-3 h-0.5 rounded-full bg-white/[0.06] overflow-hidden">
            <motion.div className="h-full w-full origin-left rounded-full bg-danger/80" style={{ scaleX: scan }} />
          </div>
        </motion.div>

        <div className="relative h-7 flex justify-center">
          <span className="w-px h-full bg-gradient-to-b from-white/20 to-white/5" />
          <motion.span
            className="absolute top-0 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-primary shadow-[0_0_10px_rgba(0,229,255,0.8)]"
            style={{ y: dotY, opacity: dotOp }}
          />
        </div>

        <motion.div style={{ opacity: resolvedReveal, y: resolvedY }} className="rounded-xl border border-primary/30 bg-primary/[0.06] p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="mono text-[11px] text-ink truncate">direct.filehost.io/release.zip</div>
              <div className="mono text-[10px] text-primary/90 mt-1">{t.recovery.resolved}</div>
            </div>
            <span className="w-6 h-6 shrink-0 rounded-full border border-primary/40 bg-primary/10 grid place-items-center text-primary">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12.5 9.5 17 19 7.5" />
              </svg>
            </span>
          </div>
          <div className="mt-3 h-0.5 rounded-full bg-white/[0.06] overflow-hidden">
            <motion.div className="h-full w-full origin-left rounded-full bg-gradient-to-r from-primary to-[#2962ff]" style={{ scaleX: retry }} />
          </div>
        </motion.div>
      </motion.div>
    </div>
  );
}

/* ---------- Smart queues ---------- */

/* Active counts sum to BUSY_WORKERS so the header and rows can never disagree. */
const QUEUE_ROWS = [
  { name: 0, files: 3, active: 2 },
  { name: 1, files: 2, active: 0 },
  { name: 2, files: 1, active: 0 },
];
const TOTAL_WORKERS = QUEUE_ROWS.reduce((n, r) => n + r.active, 0);
const BUSY_WORKERS = QUEUE_ROWS.reduce((n, r) => n + r.active, 0);
const QUEUE_BARS = QUEUE_ROWS.flatMap((row, rowIndex) =>
  Array.from({ length: row.active }, (_, i) => ({
    rowIndex,
    seed: rowIndex * 2.3 + i * 1.7 + 0.4,
    rate: 0.105 + ((rowIndex + i) % 3) * 0.022,
  })),
);

export function QueuesDemo({ lang }: { lang: Lang }) {
  const t = copy[lang].demos;
  const fills = useMvArray(QUEUE_BARS.length);
  const ops = useMvArray(QUEUE_BARS.length);

  const reduce = useRaf((dt, t) => {
    QUEUE_BARS.forEach((b, i) => {
      let p = fills[i].get() + dt * b.rate * jitter(b.seed, t, 0.45);
      if (p >= 1) p = 0;
      fills[i].set(p);
      ops[i].set(p < 0.06 ? p / 0.06 : p > 0.92 ? (1 - p) / 0.08 : 1);
    });
  });

  useEffect(() => {
    if (!reduce) return;
    const statics = [0.68, 0.34];
    fills.forEach((mv, i) => mv.set(statics[i] ?? 0.5));
    ops.forEach((mv) => mv.set(1));
  }, [reduce, fills, ops]);

  return (
    <div className="stage">
      <div className="flex items-center justify-between mb-4">
        <span className="label">{t.queues.workers}</span>
        <div className="flex items-center gap-1.5">
          {Array.from({ length: TOTAL_WORKERS }, (_, i) => (
            <span key={i} className={`w-5 h-1.5 rounded-full ${i < BUSY_WORKERS ? 'bg-primary' : 'bg-white/10'}`} />
          ))}
          <span className="mono text-[10px] text-muted ml-1.5">{t.queues.busy(BUSY_WORKERS, TOTAL_WORKERS)}</span>
        </div>
      </div>
      <div className="space-y-2">
        {QUEUE_ROWS.map((row, ri) => {
          const on = row.active > 0;
          const name = t.queues.names[row.name];
          const rowBars = QUEUE_BARS.map((b, bi) => ({ ...b, bi })).filter((b) => b.rowIndex === ri);
          return (
            <div key={row.name} className="rounded-xl border border-line bg-white/[0.02] px-3 py-2.5 transition-colors hover:border-white/15">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className={`w-1.5 h-1.5 rounded-full ${on ? 'bg-primary pulse-dot' : 'bg-white/20'}`} />
                  <span className="text-sm font-medium">{name}</span>
                  <span className="mono text-[10px] text-muted">{t.queues.files(row.files)}</span>
                </div>
                <span className={`mono text-[10px] ${on ? 'text-primary' : 'text-muted'}`}>{on ? t.queues.active(row.active) : t.queues.queued}</span>
              </div>
              {on ? (
                <div className="flex gap-1.5">
                  {rowBars.map((b) => (
                    <div key={b.bi} className="h-1.5 flex-1 rounded-full bg-white/[0.06] overflow-hidden">
                      <motion.div className="h-full w-full origin-left rounded-full bar-shimmer" style={{ scaleX: fills[b.bi], opacity: ops[b.bi] }} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="h-1.5 rounded-full border border-dashed border-white/10" aria-hidden="true" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Path variables ---------- */

const PATH_CHIPS = ['%date%', '%year%', '%month%', '%day%', '%domain%', '%content_type%'];
const PATH_TOKENS = [
  { label: '2026', vars: [0, 1] },
  { label: '12', vars: [0, 2] },
  { label: '21', vars: [0, 3] },
  { label: 'files.example', vars: [4] },
  { label: 'apps', vars: [5] },
];
const ROUTED_FILES = [
  { name: 'release-notes.pdf', folder: '/2026/12/21/files.example/docs' },
  { name: 'ubuntu-24.04.iso', folder: '/2026/12/21/downloads.example/apps' },
];

export function PathVarsDemo({ lang }: { lang: Lang }) {
  const t = copy[lang].demos;
  const reduce = useReducedMotion();
  const [active, setActive] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    if (reduce || hover !== null) return;
    const id = window.setInterval(() => setActive((a) => (a + 1) % PATH_CHIPS.length), 1500);
    return () => window.clearInterval(id);
  }, [reduce, hover]);
  const current = hover ?? active;
  return (
    <div className="stage">
      <div className="flex items-center justify-between mb-3">
        <span className="label">{t.paths.savePath}</span>
        <span className="mono text-[10px] text-muted">{t.paths.template}</span>
      </div>
      <div className="mono text-[11px] text-muted/80 truncate mb-2.5">
        ~/Downloads/<span className="text-ink/60">%year%/%month%/%day%/%domain%/%content_type%</span>/
      </div>
      <div className="mono text-sm leading-relaxed flex flex-wrap items-center gap-y-2">
        <span className="text-muted">~/Downloads/</span>
        {PATH_TOKENS.map((tk) => (
          <span key={tk.label} className="flex items-center">
            <span
              className={`px-2 py-0.5 rounded-md border transition-all duration-300 ${
                tk.vars.includes(current)
                  ? 'border-primary/40 bg-primary/10 text-ink shadow-[0_0_18px_rgba(0,229,255,0.15)]'
                  : 'border-white/[0.06] bg-white/[0.02] text-muted'
              }`}
            >
              {tk.label}
            </span>
            <span className="text-muted/50 mx-1">/</span>
          </span>
        ))}
        <span className="text-muted">file.zip</span>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {PATH_CHIPS.map((c, i) => (
          <button
            key={c}
            type="button"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            onClick={() => setActive(i)}
            className={`mono text-[11px] px-2.5 py-1.5 rounded-lg border transition-all duration-200 ${
              i === current
                ? 'border-primary/50 bg-primary/10 text-primary shadow-[0_0_18px_rgba(0,229,255,0.12)]'
                : 'border-line bg-white/[0.02] text-muted hover:text-ink hover:border-white/15'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="mt-4 pt-3 border-t border-line">
        <div className="flex items-center justify-between label mb-2">
          <span>{t.paths.recentlyRouted}</span>
          <span className="mono normal-case tracking-normal text-[10px]">{t.paths.auto}</span>
        </div>
        <div className="space-y-1.5">
          {ROUTED_FILES.map((f) => (
            <div key={f.name} className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.05] bg-white/[0.015] px-2.5 py-1.5">
              <span className="mono text-[10px] text-ink/80 truncate">{f.name}</span>
              <span className="mono text-[10px] text-muted shrink-0">{f.folder}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- Per-host strategies ---------- */

const HOSTS = [
  { name: 'cdn.example', tag: 'CDN', chunks: 8, chips: 'cdn' as const },
  { name: 'slow.host', tag: 'SLW', chunks: 2, chips: 'slow' as const },
];

export function HostsDemo({ lang }: { lang: Lang }) {
  const t = copy[lang].demos;
  return (
    <div className="stage">
      <div className="flex items-center justify-between mb-4">
        <span className="label">{t.hosts.perHost}</span>
        <span className="mono text-[10px] text-muted">{t.hosts.autoTuned}</span>
      </div>
      <div className="space-y-2">
        {HOSTS.map((h) => (
          <div key={h.name} className="rounded-xl border border-line bg-white/[0.02] px-3 py-2.5 transition-colors hover:border-white/15">
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-surface-2 border border-white/[0.06] grid place-items-center mono text-[9px] text-primary">{h.tag}</span>
                <span className="mono text-xs">{h.name}</span>
              </div>
              <span className="mono text-[10px] text-muted">{t.hosts.chunks(h.chunks)}</span>
            </div>
            <div className="flex items-center gap-1">
              {Array.from({ length: 8 }, (_, i) => (
                <span
                  key={i}
                  className={`h-1.5 flex-1 rounded-full ${i < h.chunks ? 'bg-primary/80 pip' : 'bg-white/[0.06]'}`}
                  style={i < h.chunks ? { animationDelay: `${i * 0.11}s`, animationDuration: `${1.9 + (i % 3) * 0.35}s` } : undefined}
                />
              ))}
            </div>
            <div className="mt-2.5 flex gap-1.5">
              {t.hosts.chips[h.chips].map((c) => (
                <span key={c} className="mono text-[9px] px-1.5 py-0.5 rounded border border-line text-muted">{c}</span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

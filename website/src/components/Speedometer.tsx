import { useEffect, useState } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { copy, type Lang } from '../i18n';

const ARC_LEN = Math.PI * 50;
const NEEDLE = 38;

export default function Speedometer({ lang }: { lang: Lang }) {
  const reduce = useReducedMotion();
  const t = copy[lang].speedometer;
  const speed = useMotionValue(64);
  const rounded = useTransform(speed, (v) => Math.round(v));
  const angle = useTransform(speed, [0, 160], [-90, 90]);
  // Endpoints instead of a CSS rotate: SVG transform-origin resolves in rendered px, which drifts the pivot.
  const x2 = useTransform(angle, (a) => 60 + NEEDLE * Math.sin((a * Math.PI) / 180));
  const y2 = useTransform(angle, (a) => 60 - NEEDLE * Math.cos((a * Math.PI) / 180));
  // Dash longer than the arc so a full bar never shows a seam at the end.
  const dashOffset = useTransform(speed, [0, 160], [200 - ARC_LEN * 0.05, 200 - ARC_LEN]);
  const [display, setDisplay] = useState(64);

  useEffect(() => rounded.on('change', setDisplay), [rounded]);

  useEffect(() => {
    if (reduce) {
      speed.set(96);
      return;
    }
    // Ends on 64, the first keyframe, so the loop has no visible jump.
    const controls = animate(speed, [64, 128, 84, 142, 96, 118, 64], {
      duration: 9,
      repeat: Infinity,
      ease: 'easeInOut',
    });
    return () => controls.stop();
  }, [reduce, speed]);

  return (
    <div className="flex items-center gap-5">
      <svg viewBox="0 0 120 70" className="w-28 h-auto" aria-hidden="true">
        <path d="M 10 60 A 50 50 0 0 1 110 60" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={6} strokeLinecap="round" />
        <motion.path
          d="M 10 60 A 50 50 0 0 1 110 60"
          fill="none"
          stroke="#00e5ff"
          strokeWidth={6}
          strokeLinecap="round"
          strokeDasharray={200}
          style={{ strokeDashoffset: dashOffset }}
        />
        <motion.line x1={60} y1={60} x2={x2} y2={y2} stroke="#f4f5f6" strokeWidth={2.5} strokeLinecap="round" />
        <circle cx={60} cy={60} r={4} fill="#00e5ff" />
      </svg>
      <div>
        <div className="mono text-3xl font-semibold text-ink leading-none">
          {display}<span className="text-sm text-muted ml-1">MB/s</span>
        </div>
        <div className="label mt-1">{t.live}</div>
      </div>
    </div>
  );
}

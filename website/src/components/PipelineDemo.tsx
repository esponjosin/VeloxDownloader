import { motion, useReducedMotion } from 'motion/react';
import { copy, type Lang } from '../i18n';

type Pt = { x: number; y: number };

const BROWSER_OUT: Pt = { x: 128, y: 120 };
const ENGINE_IN: Pt = { x: 168, y: 120 };
const ENGINE_OUT: Pt = { x: 308, y: 120 };
const DISK_IN: Pt = { x: 528, y: 120 };
const CHUNK_X = 348;
const CHUNK_W = 140;
const chunkYs = Array.from({ length: 8 }, (_, i) => 20 + i * 26);

function Packet({ from, to, delay, duration = 1.1 }: { from: Pt; to: Pt; delay: number; duration?: number }) {
  const reduce = useReducedMotion();
  if (reduce) return <circle cx={to.x} cy={to.y} r={3.5} fill="#00e5ff" opacity={0.7} />;
  return (
    <motion.circle
      r={3.5}
      fill="#00e5ff"
      initial={{ cx: from.x, cy: from.y, opacity: 0 }}
      animate={{ cx: [from.x, to.x], cy: [from.y, to.y], opacity: [0, 1, 1, 0] }}
      transition={{ duration, delay, repeat: Infinity, ease: 'linear' }}
    />
  );
}

function Node({ x, y, w, h, title, sub, delay, active }: { x: number; y: number; w: number; h: number; title: string; sub: string; delay: number; active?: boolean }) {
  return (
    <motion.g initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}>
      <rect x={x} y={y} width={w} height={h} rx={12} fill="#0a0b10" stroke={active ? 'rgba(0,229,255,0.55)' : 'rgba(255,255,255,0.12)'} strokeWidth={1.2} />
      <text x={x + w / 2} y={y + h / 2 - 2} textAnchor="middle" fill="#f4f5f6" fontSize={20} fontWeight={600} fontFamily="Outfit, sans-serif">{title}</text>
      <text x={x + w / 2} y={y + h / 2 + 18} textAnchor="middle" fill="#8a94a6" fontSize={14} fontFamily="'JetBrains Mono', monospace">{sub}</text>
    </motion.g>
  );
}

export default function PipelineDemo({ lang }: { lang: Lang }) {
  const reduce = useReducedMotion();
  const t = copy[lang].pipeline;
  const line = (d: string, delay: number, active = false) => (
    <motion.path
      d={d}
      fill="none"
      stroke={active ? 'rgba(0,229,255,0.45)' : 'rgba(255,255,255,0.16)'}
      strokeWidth={active ? 1.8 : 1.2}
      initial={{ pathLength: 0 }}
      animate={{ pathLength: 1 }}
      transition={{ delay, duration: 0.5, ease: 'easeOut' }}
    />
  );

  return (
    <svg viewBox="0 0 680 240" role="img" aria-label={t.aria} className="w-full h-auto">
      {line(`M ${BROWSER_OUT.x} ${BROWSER_OUT.y} H ${ENGINE_IN.x}`, 0.05, true)}
      {chunkYs.map((y, i) => line(`M ${ENGINE_OUT.x} 120 L ${CHUNK_X} ${y + 7}`, 0.1 + i * 0.03, true))}
      {chunkYs.map((y, i) => line(`M ${CHUNK_X + CHUNK_W} ${y + 7} L ${DISK_IN.x} 120`, 0.2 + i * 0.03))}

      <Packet from={BROWSER_OUT} to={ENGINE_IN} delay={0.1} duration={1.2} />
      <Packet from={BROWSER_OUT} to={ENGINE_IN} delay={0.7} duration={1.2} />
      {chunkYs.map((y, i) => (
        <Packet key={`in-${i}`} from={ENGINE_OUT} to={{ x: CHUNK_X, y: y + 7 }} delay={0.3 + i * 0.12} duration={0.9} />
      ))}
      {chunkYs.map((y, i) => (
        <Packet key={`out-${i}`} from={{ x: CHUNK_X + CHUNK_W, y: y + 7 }} to={DISK_IN} delay={0.75 + i * 0.12} duration={0.9} />
      ))}

      <Node x={8} y={85} w={120} h={70} title={t.browser} sub={t.extension} delay={0.05} />
      <Node x={ENGINE_IN.x} y={65} w={140} h={110} title={t.engine} sub={t.engineSub} delay={0.12} active />
      {chunkYs.map((y, i) => (
        <motion.g key={`chunk-${i}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.18 + i * 0.03, duration: 0.35 }}>
          <rect x={CHUNK_X} y={y} width={CHUNK_W} height={14} rx={4} fill="#10121a" stroke="rgba(255,255,255,0.13)" />
          <motion.rect
            x={CHUNK_X}
            y={y}
            height={14}
            rx={4}
            fill="rgba(0,229,255,0.3)"
            initial={{ width: 0 }}
            animate={reduce ? { width: 84 } : { width: [24, 124, 56, 108] }}
            transition={reduce ? undefined : { duration: 3 + i * 0.15, repeat: Infinity, ease: 'easeInOut', delay: i * 0.1 }}
          />
        </motion.g>
      ))}
      <Node x={DISK_IN.x} y={85} w={110} h={70} title={t.disk} sub={t.resume} delay={0.2} />
    </svg>
  );
}

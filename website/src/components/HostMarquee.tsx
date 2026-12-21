import { motion, useReducedMotion } from 'motion/react';
import { copy, type Lang } from '../i18n';

const hosts = ['gofile.io', 'Dropbox', 'Google Drive', 'Pixeldrain', 'MediaFire', '1fichier'];

function Pill({ host }: { host: string }) {
  return (
    <span className="flex items-center gap-2 mono text-sm text-ink/75 border border-line rounded-full pl-1.5 pr-4 py-1.5 whitespace-nowrap bg-surface/60">
      <span className="w-6 h-6 rounded-full bg-white/[0.04] border border-white/[0.06] grid place-items-center text-[10px] text-primary">{host[0]}</span>
      {host}
    </span>
  );
}

export default function HostMarquee({ lang }: { lang: Lang }) {
  const reduce = useReducedMotion();
  const row = [...hosts, ...hosts];
  return (
    <div className="relative overflow-hidden py-3" aria-label={copy[lang].browsers.hostsAria}>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-surface to-transparent z-10" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-surface to-transparent z-10" />
      {reduce ? (
        <div className="flex flex-wrap gap-3 justify-center">
          {hosts.map((h) => (
            <Pill key={h} host={h} />
          ))}
        </div>
      ) : (
        <motion.div className="flex gap-3 w-max" animate={{ x: ['0%', '-50%'] }} transition={{ duration: 26, repeat: Infinity, ease: 'linear' }}>
          {row.map((h, i) => (
            <Pill key={`${h}-${i}`} host={h} />
          ))}
        </motion.div>
      )}
    </div>
  );
}

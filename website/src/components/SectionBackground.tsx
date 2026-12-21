import { useEffect, useRef } from 'react';

type SceneId = 'circuit' | 'grid' | 'mesh' | 'waves' | 'rays' | 'rings';
type Pointer = { x: number; y: number; tx: number; ty: number; active: boolean };
type Scene = { draw: (ctx: CanvasRenderingContext2D, w: number, h: number, t: number, pointer: Pointer) => void };
type Pt = [number, number];

const SCENE_IDS: SceneId[] = ['circuit', 'grid', 'mesh', 'waves', 'rays', 'rings'];
const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- Circuit board (hero) ---------- */

function createCircuitScene(): Scene {
  type Trace = { pts: Pt[]; cum: number[]; len: number; alpha: number };
  type Pulse = { tr: number; phase: number; speed: number; tail: number };
  type Dot = { x: number; y: number; r: number; a: number };
  let W = 0;
  let H = 0;
  let traces: Trace[] = [];
  let pads: Dot[] = [];
  let dots: Dot[] = [];
  let pulses: Pulse[] = [];

  function build(w: number, h: number) {
    W = w;
    H = h;
    const rand = rng(1337);
    const pitch = w < 640 ? 24 : 28;
    const cols = Math.floor(w / pitch);
    const rows = Math.floor(h / pitch);
    const clear = { x: w * 0.5, y: h * 0.52, rx: Math.min(380, w * 0.34), ry: Math.min(235, h * 0.34) };
    const inClear = (gx: number, gy: number, pad: number) => {
      const dx = (gx * pitch - clear.x) / (clear.rx + pad);
      const dy = (gy * pitch - clear.y) / (clear.ry + pad);
      return dx * dx + dy * dy < 1;
    };
    const dirs: Pt[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    traces = [];
    pads = [];
    const target = w < 640 ? 30 : 56;
    let attempts = 0;
    while (traces.length < target && attempts < target * 16) {
      attempts++;
      const start: Pt = [Math.floor(rand() * cols), Math.floor(rand() * rows)];
      let dir = dirs[Math.floor(rand() * 4)];
      const pts: Pt[] = [start];
      let cur: Pt = [start[0], start[1]];
      const segs = 2 + Math.floor(rand() * 4);
      let ok = true;
      for (let s = 0; s < segs; s++) {
        const run = 2 + Math.floor(rand() * 5);
        const nx = cur[0] + dir[0] * run;
        const ny = cur[1] + dir[1] * run;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) {
          ok = false;
          break;
        }
        for (let k = 1; k <= run; k++) {
          if (inClear(cur[0] + dir[0] * k, cur[1] + dir[1] * k, 16)) {
            ok = false;
            break;
          }
        }
        if (!ok) break;
        cur = [nx, ny];
        pts.push([nx, ny]);
        if (s < segs - 1) {
          const turn: Pt = rand() < 0.5 ? [dir[1], -dir[0]] : [-dir[1], dir[0]];
          const dx = cur[0] + dir[0] + turn[0];
          const dy = cur[1] + dir[1] + turn[1];
          if (dx < 0 || dy < 0 || dx >= cols || dy >= rows || inClear(dx, dy, 16)) {
            ok = false;
            break;
          }
          cur = [dx, dy];
          pts.push([dx, dy]);
          dir = turn;
        }
      }
      if (!ok || pts.length < 3) continue;

      const px: Pt[] = pts.map(([gx, gy]) => [gx * pitch + pitch / 2, gy * pitch + pitch / 2]);
      const cum = [0];
      for (let i = 1; i < px.length; i++) {
        cum.push(cum[i - 1] + Math.hypot(px[i][0] - px[i - 1][0], px[i][1] - px[i - 1][1]));
      }
      const len = cum[cum.length - 1];
      if (len < pitch * 2.4) continue;
      traces.push({ pts: px, cum, len, alpha: 0.11 + rand() * 0.1 });

      const end = px[px.length - 1];
      pads.push({ x: end[0], y: end[1], r: 3.3, a: 0.34 });
      if (rand() < 0.55) {
        const st = px[0];
        pads.push({ x: st[0], y: st[1], r: 3.1, a: 0.26 });
      }
    }

    dots = [];
    const viaCount = w < 640 ? 16 : 34;
    for (let i = 0; i < viaCount; i++) {
      const gx = Math.floor(rand() * cols);
      const gy = Math.floor(rand() * rows);
      if (inClear(gx, gy, 26)) continue;
      dots.push({ x: gx * pitch + pitch / 2, y: gy * pitch + pitch / 2, r: 2.1, a: 0.16 + rand() * 0.14 });
    }
    const arrays = w < 640 ? 3 : 6;
    for (let a = 0; a < arrays; a++) {
      const cgx = 1 + Math.floor(rand() * Math.max(1, cols - 12));
      const cgy = 1 + Math.floor(rand() * Math.max(1, rows - 8));
      const cw = 3 + Math.floor(rand() * 3);
      const ch = 2 + Math.floor(rand() * 3);
      for (let i = 0; i < cw; i++) {
        for (let j = 0; j < ch; j++) {
          const gx = cgx + i * 2;
          const gy = cgy + j * 2;
          if (gx >= cols || gy >= rows || inClear(gx, gy, 8) || rand() < 0.16) continue;
          dots.push({ x: gx * pitch + pitch / 2, y: gy * pitch + pitch / 2, r: 2.2, a: 0.2 + rand() * 0.14 });
        }
      }
    }

    pulses = [];
    const count = w < 640 ? 5 : 9;
    const long = traces.map((tr, i) => ({ i, len: tr.len })).filter((tr) => tr.len > pitch * 5);
    for (let i = 0; i < count && long.length; i++) {
      const pick = long[Math.floor(rand() * long.length)];
      pulses.push({ tr: pick.i, phase: rand() * (pick.len + 140), speed: 74 + rand() * 58, tail: 48 + rand() * 40 });
    }
  }

  function pointAt(tr: Trace, d: number): Pt {
    const { cum, pts } = tr;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i++;
    const s0 = cum[i - 1];
    const s1 = cum[i];
    const u = s1 === s0 ? 0 : (d - s0) / (s1 - s0);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * u, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * u];
  }

  function strokeRange(ctx: CanvasRenderingContext2D, tr: Trace, a: number, b: number) {
    if (b <= a) return;
    ctx.beginPath();
    let started = false;
    for (let i = 1; i < tr.pts.length; i++) {
      const s0 = tr.cum[i - 1];
      const s1 = tr.cum[i];
      if (s1 <= a || s0 >= b) continue;
      const t0 = (Math.max(a, s0) - s0) / (s1 - s0 || 1);
      const t1 = (Math.min(b, s1) - s0) / (s1 - s0 || 1);
      const p0 = tr.pts[i - 1];
      const p1 = tr.pts[i];
      const ax = p0[0] + (p1[0] - p0[0]) * t0;
      const ay = p0[1] + (p1[1] - p0[1]) * t0;
      const bx = p0[0] + (p1[0] - p0[0]) * t1;
      const by = p0[1] + (p1[1] - p0[1]) * t1;
      if (!started) {
        ctx.moveTo(ax, ay);
        started = true;
      } else {
        ctx.lineTo(ax, ay);
      }
      ctx.lineTo(bx, by);
    }
    ctx.stroke();
  }

  return {
    draw(ctx, w, h, t, pointer) {
      if (w !== W || h !== H) build(w, h);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.lineWidth = 1.05;
      for (const tr of traces) {
        ctx.strokeStyle = `rgba(244,245,246,${tr.alpha})`;
        ctx.beginPath();
        ctx.moveTo(tr.pts[0][0], tr.pts[0][1]);
        for (let i = 1; i < tr.pts.length; i++) ctx.lineTo(tr.pts[i][0], tr.pts[i][1]);
        ctx.stroke();
      }

      ctx.lineWidth = 1;
      for (const d of dots) {
        ctx.strokeStyle = `rgba(244,245,246,${d.a})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, TAU);
        ctx.stroke();
      }
      for (const p of pads) {
        ctx.fillStyle = '#06070a';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = `rgba(244,245,246,${p.a})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, TAU);
        ctx.stroke();
      }

      for (const p of pulses) {
        const tr = traces[p.tr];
        const d = (t * p.speed + p.phase) % (tr.len + 140);
        if (d <= 1 || d > tr.len) continue;
        const env = clamp(Math.min(d / 44, (tr.len - d + 20) / 44), 0, 1);
        if (env <= 0.01) continue;
        const head = Math.min(tr.len, d);
        const tail = Math.max(0, head - p.tail);

        ctx.strokeStyle = `rgba(0,229,255,${0.16 * env})`;
        ctx.lineWidth = 4.6;
        strokeRange(ctx, tr, tail, head);

        const chunks = 5;
        for (let k = 0; k < chunks; k++) {
          const a = tail + ((head - tail) * k) / chunks;
          const b = tail + ((head - tail) * (k + 1)) / chunks;
          ctx.strokeStyle = `rgba(0,229,255,${(0.16 + 0.76 * Math.pow((k + 1) / chunks, 1.7)) * env})`;
          ctx.lineWidth = 1.5;
          strokeRange(ctx, tr, a, b);
        }

        const hp = pointAt(tr, head);
        const g = ctx.createRadialGradient(hp[0], hp[1], 0, hp[0], hp[1], 10);
        g.addColorStop(0, `rgba(0,229,255,${0.85 * env})`);
        g.addColorStop(0.35, `rgba(0,229,255,${0.3 * env})`);
        g.addColorStop(1, 'rgba(0,229,255,0)');
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(hp[0], hp[1], 10, 0, TAU);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = `rgba(215,250,255,${0.95 * env})`;
        ctx.beginPath();
        ctx.arc(hp[0], hp[1], 1.4, 0, TAU);
        ctx.fill();
      }

      if (pointer.active) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, 180);
        g.addColorStop(0, 'rgba(0,229,255,0.075)');
        g.addColorStop(0.5, 'rgba(0,229,255,0.028)');
        g.addColorStop(1, 'rgba(0,229,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, 180, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    },
  };
}

/* ---------- Ripple dot matrix (#how) ---------- */

function createGridScene(): Scene {
  return {
    draw(ctx, w, h, t, pointer) {
      const gap = w < 640 ? 24 : 30;
      const cx = w * (0.5 + 0.16 * Math.sin(t * 0.13));
      const cy = h * (0.52 + 0.12 * Math.cos(t * 0.11));
      ctx.save();
      for (let x = gap * 0.5; x < w; x += gap) {
        for (let y = gap * 0.5; y < h; y += gap) {
          const d = Math.hypot(x - cx, y - cy);
          const ridge = Math.pow(0.5 + 0.5 * Math.sin(d * 0.04 - t * 2), 12);
          const near = pointer.active ? Math.max(0, 1 - Math.hypot(x - pointer.x, y - pointer.y) / 170) : 0;
          if (ridge > 0.32) {
            ctx.fillStyle = `rgba(0,229,255,${clamp(0.12 + ridge * 0.55 + near * 0.2, 0, 0.85)})`;
            ctx.beginPath();
            ctx.arc(x, y, 0.9 + ridge * 1.5, 0, TAU);
            ctx.fill();
          } else {
            ctx.fillStyle = `rgba(244,245,246,${clamp(0.1 + ridge * 0.28 + near * 0.22, 0, 0.6)})`;
            ctx.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
          }
        }
      }
      ctx.restore();
    },
  };
}

/* ---------- Drifting node mesh (#features) ---------- */

function createMeshScene(): Scene {
  type Node = { x: number; y: number; ax: number; ay: number; sx: number; sy: number; ph: number; r: number; cyan: boolean };
  let W = 0;
  let H = 0;
  let nodes: Node[] = [];
  let links: { a: number; b: number; ph: number; speed: number }[] = [];

  function build(w: number, h: number) {
    W = w;
    H = h;
    const rand = rng(4242);
    const n = Math.max(18, Math.min(66, Math.round((w * h) / 20000)));
    nodes = Array.from({ length: n }, () => ({
      x: rand() * w,
      y: rand() * h,
      ax: 14 + rand() * 30,
      ay: 14 + rand() * 30,
      sx: 0.07 + rand() * 0.11,
      sy: 0.07 + rand() * 0.11,
      ph: rand() * TAU,
      r: rand() < 0.22 ? 2.1 : 1.2 + rand() * 0.7,
      cyan: rand() < 0.24,
    }));
    links = [];
    for (let k = 0; k < 8 && nodes.length > 2; k++) {
      const a = Math.floor(rand() * nodes.length);
      let b = Math.floor(rand() * nodes.length);
      if (a === b) b = (b + 1) % nodes.length;
      links.push({ a, b, ph: rand(), speed: 0.14 + rand() * 0.12 });
    }
  }

  return {
    draw(ctx, w, h, t, pointer) {
      if (w !== W || h !== H) build(w, h);
      const pos: Pt[] = nodes.map((n) => [
        n.x + Math.sin(t * n.sx + n.ph) * n.ax,
        n.y + Math.cos(t * n.sy + n.ph * 1.3) * n.ay,
      ]);
      const range = w < 640 ? 112 : 158;
      const rangeSq = range * range;
      ctx.save();
      ctx.lineWidth = 1;
      for (let i = 0; i < pos.length; i++) {
        for (let j = i + 1; j < pos.length; j++) {
          const dx = pos[i][0] - pos[j][0];
          const dy = pos[i][1] - pos[j][1];
          const dsq = dx * dx + dy * dy;
          if (dsq > rangeSq) continue;
          const d = Math.sqrt(dsq);
          let a = (1 - d / range) * 0.16;
          if (pointer.active) {
            const px = (pos[i][0] + pos[j][0]) / 2 - pointer.x;
            const py = (pos[i][1] + pos[j][1]) / 2 - pointer.y;
            a += Math.max(0, 1 - Math.hypot(px, py) / 190) * 0.16;
          }
          ctx.strokeStyle = `rgba(244,245,246,${clamp(a, 0, 0.4)})`;
          ctx.beginPath();
          ctx.moveTo(pos[i][0], pos[i][1]);
          ctx.lineTo(pos[j][0], pos[j][1]);
          ctx.stroke();
        }
      }

      for (const l of links) {
        const pa = pos[l.a];
        const pb = pos[l.b];
        const head = (t * l.speed + l.ph) % 1;
        const from = clamp(head - 0.08, 0, 1);
        const env = Math.min(clamp(head / 0.08, 0, 1), clamp((1 - head) / 0.12, 0, 1));
        const ax = pa[0] + (pb[0] - pa[0]) * from;
        const ay = pa[1] + (pb[1] - pa[1]) * from;
        const bx = pa[0] + (pb[0] - pa[0]) * head;
        const by = pa[1] + (pb[1] - pa[1]) * head;
        const grad = ctx.createLinearGradient(ax, ay, bx, by);
        grad.addColorStop(0, 'rgba(0,229,255,0)');
        grad.addColorStop(1, `rgba(0,229,255,${0.75 * env})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, 10);
        g.addColorStop(0, `rgba(0,229,255,${0.75 * env})`);
        g.addColorStop(1, 'rgba(0,229,255,0)');
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, 10, 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const p = pos[i];
        if (n.cyan) {
          const pulse = 0.65 + 0.35 * Math.sin(t * 0.9 + n.ph * 2);
          ctx.fillStyle = `rgba(0,229,255,${0.75 * pulse})`;
          ctx.beginPath();
          ctx.arc(p[0], p[1], n.r, 0, TAU);
          ctx.fill();
          const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], 12);
          g.addColorStop(0, `rgba(0,229,255,${0.22 * pulse})`);
          g.addColorStop(1, 'rgba(0,229,255,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p[0], p[1], 12, 0, TAU);
          ctx.fill();
        } else {
          ctx.fillStyle = 'rgba(244,245,246,0.5)';
          ctx.beginPath();
          ctx.arc(p[0], p[1], n.r, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
    },
  };
}

/* ---------- Contour waves (#browsers) ---------- */

function createWavesScene(): Scene {
  return {
    draw(ctx, w, h, t) {
      const rows = Math.max(10, Math.ceil(h / 46));
      const step = w < 640 ? 28 : 22;
      ctx.save();
      ctx.lineJoin = 'round';
      for (let r = 0; r < rows; r++) {
        const base = (r / (rows - 1)) * (h + 120) - 60;
        const amp = 22 + (r % 4) * 9;
        const k = 0.006 + (r % 3) * 0.0016;
        const sp = 0.35 + (r % 5) * 0.08;
        const ph = r * 1.31 + Math.sin(t * 0.12 + r) * 0.4;
        const at = (x: number) =>
          base + Math.sin(x * k + t * sp + ph) * amp + Math.sin(x * k * 2.3 - t * sp * 0.7 + r) * amp * 0.35;
        const highlight = r % 5 === 2;

        ctx.beginPath();
        for (let x = -24; x <= w + 24; x += step) {
          const y = at(x);
          if (x === -24) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = highlight ? 'rgba(0,229,255,0.16)' : `rgba(244,245,246,${0.05 + (r % 3) * 0.022})`;
        ctx.lineWidth = highlight ? 1.3 : 1;
        ctx.stroke();

        if (!highlight) continue;
        const head = ((t * 108 + r * 260) % (w + 520)) - 260;
        const from = head - 240;
        if (head < -24 || from > w + 24) continue;
        const x0 = Math.max(-24, from);
        const x1 = Math.min(w + 24, head);
        const grad = ctx.createLinearGradient(from, 0, head, 0);
        grad.addColorStop(0, 'rgba(0,229,255,0)');
        grad.addColorStop(0.72, 'rgba(0,229,255,0.52)');
        grad.addColorStop(1, 'rgba(0,229,255,0.95)');
        ctx.beginPath();
        for (let x = x0; x <= x1; x += step) {
          const y = at(x);
          if (x === x0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = 'rgba(205,250,255,0.92)';
        ctx.beginPath();
        ctx.arc(x1, at(x1), 1.7, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    },
  };
}

/* ---------- Light beams + motes (open source) ---------- */

function createRaysScene(): Scene {
  const beams = [
    { pos: 0.04, width: 180, color: '0,229,255', alpha: 0.055, speed: 14 },
    { pos: 0.24, width: 120, color: '244,245,246', alpha: 0.036, speed: 8 },
    { pos: 0.46, width: 230, color: '0,229,255', alpha: 0.045, speed: 17 },
    { pos: 0.67, width: 150, color: '124,58,237', alpha: 0.05, speed: 11 },
    { pos: 0.86, width: 200, color: '0,229,255', alpha: 0.04, speed: 13 },
  ];
  const rand = rng(777);
  const motes = Array.from({ length: 34 }, () => ({
    u: rand(),
    v: rand(),
    r: 0.7 + rand() * 1.1,
    ph: rand() * TAU,
    sp: 5 + rand() * 11,
    cyan: rand() < 0.35,
  }));

  return {
    draw(ctx, w, h, t) {
      const diag = Math.hypot(w, h) + 480;
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-0.44);
      for (const b of beams) {
        const span = diag + b.width * 2;
        const x = ((b.pos * span + t * b.speed) % span) - diag / 2 - b.width;
        const g = ctx.createLinearGradient(x, 0, x + b.width, 0);
        g.addColorStop(0, `rgba(${b.color},0)`);
        g.addColorStop(0.5, `rgba(${b.color},${b.alpha})`);
        g.addColorStop(1, `rgba(${b.color},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(x, -diag, b.width, diag * 2.2);
      }
      ctx.restore();

      for (const m of motes) {
        const x = m.u * w + Math.sin(t * 0.17 + m.ph) * 26;
        const y = (((m.v * (h + 40) - t * m.sp) % (h + 40)) + h + 40) % (h + 40) - 20;
        const a = 0.12 + 0.22 * (0.5 + 0.5 * Math.sin(t * 0.9 + m.ph * 2));
        ctx.fillStyle = m.cyan ? `rgba(0,229,255,${a})` : `rgba(244,245,246,${a * 0.8})`;
        ctx.beginPath();
        ctx.arc(x, y, m.r, 0, TAU);
        ctx.fill();
      }
    },
  };
}

/* ---------- Expanding orbits (#download) ---------- */

function createRingsScene(): Scene {
  return {
    draw(ctx, w, h, t) {
      const cx = w * 0.5;
      const cy = h * 0.54;
      const maxR = Math.hypot(w * 0.56, h * 0.56);
      ctx.save();

      ctx.lineWidth = 1;
      for (let i = 0; i < 7; i++) {
        const r = (t * 24 + (i * maxR) / 7) % maxR;
        const a = Math.pow(1 - r / maxR, 2) * 0.28;
        ctx.strokeStyle = i % 3 === 0 ? `rgba(0,229,255,${a})` : `rgba(244,245,246,${a * 0.5})`;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.stroke();
      }

      ctx.setLineDash([2, 10]);
      ctx.lineDashOffset = -t * 14;
      ctx.strokeStyle = 'rgba(0,229,255,0.18)';
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * 0.44, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);

      for (let k = 0; k < 6; k++) {
        const rad = maxR * (0.2 + (k % 3) * 0.15);
        const ang = (k % 2 ? 1 : -1) * t * (0.12 + (k % 2) * 0.05) + k * 1.2;
        const px = cx + Math.cos(ang) * rad;
        const py = cy + Math.sin(ang) * rad;
        const g = ctx.createRadialGradient(px, py, 0, px, py, 11);
        g.addColorStop(0, 'rgba(0,229,255,0.72)');
        g.addColorStop(1, 'rgba(0,229,255,0)');
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, 11, 0, TAU);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = 'rgba(215,250,255,0.92)';
        ctx.beginPath();
        ctx.arc(px, py, 1.5, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    },
  };
}

const STATIC_T = 11.4;

export default function SectionBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const scenes: Record<SceneId, Scene> = {
      circuit: createCircuitScene(),
      grid: createGridScene(),
      mesh: createMeshScene(),
      waves: createWavesScene(),
      rays: createRaysScene(),
      rings: createRingsScene(),
    };
    const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-bg]'));
    const weights: Record<SceneId, number> = { circuit: 1, grid: 0, mesh: 0, waves: 0, rays: 0, rings: 0 };
    const pointer: Pointer = { x: 0, y: 0, tx: 0, ty: 0, active: false };
    let target: SceneId = 'circuit';
    let size = { w: 1280, h: 720, dpr: 1 };
    let time = 0;
    let last = performance.now();
    let raf = 0;
    let running = false;

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = mq.matches;

    const syncSize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const bw = Math.round(w * dpr);
      const bh = Math.round(h * dpr);
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      size = { w, h, dpr };
    };

    const readActive = () => {
      const mid = window.innerHeight * 0.42;
      let active: SceneId = 'circuit';
      for (const el of sections) {
        if (el.getBoundingClientRect().top <= mid) {
          const id = el.dataset.bg as SceneId | undefined;
          if (id && id in scenes) active = id;
        } else {
          break;
        }
      }
      target = active;
    };

    const drawStatic = () => {
      syncSize();
      ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
      ctx.clearRect(0, 0, size.w, size.h);
      ctx.save();
      scenes[target].draw(ctx, size.w, size.h, STATIC_T, pointer);
      ctx.restore();
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += dt;
      if (pointer.active) {
        const k = Math.min(1, dt * 8);
        pointer.x += (pointer.tx - pointer.x) * k;
        pointer.y += (pointer.ty - pointer.y) * k;
      }
      syncSize();
      ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
      ctx.clearRect(0, 0, size.w, size.h);
      for (const id of SCENE_IDS) {
        const goal = id === target ? 1 : 0;
        const w0 = weights[id];
        if (w0 !== goal) {
          weights[id] = w0 + (goal - w0) * Math.min(1, dt * 3.2);
          if (Math.abs(weights[id] - goal) < 0.004) weights[id] = goal;
        }
        if (weights[id] <= 0.004) continue;
        ctx.save();
        ctx.globalAlpha = weights[id];
        scenes[id].draw(ctx, size.w, size.h, time, pointer);
        ctx.restore();
      }
      raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (running || reduced) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const applyMode = () => {
      if (reduced) {
        stop();
        drawStatic();
      } else {
        if (!running) start();
      }
    };

    const onScroll = () => {
      const prev = target;
      readActive();
      if (target !== prev && reduced) drawStatic();
    };
    const onResize = () => {
      readActive();
      if (reduced) drawStatic();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (!pointer.active) {
        pointer.x = e.clientX;
        pointer.y = e.clientY;
      }
      pointer.tx = e.clientX;
      pointer.ty = e.clientY;
      pointer.active = true;
    };
    const onPointerLeave = () => {
      pointer.active = false;
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else applyMode();
    };
    const onMotionChange = () => {
      reduced = mq.matches;
      applyMode();
    };

    syncSize();
    readActive();
    if (reduced) {
      for (const id of SCENE_IDS) weights[id] = id === target ? 1 : 0;
    }
    applyMode();

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave);
    document.addEventListener('visibilitychange', onVisibility);
    mq.addEventListener('change', onMotionChange);

    return () => {
      stop();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      mq.removeEventListener('change', onMotionChange);
    };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-bg">
      <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full" />
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 80% 70% at 50% 46%, rgba(3,3,4,0.14) 0%, rgba(3,3,4,0.28) 58%, rgba(3,3,4,0.62) 100%)',
        }}
      />
      <div
        className="absolute inset-x-0 top-0 h-24"
        style={{ background: 'linear-gradient(180deg, rgba(3,3,4,0.9), rgba(3,3,4,0))' }}
      />
      <div
        className="absolute inset-x-0 bottom-0 h-28"
        style={{ background: 'linear-gradient(0deg, rgba(3,3,4,0.95), rgba(3,3,4,0))' }}
      />
    </div>
  );
}

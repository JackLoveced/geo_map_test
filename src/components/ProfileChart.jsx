import React, { useMemo, useRef, useState } from 'react';
import { formatNumber } from '../lib/geo.js';

export default function ProfileChart({ result, unit = '', color = '#E11D48', height = 168 }) {
  const W = 304, H = height;
  const pad = { l: 38, r: 12, t: 14, b: 24 };
  const svgRef = useRef(null);
  const [hover, setHover] = useState(null);

  const model = useMemo(() => {
    if (!result?.points?.length) return null;
    const pts = result.points;
    const valid = pts.filter((p) => p.v != null);
    if (!valid.length) return null;
    let min = Math.min(...valid.map((p) => p.v));
    let max = Math.max(...valid.map((p) => p.v));
    if (max === min) { max += 1; min -= 1; }
    const span = max - min;
    min -= span * 0.08;
    max += span * 0.1;
    const totalKm = Math.max(result.totalKm, 1e-6);
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const x = (d) => pad.l + (d / totalKm) * iw;
    const y = (v) => pad.t + (1 - (v - min) / (max - min)) * ih;
    let d = '';
    let started = false;
    pts.forEach((p) => {
      if (p.v == null) { started = false; return; }
      d += `${started ? 'L' : 'M'}${x(p.d).toFixed(2)},${y(p.v).toFixed(2)} `;
      started = true;
    });
    const area = `${d}L${x(pts[pts.length - 1].d).toFixed(2)},${(H - pad.b).toFixed(2)} L${x(pts[0].d).toFixed(2)},${(H - pad.b).toFixed(2)} Z`;
    const yTicks = Array.from({ length: 4 }, (_, i) => min + ((max - min) * i) / 3);
    const xTicks = Array.from({ length: 5 }, (_, i) => (totalKm * i) / 4);
    return { pts, valid, min, max, totalKm, x, y, d, area, yTicks, xTicks, iw, ih };
  }, [result, H]);

  if (!model) return null;

  function handleMove(e) {
    const svg = svgRef.current;
    if (!svg || !model) return;
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const dVal = Math.max(0, Math.min(model.totalKm, ((px - pad.l) / model.iw) * model.totalKm));
    let best = 0, bestDiff = Infinity;
    model.pts.forEach((p, i) => {
      const diff = Math.abs(p.d - dVal);
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    });
    setHover(best);
  }

  const hp = hover != null ? model.pts[hover] : null;
  const hpValid = hp && hp.v != null;
  const hx = hp ? model.x(hp.d) : 0;
  const hy = hpValid ? model.y(hp.v) : 0;
  const tipW = 104;
  const tipX = hp ? Math.min(W - pad.r - tipW, Math.max(pad.l, hx - tipW / 2)) : 0;
  const gradId = `prof-${color.replace('#', '')}`;

  return (
    <div className="profile-chart">
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="地形剖面图"
        onMouseMove={handleMove} onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.34" />
            <stop offset="100%" stopColor={color} stopOpacity="0.03" />
          </linearGradient>
        </defs>
        {model.yTicks.map((v, i) => (
          <g key={i}>
            <line x1={pad.l} x2={W - pad.r} y1={model.y(v)} y2={model.y(v)} stroke="currentColor" className="pc-grid" />
            <text x={pad.l - 6} y={model.y(v) + 3.5} textAnchor="end" className="pc-axis">{formatNumber(v, 0)}</text>
          </g>
        ))}
        {model.xTicks.map((v, i) => (
          <text key={i} x={model.x(v)} y={H - 7} textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'} className="pc-axis">
            {v.toFixed(v < 10 ? 1 : 0)}{i === 4 ? ' km' : ''}
          </text>
        ))}
        <path d={model.area} fill={`url(#${gradId})`} />
        <path d={model.d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hover != null && (
          <g>
            <line x1={hx} x2={hx} y1={pad.t} y2={H - pad.b} stroke={color} strokeWidth="1" strokeDasharray="3 3" opacity="0.6" />
            {hpValid && <circle cx={hx} cy={hy} r="4" fill="#fff" stroke={color} strokeWidth="2.2" />}
            {hpValid && (
              <g transform={`translate(${tipX}, ${Math.max(2, hy - 44)})`}>
                <rect width={tipW} height="34" rx="7" fill="#0E1B2A" opacity="0.92" />
                <text x="9" y="14" className="pc-tip-k">距离 {hp.d.toFixed(2)} km</text>
                <text x="9" y="27" className="pc-tip-v">{formatNumber(hp.v, 1)} {unit}</text>
              </g>
            )}
          </g>
        )}
      </svg>
    </div>
  );
}

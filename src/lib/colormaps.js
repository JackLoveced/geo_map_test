// Color ramps, raster rendering helpers and legend builders.

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r, g, b) {
  const to = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let rgb = [0, 0, 0];
  if (hp < 1) rgb = [c, x, 0];
  else if (hp < 2) rgb = [x, c, 0];
  else if (hp < 3) rgb = [0, c, x];
  else if (hp < 4) rgb = [0, x, c];
  else if (hp < 5) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  const m = l - c / 2;
  return rgb.map((v) => Math.round((v + m) * 255));
}

export const RAMPS = {
  terrain: {
    label: '地形高程',
    stops: [
      [0.0, '#2F6F88'],
      [0.2, '#3E8FA3'],
      [0.3, '#6FA98B'],
      [0.46, '#A8C37E'],
      [0.62, '#DCC98A'],
      [0.78, '#C29A72'],
      [0.9, '#A47F6C'],
      [1.0, '#F3EFE7'],
    ],
  },
  terrainShade: {
    label: '地形晕渲',
    shade: true,
    stops: [
      [0.0, '#2F6F88'],
      [0.2, '#3E8FA3'],
      [0.3, '#6FA98B'],
      [0.46, '#A8C37E'],
      [0.62, '#DCC98A'],
      [0.78, '#C29A72'],
      [0.9, '#A47F6C'],
      [1.0, '#F3EFE7'],
    ],
  },
  ndvi: {
    label: '植被指数',
    stops: [
      [0.0, '#3B7FC0'],
      [0.07, '#4F97C9'],
      [0.13, '#E3D9A6'],
      [0.35, '#CBD77F'],
      [0.58, '#8FC46A'],
      [0.82, '#2F9460'],
      [1.0, '#14603F'],
    ],
  },
  slope: {
    label: '坡度',
    stops: [
      [0.0, '#F6F2E7'],
      [0.12, '#F8E3A1'],
      [0.3, '#F5B971'],
      [0.52, '#E8834F'],
      [0.75, '#B94A4A'],
      [1.0, '#5E2A4F'],
    ],
  },
  hillshade: {
    label: '山体阴影',
    stops: [
      [0.0, '#101418'],
      [0.5, '#8A9099'],
      [1.0, '#FFFFFF'],
    ],
  },
  spectral: {
    label: '光谱',
    stops: [
      [0.0, '#3B4CC0'],
      [0.25, '#6FA8DC'],
      [0.5, '#8FD19E'],
      [0.72, '#F6D55C'],
      [0.88, '#EE8950'],
      [1.0, '#B40426'],
    ],
  },
  viridis: {
    label: '翠绿',
    stops: [
      [0.0, '#440154'],
      [0.25, '#3B528B'],
      [0.5, '#21918C'],
      [0.75, '#5EC962'],
      [1.0, '#FDE725'],
    ],
  },
  warm: {
    label: '暖霞',
    stops: [
      [0.0, '#FEF3C7'],
      [0.3, '#FBBF24'],
      [0.6, '#F97316'],
      [0.85, '#DC2626'],
      [1.0, '#7F1D1D'],
    ],
  },
  coolwarm: {
    label: '冷暖',
    stops: [
      [0.0, '#2166AC'],
      [0.25, '#67A9CF'],
      [0.5, '#F7F7F7'],
      [0.75, '#EF8A62'],
      [1.0, '#B2182B'],
    ],
  },
  greens: {
    label: '青绿',
    stops: [
      [0.0, '#F0F9E8'],
      [0.3, '#BAE4BC'],
      [0.6, '#4EB3D3'],
      [0.82, '#0868AC'],
      [1.0, '#084081'],
    ],
  },
  redblue: {
    label: '红蓝',
    stops: [
      [0.0, '#B2182B'],
      [0.25, '#EF8A62'],
      [0.5, '#F7F7F7'],
      [0.75, '#67A9CF'],
      [1.0, '#2166AC'],
    ],
  },
  ylgnbu: {
    label: '黄绿蓝',
    stops: [
      [0.0, '#FFFFCC'],
      [0.25, '#A1DAB4'],
      [0.5, '#41B6C4'],
      [0.75, '#2C7FB8'],
      [1.0, '#253494'],
    ],
  },
  grayscale: {
    label: '灰度',
    stops: [
      [0.0, '#F1F5F9'],
      [0.5, '#94A3B8'],
      [1.0, '#1E293B'],
    ],
  },
};

export const RAMP_OPTIONS = [
  { id: 'spectral', label: '光谱' },
  { id: 'viridis', label: '翠绿' },
  { id: 'warm', label: '暖霞' },
  { id: 'coolwarm', label: '冷暖' },
  { id: 'greens', label: '青绿' },
  { id: 'ylgnbu', label: '黄绿蓝' },
  { id: 'grayscale', label: '灰度' },
];

export const ASPECT_STOPS = Array.from({ length: 9 }, (_, i) => {
  const [r, g, b] = hslToRgb(i * 45, 0.62, 0.55);
  return [i / 8, rgbToHex(r, g, b)];
});

export function getRampStops(rampName) {
  if (rampName === 'aspect') return ASPECT_STOPS;
  if (rampName === 'terrainShade') return RAMPS.terrain.stops;
  return (RAMPS[rampName] || RAMPS.spectral).stops;
}

export function sampleRampStops(stops, t) {
  const x = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  if (x <= stops[0][0]) return hexToRgb(stops[0][1]);
  if (x >= stops[stops.length - 1][0]) return hexToRgb(stops[stops.length - 1][1]);
  for (let i = 0; i < stops.length - 1; i++) {
    const [a, ca] = stops[i];
    const [b, cb] = stops[i + 1];
    if (x >= a && x <= b) {
      const f = (x - a) / (b - a || 1);
      const A = hexToRgb(ca);
      const B = hexToRgb(cb);
      return [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, A[2] + (B[2] - A[2]) * f];
    }
  }
  return hexToRgb(stops[stops.length - 1][1]);
}

export function sampleRamp(rampName, t) {
  return sampleRampStops(getRampStops(rampName), t);
}

export function rampCss(stops) {
  return `linear-gradient(90deg, ${stops.map(([t, c]) => `${c} ${(t * 100).toFixed(1)}%`).join(', ')})`;
}

export function legendGradient(legend) {
  if (!legend) return 'linear-gradient(90deg,#cbd5e1,#94a3b8)';
  if (legend.type === 'classes') {
    const cls = legend.classes || [];
    if (!cls.length) return 'linear-gradient(90deg,#cbd5e1,#94a3b8)';
    return `linear-gradient(90deg, ${cls
      .map((c, i) => `${c.color} ${((i / cls.length) * 100).toFixed(1)}%, ${c.color} ${(((i + 1) / cls.length) * 100).toFixed(1)}%`)
      .join(', ')})`;
  }
  if (legend.type === 'aspect') return rampCss(ASPECT_STOPS);
  return rampCss(getRampStops(legend.ramp));
}

export function formatLegendNumber(v) {
  if (v == null || Number.isNaN(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1000) return Math.round(v).toLocaleString('en-US');
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  if (a >= 1) return v.toFixed(2);
  return v.toFixed(3);
}

export function buildLegend(render, stats, unit = '') {
  if (!render) return null;
  if (render.type === 'discrete') {
    return {
      type: 'classes',
      classes: (render.classes || []).map((c) => ({ label: c.label, color: c.color })),
      unit,
    };
  }
  if (render.type === 'viewshed') {
    return {
      type: 'classes',
      classes: [
        { label: '可见区域', color: render.visibleColor || '#16A36A' },
        { label: '遮挡区域', color: render.hiddenColor || '#E0604A' },
      ],
    };
  }
  if (render.ramp === 'aspect') {
    return { type: 'aspect', min: 0, max: 360, unit: '°' };
  }
  const digits = render.ramp === 'ndvi' || render.ramp === 'hillshade' ? 2 : 1;
  return {
    type: 'gradient',
    ramp: render.ramp,
    min: stats?.min ?? 0,
    max: stats?.max ?? 1,
    unit,
    digits,
  };
}

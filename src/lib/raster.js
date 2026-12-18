// Core raster model, terrain analysis, raster calculator, contours, profiling,
// zonal statistics, clipping and viewshed. All computations run in the browser.

import { RAMPS, sampleRamp, sampleRampStops, hexToRgb, rgbToHex, hslToRgb, buildLegend, formatLegendNumber } from './colormaps.js';
import { compileExpression } from './expr.js';
import { haversineMeters } from './geo.js';

const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------
// Grid model & helpers
// ---------------------------------------------------------------------------
export function makeGrid({ width, height, bounds, data }) {
  const arr = data instanceof Float32Array ? data : Float32Array.from(data);
  if (arr.length !== width * height) throw new Error('栅格数据尺寸不匹配');
  return { width, height, bounds: bounds.slice(), data: arr };
}

export function gridToLngLat(grid, col, row) {
  const [w, s, e, n] = grid.bounds;
  return [w + ((col + 0.5) / grid.width) * (e - w), n - ((row + 0.5) / grid.height) * (n - s)];
}

export function lngLatToColRow(grid, lng, lat) {
  const [w, s, e, n] = grid.bounds;
  return {
    col: ((lng - w) / (e - w)) * grid.width - 0.5,
    row: ((n - lat) / (n - s)) * grid.height - 0.5,
  };
}

export function cellSizes(grid) {
  const [w, s, e, n] = grid.bounds;
  const latMid = (s + n) / 2;
  const dxM = ((e - w) * 111320 * Math.cos(latMid * DEG)) / grid.width;
  const dyM = ((n - s) * 110540) / grid.height;
  return { dxM, dyM, cellAreaKm2: (dxM * dyM) / 1e6 };
}

export function computeStats(grid) {
  const d = grid.data;
  let min = Infinity, max = -Infinity, sum = 0, sumSq = 0, count = 0;
  for (let i = 0; i < d.length; i++) {
    const v = d[i];
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    sumSq += v * v;
    count++;
  }
  if (!count) return { min: 0, max: 0, mean: 0, std: 0, sum: 0, count: 0, validPct: 0 };
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  return { min, max, mean, std: Math.sqrt(variance), sum, count, validPct: (count / d.length) * 100 };
}

export function sampleGridAt(grid, col, row) {
  const { width, height, data } = grid;
  if (col < -0.5 || col > width - 0.5 || row < -0.5 || row > height - 0.5) return NaN;
  const c = Math.max(0, Math.min(width - 1, col));
  const r = Math.max(0, Math.min(height - 1, row));
  const c0 = Math.min(width - 2, Math.floor(c));
  const r0 = Math.min(height - 2, Math.floor(r));
  const fc = c - c0, fr = r - r0;
  const v00 = data[r0 * width + c0];
  const v10 = data[r0 * width + c0 + 1];
  const v01 = data[(r0 + 1) * width + c0];
  const v11 = data[(r0 + 1) * width + c0 + 1];
  const w00 = (1 - fc) * (1 - fr), w10 = fc * (1 - fr), w01 = (1 - fc) * fr, w11 = fc * fr;
  let sum = 0, wsum = 0;
  if (Number.isFinite(v00)) { sum += v00 * w00; wsum += w00; }
  if (Number.isFinite(v10)) { sum += v10 * w10; wsum += w10; }
  if (Number.isFinite(v01)) { sum += v01 * w01; wsum += w01; }
  if (Number.isFinite(v11)) { sum += v11 * w11; wsum += w11; }
  return wsum > 0 ? sum / wsum : NaN;
}

export function sampleBilinear(grid, lng, lat) {
  const { col, row } = lngLatToColRow(grid, lng, lat);
  return sampleGridAt(grid, col, row);
}

export function histogram(grid, bins = 28) {
  const stats = computeStats(grid);
  const out = new Array(bins).fill(0);
  if (!stats.count || stats.max === stats.min) return { bins: out, min: stats.min, max: stats.max, stats };
  const span = stats.max - stats.min;
  const d = grid.data;
  for (let i = 0; i < d.length; i++) {
    const v = d[i];
    if (!Number.isFinite(v)) continue;
    let b = Math.floor(((v - stats.min) / span) * bins);
    if (b >= bins) b = bins - 1;
    if (b < 0) b = 0;
    out[b]++;
  }
  return { bins: out, min: stats.min, max: stats.max, stats };
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------
export function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygonCoords(x, y, rings) {
  if (!rings || !rings.length) return false;
  if (!pointInRing(x, y, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(x, y, rings[i])) return false;
  }
  return true;
}

export function pointInGeometry(x, y, geom) {
  if (!geom) return false;
  if (geom.type === 'Polygon') return pointInPolygonCoords(x, y, geom.coordinates);
  if (geom.type === 'MultiPolygon') return geom.coordinates.some((poly) => pointInPolygonCoords(x, y, poly));
  return false;
}

function geometryBBox(geom) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const walk = (coords) => {
    if (typeof coords[0] === 'number') {
      const [x, y] = coords;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    } else {
      coords.forEach(walk);
    }
  };
  walk(geom.coordinates);
  return [minX, minY, maxX, maxY];
}

// ---------------------------------------------------------------------------
// Terrain analysis: slope / aspect / hillshade
// ---------------------------------------------------------------------------
export function computeShade(grid, azimuth = 315, altitude = 45, zFactor = 1) {
  const { width: W, height: H, data } = grid;
  const { dxM, dyM } = cellSizes(grid);
  const out = new Float32Array(W * H).fill(NaN);
  const zenith = (90 - altitude) * DEG;
  const azRad = azimuth * DEG;
  const cosZ = Math.cos(zenith), sinZ = Math.sin(zenith);
  for (let r = 1; r < H - 1; r++) {
    for (let c = 1; c < W - 1; c++) {
      const i = r * W + c;
      const a = data[i - W - 1], b = data[i - W], cc = data[i - W + 1];
      const d = data[i - 1], e = data[i], f = data[i + 1];
      const g = data[i + W - 1], h = data[i + W], k = data[i + W + 1];
      if (!(Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(cc) && Number.isFinite(d) && Number.isFinite(e) &&
        Number.isFinite(f) && Number.isFinite(g) && Number.isFinite(h) && Number.isFinite(k))) continue;
      const dzdx = (((cc + 2 * f + k) - (a + 2 * d + g)) / (8 * dxM)) * zFactor;
      const dzdySouth = (((g + 2 * h + k) - (a + 2 * b + cc)) / (8 * dyM)) * zFactor;
      const slopeRad = Math.atan(Math.hypot(dzdx, dzdySouth));
      const aspectRad = Math.atan2(-dzdx, dzdySouth);
      const shade = cosZ * Math.cos(slopeRad) + sinZ * Math.sin(slopeRad) * Math.cos(azRad - aspectRad);
      out[i] = Math.max(0, Math.min(1, shade));
    }
  }
  return out;
}

export function terrainAnalysis(grid, { type = 'slope', azimuth = 315, altitude = 45, zFactor = 1 } = {}) {
  const { width: W, height: H, data } = grid;
  const { dxM, dyM } = cellSizes(grid);
  const out = new Float32Array(W * H).fill(NaN);
  const zenith = (90 - altitude) * DEG;
  const azRad = azimuth * DEG;
  const cosZ = Math.cos(zenith), sinZ = Math.sin(zenith);
  for (let r = 1; r < H - 1; r++) {
    for (let c = 1; c < W - 1; c++) {
      const i = r * W + c;
      const a = data[i - W - 1], b = data[i - W], cc = data[i - W + 1];
      const d = data[i - 1], e = data[i], f = data[i + 1];
      const g = data[i + W - 1], h = data[i + W], k = data[i + W + 1];
      if (!(Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(cc) && Number.isFinite(d) && Number.isFinite(e) &&
        Number.isFinite(f) && Number.isFinite(g) && Number.isFinite(h) && Number.isFinite(k))) continue;
      const dzdx = (((cc + 2 * f + k) - (a + 2 * d + g)) / (8 * dxM)) * zFactor;
      const dzdySouth = (((g + 2 * h + k) - (a + 2 * b + cc)) / (8 * dyM)) * zFactor;
      if (type === 'slope') {
        out[i] = Math.atan(Math.hypot(dzdx, dzdySouth)) / DEG;
      } else if (type === 'aspect') {
        if (Math.hypot(dzdx, dzdySouth) < 1e-8) { out[i] = NaN; continue; }
        let asp = Math.atan2(-dzdx, dzdySouth) / DEG;
        if (asp < 0) asp += 360;
        out[i] = asp;
      } else {
        const slopeRad = Math.atan(Math.hypot(dzdx, dzdySouth));
        const aspectRad = Math.atan2(-dzdx, dzdySouth);
        const shade = cosZ * Math.cos(slopeRad) + sinZ * Math.sin(slopeRad) * Math.cos(azRad - aspectRad);
        out[i] = Math.round(Math.max(0, Math.min(1, shade)) * 255);
      }
    }
  }
  return { data: out, grid: { ...grid, data: out } };
}

// ---------------------------------------------------------------------------
// Canvas rendering of a raster (browser only)
// ---------------------------------------------------------------------------
export function rasterToDataURL(grid, render, stats) {
  const { width: W, height: H, data } = grid;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  const px = img.data;
  const st = stats || computeStats(grid);
  const min = render.domain ? render.domain[0] : st.min;
  const max = render.domain ? render.domain[1] : st.max;
  const span = max - min || 1;
  const ramp = render.ramp || 'spectral';
  const stops = ramp === 'aspect' ? null : (RAMPS[ramp] || RAMPS.spectral).stops;
  const useShade = render.shade || ramp === 'terrainShade';
  const shade = useShade ? computeShade(grid, render.azimuth ?? 315, render.altitude ?? 45) : null;
  const colors = render.colors || [];
  const classRgb = colors.map((c) => hexToRgb(c));
  const visibleRgb = hexToRgb(render.visibleColor || '#16A36A');
  const hiddenRgb = hexToRgb(render.hiddenColor || '#E0604A');
  const classAlpha = render.alphas || null;

  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    const p = i * 4;
    if (!Number.isFinite(v)) { px[p + 3] = 0; continue; }
    let rgb, alpha = 255;
    if (render.type === 'discrete') {
      const idx = Math.max(0, Math.min(classRgb.length - 1, Math.round(v)));
      rgb = classRgb[idx] || [148, 163, 184];
      if (classAlpha) alpha = classAlpha[idx] ?? 255;
    } else if (render.type === 'viewshed') {
      rgb = v === 1 ? visibleRgb : hiddenRgb;
      alpha = v === 1 ? (render.visibleAlpha ?? 205) : (render.hiddenAlpha ?? 120);
    } else {
      const t = (v - min) / span;
      if (ramp === 'aspect') rgb = hslToRgb(t * 360, 0.62, 0.54);
      else rgb = sampleRampStops(stops, t);
      if (shade) {
        const f = 0.56 + 0.56 * shade[i];
        rgb = [Math.min(255, rgb[0] * f), Math.min(255, rgb[1] * f), Math.min(255, rgb[2] * f)];
      }
      if (render.alpha != null) alpha = render.alpha;
    }
    px[p] = rgb[0];
    px[p + 1] = rgb[1];
    px[p + 2] = rgb[2];
    px[p + 3] = alpha;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

export function buildRaster({
  id, name, grid, render, opacity = 0.68, visible = true, source = 'analysis',
  removable = true, description = '', unit = '', simulated = false, dataUrl = null,
}) {
  const stats = computeStats(grid);
  const legend = buildLegend(render, stats, unit);
  const url = dataUrl || rasterToDataURL(grid, render, stats);
  return {
    id, name, grid, stats, render, legend, url, opacity, visible, source, removable, description, unit, simulated,
    kind: 'raster',
  };
}

// ---------------------------------------------------------------------------
// Reclassification
// ---------------------------------------------------------------------------
export function formatClassRange(lo, hi, unit = '') {
  const u = unit ? ` ${unit}` : '';
  return `${formatLegendNumber(lo)} – ${formatLegendNumber(hi)}${u}`;
}

export function reclassifyGrid(grid, { mode = 'equal', classes = 5, breaks = [], ramp = 'spectral', unit = '' } = {}) {
  const st = computeStats(grid);
  const k = Math.max(2, Math.min(9, Number(classes) || 5));
  let edges;
  if (mode === 'custom') {
    const custom = breaks.filter((v) => Number.isFinite(v) && v > st.min && v < st.max).sort((a, b) => a - b);
    const uniq = custom.filter((v, i) => i === 0 || v !== custom[i - 1]);
    edges = [st.min, ...uniq, st.max];
  } else if (mode === 'quantile') {
    const vals = [];
    for (let i = 0; i < grid.data.length; i++) if (Number.isFinite(grid.data[i])) vals.push(grid.data[i]);
    vals.sort((a, b) => a - b);
    edges = [st.min];
    for (let i = 1; i < k; i++) {
      const q = vals[Math.min(vals.length - 1, Math.floor((i / k) * vals.length))];
      edges.push(q);
    }
    edges.push(st.max);
    // ensure strictly increasing
    for (let i = 1; i < edges.length; i++) if (edges[i] <= edges[i - 1]) edges[i] = edges[i - 1] + (st.max - st.min) * 1e-6;
  } else {
    edges = Array.from({ length: k + 1 }, (_, i) => st.min + ((st.max - st.min) * i) / k);
  }
  const n = edges.length - 1;
  const colors = Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0.5 : (i + 0.5) / n;
    const rgb = sampleRamp(ramp, t);
    return rgbToHex(rgb[0], rgb[1], rgb[2]);
  });
  const labels = Array.from({ length: n }, (_, i) => formatClassRange(edges[i], edges[i + 1], unit));
  const out = new Float32Array(grid.data.length).fill(NaN);
  for (let i = 0; i < grid.data.length; i++) {
    const v = grid.data[i];
    if (!Number.isFinite(v)) continue;
    let idx = 0;
    while (idx < n - 1 && v >= edges[idx + 1]) idx++;
    out[i] = idx;
  }
  return {
    grid: { ...grid, data: out },
    render: { type: 'discrete', colors, classes: labels, classCount: n },
    edges, colors, labels,
  };
}

// ---------------------------------------------------------------------------
// Raster calculator
// ---------------------------------------------------------------------------
export function runRasterCalc(gridA, gridB, expression, { ramp = 'spectral' } = {}) {
  const compiled = compileExpression(expression);
  if (gridA.width !== gridB.width || gridA.height !== gridB.height) {
    throw new Error('栅格计算器要求栅格 A 与栅格 B 具有相同的行列数，请选择同网格栅格');
  }
  const n = gridA.data.length;
  const out = new Float32Array(n).fill(NaN);
  const a = gridA.data, b = gridB.data;
  let valid = 0;
  for (let i = 0; i < n; i++) {
    const av = a[i], bv = b[i];
    if (!Number.isFinite(av)) continue;
    let v;
    try { v = compiled.evaluate(av, bv); } catch { v = NaN; }
    if (Number.isFinite(v)) { out[i] = v; valid++; }
  }
  if (!valid) throw new Error('表达式计算结果全部为无效值，请检查公式或输入栅格');
  return { grid: { ...gridA, data: out }, render: { type: 'continuous', ramp }, compiled };
}

// ---------------------------------------------------------------------------
// Contour extraction (marching squares + polyline stitching)
// ---------------------------------------------------------------------------
function trimNum(v) {
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2)));
}

export function niceInterval(range, target = 11) {
  if (!(range > 0)) return 1;
  const raw = range / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return step * mag;
}

function marchingSquares(values, W, H, level) {
  const segs = [];
  const interp = (v1, v2) => {
    const d = v2 - v1;
    return d === 0 ? 0.5 : (level - v1) / d;
  };
  for (let r = 0; r < H - 1; r++) {
    for (let c = 0; c < W - 1; c++) {
      const i = r * W + c;
      const tl = values[i], tr = values[i + 1], br = values[i + W + 1], bl = values[i + W];
      if (!(Number.isFinite(tl) && Number.isFinite(tr) && Number.isFinite(br) && Number.isFinite(bl))) continue;
      const a = tl >= level, b = tr >= level, d = br >= level, e = bl >= level;
      if (a === b && b === d && d === e) continue;
      const pts = [];
      if (a !== b) pts.push([c + interp(tl, tr), r]);                       // top
      if (b !== d) pts.push([c + 1, r + interp(tr, br)]);                   // right
      if (e !== d) pts.push([c + interp(bl, br), r + 1]);                   // bottom
      if (a !== e) pts.push([c, r + interp(tl, bl)]);                       // left
      if (pts.length === 2) {
        segs.push([pts[0], pts[1]]);
      } else if (pts.length === 4) {
        const center = (tl + tr + br + bl) / 4;
        if (center >= level) {
          segs.push([pts[0], pts[1]]); // top - right
          segs.push([pts[2], pts[3]]); // bottom - left
        } else {
          segs.push([pts[0], pts[3]]); // top - left
          segs.push([pts[1], pts[2]]); // right - bottom
        }
      }
    }
  }
  if (!segs.length) return [];
  const keyOf = (p) => `${Math.round(p[0] * 1e4)}_${Math.round(p[1] * 1e4)}`;
  const adj = new Map();
  segs.forEach((s, idx) => {
    for (const p of s) {
      const k = keyOf(p);
      if (!adj.has(k)) adj.set(k, []);
      adj.get(k).push(idx);
    }
  });
  const used = new Array(segs.length).fill(false);
  const lines = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const pts = [segs[i][0], segs[i][1]];
    // extend forward
    let guard = 0;
    while (guard++ < 100000) {
      const k = keyOf(pts[pts.length - 1]);
      const cand = (adj.get(k) || []).find((j) => !used[j]);
      if (cand == null) break;
      used[cand] = true;
      const s = segs[cand];
      pts.push(keyOf(s[0]) === k ? s[1] : s[0]);
    }
    // extend backward
    guard = 0;
    while (guard++ < 100000) {
      const k = keyOf(pts[0]);
      const cand = (adj.get(k) || []).find((j) => !used[j]);
      if (cand == null) break;
      used[cand] = true;
      const s = segs[cand];
      pts.unshift(keyOf(s[0]) === k ? s[1] : s[0]);
    }
    if (pts.length >= 2) lines.push(pts);
  }
  return lines;
}

export function extractContours(grid, { interval, minLevel, maxLevel } = {}) {
  const st = computeStats(grid);
  let step = Number(interval);
  if (!(step > 0)) step = niceInterval(st.max - st.min);
  const lo = Number.isFinite(minLevel) ? minLevel : st.min;
  const hi = Number.isFinite(maxLevel) ? maxLevel : st.max;
  const start = Math.ceil(lo / step) * step;
  const levels = [];
  for (let lv = start; lv <= hi + step * 1e-6; lv += step) {
    if (lv > lo + step * 1e-6 && lv < hi - step * 1e-6) levels.push(Number(lv.toFixed(6)));
    if (levels.length > 80) throw new Error('等值线数量过多，请增大等值距');
  }
  const features = [];
  let totalLines = 0, totalLen = 0;
  levels.forEach((lv, idx) => {
    const lines = marchingSquares(grid.data, grid.width, grid.height, lv);
    const coords = [];
    for (const line of lines) {
      const lnglats = line.map(([c, r]) => gridToLngLat(grid, c, r).map((v) => Number(v.toFixed(6))));
      if (lnglats.length < 2) continue;
      coords.push(lnglats);
      totalLines++;
      for (let i = 1; i < lnglats.length; i++) {
        totalLen += haversineMeters(lnglats[i - 1][0], lnglats[i - 1][1], lnglats[i][0], lnglats[i][1]);
      }
    }
    if (coords.length) {
      features.push({
        type: 'Feature',
        properties: { elevation: lv, label: `${trimNum(lv)}${grid.unit ? ' ' + grid.unit : ''}`, idx },
        geometry: { type: 'MultiLineString', coordinates: coords },
      });
    }
  });
  return {
    geojson: { type: 'FeatureCollection', features },
    interval: step, levels: levels.length, lines: totalLines, lengthKm: totalLen / 1000,
  };
}

// ---------------------------------------------------------------------------
// Profile sampling
// ---------------------------------------------------------------------------
export function profileRaster(grid, lnglats, samples) {
  if (!lnglats || lnglats.length < 2) throw new Error('剖面线至少需要两个节点');
  const cum = [0];
  for (let i = 1; i < lnglats.length; i++) {
    cum.push(cum[i - 1] + haversineMeters(lnglats[i - 1][0], lnglats[i - 1][1], lnglats[i][0], lnglats[i][1]));
  }
  const totalM = cum[cum.length - 1];
  const n = Math.max(60, Math.min(320, samples || Math.round(totalM / 40)));
  const points = [];
  let seg = 0;
  for (let i = 0; i < n; i++) {
    const d = (i / (n - 1)) * totalM;
    while (seg < cum.length - 2 && cum[seg + 1] < d) seg++;
    const segLen = cum[seg + 1] - cum[seg] || 1;
    const t = Math.max(0, Math.min(1, (d - cum[seg]) / segLen));
    const lng = lnglats[seg][0] + (lnglats[seg + 1][0] - lnglats[seg][0]) * t;
    const lat = lnglats[seg][1] + (lnglats[seg + 1][1] - lnglats[seg][1]) * t;
    const v = sampleBilinear(grid, lng, lat);
    points.push({ d: d / 1000, lng, lat, v: Number.isFinite(v) ? v : null });
  }
  const valid = points.filter((p) => p.v != null);
  if (!valid.length) throw new Error('剖面线没有经过有效栅格区域');
  let min = Infinity, max = -Infinity, sum = 0, climb = 0, drop = 0;
  valid.forEach((p, i) => {
    if (p.v < min) min = p.v;
    if (p.v > max) max = p.v;
    sum += p.v;
    if (i > 0) {
      const dv = p.v - valid[i - 1].v;
      if (dv > 0) climb += dv; else drop -= dv;
    }
  });
  return {
    points, totalKm: totalM / 1000, min, max, mean: sum / valid.length,
    start: valid[0].v, end: valid[valid.length - 1].v, climb, drop,
    minPoint: valid.reduce((a, b) => (b.v < a.v ? b : a)),
    maxPoint: valid.reduce((a, b) => (b.v > a.v ? b : a)),
  };
}

// ---------------------------------------------------------------------------
// Zonal statistics
// ---------------------------------------------------------------------------
export function zonalStats(grid, polygonFC) {
  const { dxM, dyM, cellAreaKm2 } = cellSizes(grid);
  const [w, s, e, n] = grid.bounds;
  const W = grid.width, H = grid.height;
  const rows = [];
  const features = [];
  (polygonFC.features || []).forEach((feat, fi) => {
    if (!['Polygon', 'MultiPolygon'].includes(feat.geometry?.type)) return;
    const [bw, bs, be, bn] = geometryBBox(feat.geometry);
    const cMin = Math.max(0, Math.ceil(((bw - w) / (e - w)) * W - 0.5));
    const cMax = Math.min(W - 1, Math.floor(((be - w) / (e - w)) * W - 0.5));
    const rMin = Math.max(0, Math.ceil(((n - bn) / (n - s)) * H - 0.5));
    const rMax = Math.min(H - 1, Math.floor(((n - bs) / (n - s)) * H - 0.5));
    let count = 0, sum = 0, sumSq = 0, min = Infinity, max = -Infinity;
    for (let r = rMin; r <= rMax; r++) {
      for (let c = cMin; c <= cMax; c++) {
        const lng = w + ((c + 0.5) / W) * (e - w);
        const lat = n - ((r + 0.5) / H) * (n - s);
        if (!pointInGeometry(lng, lat, feat.geometry)) continue;
        const v = grid.data[r * W + c];
        if (!Number.isFinite(v)) continue;
        count++; sum += v; sumSq += v * v;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    const name = feat.properties?.name || feat.properties?.zone || `区域 ${fi + 1}`;
    const mean = count ? sum / count : null;
    const std = count ? Math.sqrt(Math.max(0, sumSq / count - mean * mean)) : null;
    const row = {
      name, count, mean, min: count ? min : null, max: count ? max : null, std,
      sum: count ? sum : null, area_km2: count * cellAreaKm2,
    };
    rows.push(row);
    const props = {
      ...feat.properties,
      zone_name: name,
      stat_count: count,
      stat_mean: mean,
      stat_min: row.min,
      stat_max: row.max,
      stat_std: std,
      stat_sum: row.sum,
      stat_area_km2: Number((count * cellAreaKm2).toFixed(4)),
    };
    features.push({ ...feat, properties: props });
  });
  return { rows, geojson: { type: 'FeatureCollection', features } };
}

// ---------------------------------------------------------------------------
// Clip raster by polygon
// ---------------------------------------------------------------------------
export function clipRaster(grid, polygonFeature) {
  const geom = polygonFeature.geometry || polygonFeature;
  const [w, s, e, n] = grid.bounds;
  const W = grid.width, H = grid.height;
  const out = new Float32Array(W * H).fill(NaN);
  const [bw, bs, be, bn] = geometryBBox(geom);
  const cMin = Math.max(0, Math.ceil(((bw - w) / (e - w)) * W - 0.5));
  const cMax = Math.min(W - 1, Math.floor(((be - w) / (e - w)) * W - 0.5));
  const rMin = Math.max(0, Math.ceil(((n - bn) / (n - s)) * H - 0.5));
  const rMax = Math.min(H - 1, Math.floor(((n - bs) / (n - s)) * H - 0.5));
  let count = 0;
  for (let r = rMin; r <= rMax; r++) {
    for (let c = cMin; c <= cMax; c++) {
      const lng = w + ((c + 0.5) / W) * (e - w);
      const lat = n - ((r + 0.5) / H) * (n - s);
      if (!pointInGeometry(lng, lat, geom)) continue;
      const v = grid.data[r * W + c];
      if (!Number.isFinite(v)) continue;
      out[r * W + c] = v;
      count++;
    }
  }
  if (!count) throw new Error('裁剪范围内没有有效栅格像元');
  return { grid: { ...grid, data: out }, count };
}

// ---------------------------------------------------------------------------
// Viewshed analysis (line of sight over DEM)
// ---------------------------------------------------------------------------
export function viewshedAnalysis(grid, observer, { radiusM = 4000, observerHeight = 1.6, targetHeight = 0 } = {}) {
  const { col: c0, row: r0 } = lngLatToColRow(grid, observer.lng, observer.lat);
  if (c0 < 0 || c0 > grid.width - 1 || r0 < 0 || r0 > grid.height - 1) {
    throw new Error('观察点不在当前 DEM 栅格范围内，请将观察点放在地形图范围内');
  }
  const { dxM, dyM, cellAreaKm2 } = cellSizes(grid);
  const W = grid.width, H = grid.height;
  const baseObs = sampleGridAt(grid, c0, r0);
  if (!Number.isFinite(baseObs)) throw new Error('观察点所在位置为无效高程');
  const obsElev = baseObs + observerHeight;
  const out = new Float32Array(W * H).fill(NaN);
  const rMaxC = Math.ceil(radiusM / dxM) + 1;
  const rMaxR = Math.ceil(radiusM / dyM) + 1;
  const cLo = Math.max(0, Math.floor(c0) - rMaxC), cHi = Math.min(W - 1, Math.ceil(c0) + rMaxC);
  const rLo = Math.max(0, Math.floor(r0) - rMaxR), rHi = Math.min(H - 1, Math.ceil(r0) + rMaxR);
  let visible = 0, hidden = 0;
  for (let r = rLo; r <= rHi; r++) {
    for (let c = cLo; c <= cHi; c++) {
      const dx = (c - c0) * dxM, dy = (r - r0) * dyM;
      const dist = Math.hypot(dx, dy);
      if (dist > radiusM) continue;
      const tgtBase = grid.data[r * W + c];
      if (!Number.isFinite(tgtBase)) continue;
      if (dist < Math.min(dxM, dyM) * 0.4) { out[r * W + c] = 1; visible++; continue; }
      const tgtElev = tgtBase + targetHeight;
      const steps = Math.max(10, Math.ceil((dist / Math.min(dxM, dyM)) * 2));
      let blocked = false;
      for (let k = 1; k < steps; k++) {
        const t = k / steps;
        const sc = c0 + (c - c0) * t;
        const sr = r0 + (r - r0) * t;
        const terrain = sampleGridAt(grid, sc, sr);
        if (!Number.isFinite(terrain)) continue;
        const lineElev = obsElev + (tgtElev - obsElev) * t;
        if (terrain > lineElev + 0.05) { blocked = true; break; }
      }
      out[r * W + c] = blocked ? 0 : 1;
      if (blocked) hidden++; else visible++;
    }
  }
  const total = visible + hidden;
  return {
    grid: { ...grid, data: out },
    visibleCells: visible,
    hiddenCells: hidden,
    visibleAreaKm2: visible * cellAreaKm2,
    hiddenAreaKm2: hidden * cellAreaKm2,
    totalAreaKm2: total * cellAreaKm2,
    visiblePct: total ? (visible / total) * 100 : 0,
    observerElevation: baseObs,
  };
}

// ---------------------------------------------------------------------------
// Resampling helper for large uploaded rasters
// ---------------------------------------------------------------------------
export function resampleGrid(src, maxSize = 512) {
  const { width: W, height: H } = src;
  const scale = Math.min(1, maxSize / Math.max(W, H));
  if (scale >= 1) return src;
  const nW = Math.max(2, Math.round(W * scale));
  const nH = Math.max(2, Math.round(H * scale));
  const out = new Float32Array(nW * nH);
  for (let r = 0; r < nH; r++) {
    for (let c = 0; c < nW; c++) {
      const sc = (c / (nW - 1)) * (W - 1);
      const sr = (r / (nH - 1)) * (H - 1);
      out[r * nW + c] = sampleGridAt(src, sc, sr);
    }
  }
  return { ...src, width: nW, height: nH, data: out };
}

export { sampleRamp };

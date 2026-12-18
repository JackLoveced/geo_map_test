// Vector spatial analysis built on Turf.js. All functions are pure: they take
// layer-like objects ({ geojson, name }) and return a result object.

import {
  area, buffer, union, intersect, difference, dissolve, booleanPointInPolygon,
  lineSplit, featureCollection, point, bbox, centerOfMass,
} from '@turf/turf';
import { sampleRamp, rgbToHex } from './colormaps.js';
import { geometryAreaM2, geometryLengthM, featureGeometryKind, formatNumber } from './geo.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const fcOf = (features) => ({ type: 'FeatureCollection', features });

function polygonFeatures(features) {
  return features.filter((f) => ['Polygon', 'MultiPolygon'].includes(f.geometry?.type));
}
function nonEmpty(features) {
  return features.filter((f) => f && f.geometry);
}

function safeUnion(features) {
  const polys = polygonFeatures(features);
  if (!polys.length) return null;
  if (polys.length === 1) return clone(polys[0]);
  try {
    return union(featureCollection(polys.map(clone)));
  } catch (e) {
    // Try incremental union if batch union fails on a tricky topology.
    let acc = clone(polys[0]);
    for (let i = 1; i < polys.length; i++) {
      try { acc = union(featureCollection([acc, clone(polys[i])])); } catch { /* skip invalid */ }
    }
    return acc;
  }
}

export function layerName(layer) {
  return layer?.name || '图层';
}

function resultSummary(geojson, extra = {}) {
  const feats = geojson.features || [];
  const areaKm2 = feats.reduce((s, f) => s + (['Polygon', 'MultiPolygon'].includes(f.geometry?.type) ? geometryAreaM2(f.geometry) / 1e6 : 0), 0);
  const lengthKm = feats.reduce((s, f) => s + (['LineString', 'MultiLineString'].includes(f.geometry?.type) ? geometryLengthM(f.geometry) / 1000 : 0), 0);
  return { featureCount: feats.length, areaKm2, lengthKm, ...extra };
}

// ---------------------------------------------------------------------------
// 1. Buffer
// ---------------------------------------------------------------------------
export function bufferAnalysis(layer, { distance = 1, unit = 'km', dissolve: merge = false } = {}) {
  const dist = Number(distance);
  if (!(dist > 0)) throw new Error('缓冲距离必须大于 0');
  const feats = nonEmpty(layer.geojson.features);
  if (!feats.length) throw new Error('目标图层没有可分析的要素');
  const meters = unit === 'km' ? dist * 1000 : dist;
  const opts = { units: unit === 'km' ? 'kilometers' : 'meters', steps: 16 };
  const buffered = [];
  for (const f of feats) {
    try {
      const b = buffer(clone(f), dist, opts);
      if (!b) continue;
      b.properties = { ...(f.properties || {}), buffer_m: Math.round(meters) };
      buffered.push(b);
    } catch {
      // ignore invalid geometry
    }
  }
  if (!buffered.length) throw new Error('缓冲分析失败：请检查输入要素几何是否有效');
  let out;
  if (merge) {
    const merged = safeUnion(buffered);
    merged.properties = { name: `缓冲区 · ${formatNumber(dist, 2)} ${unit}（融合）`, buffer_m: Math.round(meters), merged: true };
    out = fcOf([merged]);
  } else {
    out = fcOf(buffered);
  }
  return {
    geojson: out,
    title: `缓冲区 · ${formatNumber(dist, 2)} ${unit}${merge ? '（融合）' : ''}`,
    summary: resultSummary(out, { distanceLabel: `${formatNumber(dist, 2)} ${unit}` }),
  };
}

// ---------------------------------------------------------------------------
// 2. Clip (polygon mask)
// ---------------------------------------------------------------------------
function midpointOfCoords(coords) {
  const mid = coords[Math.floor(coords.length / 2)];
  return mid || coords[0];
}

function clipLinePart(coords, mask) {
  const line = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } };
  let split = null;
  try { split = lineSplit(line, mask); } catch { split = null; }
  const parts = split?.features || [];
  if (!parts.length) {
    return booleanPointInPolygon(point(midpointOfCoords(coords)), mask) ? [coords] : [];
  }
  return parts
    .filter((p) => booleanPointInPolygon(point(midpointOfCoords(p.geometry.coordinates)), mask))
    .map((p) => p.geometry.coordinates);
}

export function clipAnalysis(layer, maskLayer) {
  const feats = nonEmpty(layer.geojson.features);
  const maskPolys = polygonFeatures(nonEmpty(maskLayer.geojson.features));
  if (!feats.length) throw new Error('输入图层没有可分析的要素');
  if (!maskPolys.length) throw new Error('裁剪掩膜图层需要包含面要素');
  const mask = safeUnion(maskPolys);
  const out = [];
  for (const f of feats) {
    const t = f.geometry.type;
    const props = { ...(f.properties || {}), _op: 'clip' };
    if (t === 'Polygon' || t === 'MultiPolygon') {
      try {
        const g = intersect(featureCollection([clone(f), clone(mask)]));
        if (g) { g.properties = props; out.push(g); }
      } catch { /* degenerate intersection */ }
    } else if (t === 'Point') {
      if (booleanPointInPolygon(point(f.geometry.coordinates), mask)) out.push({ ...clone(f), properties: props });
    } else if (t === 'MultiPoint') {
      const coords = f.geometry.coordinates.filter((c) => booleanPointInPolygon(point(c), mask));
      if (coords.length) out.push({ type: 'Feature', properties: props, geometry: { type: 'MultiPoint', coordinates: coords } });
    } else if (t === 'LineString') {
      clipLinePart(f.geometry.coordinates, mask).forEach((coords) => {
        out.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords } });
      });
    } else if (t === 'MultiLineString') {
      f.geometry.coordinates.forEach((coords) => {
        clipLinePart(coords, mask).forEach((part) => {
          out.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: part } });
        });
      });
    }
  }
  if (!out.length) throw new Error('裁剪结果为空：输入要素与掩膜区域没有重叠');
  const geojson = fcOf(out);
  return { geojson, title: `裁剪结果 · ${layerName(layer)}`, summary: resultSummary(geojson, { inputName: layerName(layer), maskName: layerName(maskLayer) }) };
}

// ---------------------------------------------------------------------------
// 3. Intersect
// ---------------------------------------------------------------------------
function bboxOverlap(a, b) {
  return !(a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]);
}

export function intersectAnalysis(layerA, layerB) {
  const A = polygonFeatures(nonEmpty(layerA.geojson.features));
  const B = polygonFeatures(nonEmpty(layerB.geojson.features));
  if (!A.length || !B.length) throw new Error('相交分析需要两个包含面要素的图层');
  const out = [];
  for (const a of A) {
    let ba;
    try { ba = bbox(a); } catch { continue; }
    for (const b of B) {
      let bb;
      try { bb = bbox(b); } catch { continue; }
      if (!bboxOverlap(ba, bb)) continue;
      try {
        const g = intersect(featureCollection([clone(a), clone(b)]));
        if (!g) continue;
        const aName = a.properties?.name || layerName(layerA);
        const bName = b.properties?.name || layerName(layerB);
        g.properties = { ...(a.properties || {}), ...(b.properties || {}), name: `${aName} ∩ ${bName}`, a_name: aName, b_name: bName };
        out.push(g);
      } catch { /* no overlap / invalid */ }
    }
  }
  if (!out.length) throw new Error('两个图层没有相交区域');
  const geojson = fcOf(out);
  return { geojson, title: `${layerName(layerA)} ∩ ${layerName(layerB)}`, summary: resultSummary(geojson, { aName: layerName(layerA), bName: layerName(layerB) }) };
}

// ---------------------------------------------------------------------------
// 4. Erase (difference)
// ---------------------------------------------------------------------------
export function eraseAnalysis(layer, eraseLayer) {
  const feats = polygonFeatures(nonEmpty(layer.geojson.features));
  const erasePolys = polygonFeatures(nonEmpty(eraseLayer.geojson.features));
  if (!feats.length) throw new Error('输入图层需要包含面要素');
  if (!erasePolys.length) throw new Error('擦除图层需要包含面要素');
  const eraser = safeUnion(erasePolys);
  const out = [];
  for (const f of feats) {
    try {
      const g = difference(featureCollection([clone(f), clone(eraser)]));
      if (g) { g.properties = { ...(f.properties || {}) }; out.push(g); }
    } catch { /* skip */ }
  }
  if (!out.length) throw new Error('擦除结果为空：输入要素可能已被完全擦除');
  const geojson = fcOf(out);
  return { geojson, title: `${layerName(layer)} − ${layerName(eraseLayer)}`, summary: resultSummary(geojson, { aName: layerName(layer), bName: layerName(eraseLayer) }) };
}

// ---------------------------------------------------------------------------
// 5. Dissolve
// ---------------------------------------------------------------------------
export function dissolveAnalysis(layer, field = '') {
  const feats = polygonFeatures(nonEmpty(layer.geojson.features));
  if (!feats.length) throw new Error('融合分析需要包含面要素的图层');
  const counts = new Map();
  feats.forEach((f) => {
    const key = field ? String(f.properties?.[field] ?? '未分类') : '__all__';
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  let res;
  try {
    res = field ? dissolve(featureCollection(feats.map(clone)), { propertyName: field }) : dissolve(featureCollection(feats.map(clone)));
  } catch (e) {
    throw new Error(`融合失败：${e.message}`);
  }
  res.features.forEach((f) => {
    const key = field ? String(f.properties?.[field] ?? '未分类') : '__all__';
    f.properties = { ...(f.properties || {}), group_count: counts.get(key) || 0 };
    if (!field) f.properties.name = `${layerName(layer)}（全部融合）`;
  });
  return {
    geojson: res,
    title: `融合结果 · ${layerName(layer)}${field ? `（按 ${field}）` : '（全部）'}`,
    summary: resultSummary(res, { groups: res.features.length }),
  };
}

// ---------------------------------------------------------------------------
// 6. Spatial statistics: points inside polygons
// ---------------------------------------------------------------------------
export function applyChoropleth(geojson, field, ramp = 'ylgnbu', classCount = 5) {
  const feats = geojson.features || [];
  const vals = feats.map((f) => f.properties?.[field]).filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!vals.length) return { geojson, legend: null, domain: null };
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || 1;
  const colors = Array.from({ length: classCount }, (_, i) => {
    const rgb = sampleRamp(ramp, (i + 0.5) / classCount);
    return rgbToHex(rgb[0], rgb[1], rgb[2]);
  });
  const labels = Array.from({ length: classCount }, (_, i) => {
    const lo = min + (span * i) / classCount;
    const hi = min + (span * (i + 1)) / classCount;
    return `${formatNumber(lo, 1)} – ${formatNumber(hi, 1)}`;
  });
  feats.forEach((f) => {
    const v = f.properties?.[field];
    if (typeof v !== 'number' || !Number.isFinite(v)) { f.properties._fill = '#CBD5E1'; return; }
    let idx = Math.floor(((v - min) / span) * classCount);
    if (idx >= classCount) idx = classCount - 1;
    if (idx < 0) idx = 0;
    f.properties._fill = colors[idx];
  });
  return { geojson, legend: { type: 'classes', classes: colors.map((c, i) => ({ color: c, label: labels[i] })) }, domain: [min, max], colors, labels };
}

export function spatialStats(pointsLayer, polygonLayer, field = '') {
  const pts = nonEmpty(pointsLayer.geojson.features).filter((f) => f.geometry?.type === 'Point' || f.geometry?.type === 'MultiPoint');
  const polys = polygonFeatures(nonEmpty(polygonLayer.geojson.features));
  if (!pts.length) throw new Error('点图层没有可统计的点要素');
  if (!polys.length) throw new Error('面图层没有可统计的面要素');
  const flatPts = [];
  pts.forEach((f) => {
    if (f.geometry.type === 'Point') flatPts.push({ coord: f.geometry.coordinates, props: f.properties || {} });
    else f.geometry.coordinates.forEach((c) => flatPts.push({ coord: c, props: f.properties || {} }));
  });
  const rows = [];
  const outFeatures = [];
  polys.forEach((poly, idx) => {
    let bb;
    try { bb = bbox(poly); } catch { return; }
    const inside = flatPts.filter(({ coord }) => {
      if (coord[0] < bb[0] || coord[0] > bb[2] || coord[1] < bb[1] || coord[1] > bb[3]) return false;
      return booleanPointInPolygon(point(coord), poly);
    });
    const name = poly.properties?.name || poly.properties?.zone || `区域 ${idx + 1}`;
    const nums = field ? inside.map((p) => p.props[field]).filter((v) => typeof v === 'number' && Number.isFinite(v)) : [];
    const count = inside.length;
    const valCount = field ? nums.length : count;
    const sum = field ? nums.reduce((s, v) => s + v, 0) : count;
    const mean = valCount ? sum / valCount : null;
    let min = null, max = null, std = null;
    if (field && nums.length) {
      min = Math.min(...nums); max = Math.max(...nums);
      std = Math.sqrt(Math.max(0, nums.reduce((s, v) => s + (v - mean) ** 2, 0) / nums.length));
    } else if (!field && count) {
      min = count; max = count; std = 0;
    }
    rows.push({ name, count, valid: valCount, mean, sum: valCount ? sum : null, min, max, std, area_km2: geometryAreaM2(poly.geometry) / 1e6 });
    outFeatures.push({
      ...clone(poly),
      properties: {
        ...(poly.properties || {}),
        zone_name: name,
        stat_count: count,
        stat_mean: mean,
        stat_min: min,
        stat_max: max,
        stat_std: std,
        stat_sum: valCount ? sum : null,
        stat_area_km2: Number((geometryAreaM2(poly.geometry) / 1e6).toFixed(3)),
      },
    });
  });
  if (!rows.length) throw new Error('空间统计失败：面图层几何无效');
  const geo = fcOf(outFeatures);
  const statField = field ? 'stat_mean' : 'stat_count';
  const choro = applyChoropleth(geo, statField, 'ylgnbu', 5);
  const totalPts = rows.reduce((s, r) => s + r.count, 0);
  return {
    geojson: choro.geojson,
    rows,
    field: statField,
    fieldLabel: field || '点数量',
    legend: choro.legend,
    title: `空间统计 · ${layerName(pointsLayer)} × ${layerName(polygonLayer)}`,
    summary: { featureCount: rows.length, totalPoints: totalPts, insidePoints: rows.filter((r) => r.count > 0).length },
  };
}

export function featureCenter(feature) {
  try { return centerOfMass(feature).geometry.coordinates; } catch { return null; }
}

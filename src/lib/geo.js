// Formatting, geometry utilities and popup rendering helpers.

import { area as turfArea, length as turfLength } from '@turf/turf';

const R = 6371008.8;
const DEG = Math.PI / 180;

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function haversineMeters(lng1, lat1, lng2, lat2) {
  const dLat = (lat2 - lat1) * DEG;
  const dLng = (lng2 - lng1) * DEG;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function lineLengthM(coords) {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineMeters(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
  }
  return total;
}

export function polygonAreaM2(ring) {
  if (!ring || ring.length < 3) return 0;
  const closed = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring : [...ring, ring[0]];
  try {
    return turfArea({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [closed] } });
  } catch {
    return 0;
  }
}

export function formatNumber(v, digits = 2) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  if (Math.abs(n) >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: digits });
  return String(Number(n.toFixed(digits)));
}

export function formatLength(m) {
  if (m == null || !Number.isFinite(m)) return '—';
  if (m < 1000) return `${m.toFixed(m < 100 ? 1 : 0)} m`;
  return `${(m / 1000).toFixed(2)} km`;
}

export function formatArea(m2) {
  if (m2 == null || !Number.isFinite(m2)) return '—';
  if (m2 < 10000) return `${m2.toFixed(0)} m²`;
  if (m2 < 1e6) return `${(m2 / 1e4).toFixed(2)} ha`;
  return `${(m2 / 1e6).toFixed(2)} km²`;
}

export function formatAreaKm2(km2) {
  if (km2 == null || !Number.isFinite(km2)) return '—';
  if (km2 < 1) return `${(km2 * 100).toFixed(1)} ha`;
  return `${km2.toFixed(2)} km²`;
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function typeLabel(type) {
  return {
    Point: '点要素', MultiPoint: '多点', LineString: '折线', MultiLineString: '多线',
    Polygon: '面要素', MultiPolygon: '多面', GeometryCollection: '几何集合',
  }[type] || type || '要素';
}

export function featureTypeShort(type) {
  if (type === 'Point' || type === 'MultiPoint') return '点';
  if (type === 'LineString' || type === 'MultiLineString') return '线';
  return '面';
}

export function featureGeometryKind(feature) {
  const t = feature?.geometry?.type || '';
  if (t === 'Point' || t === 'MultiPoint') return 'point';
  if (t === 'LineString' || t === 'MultiLineString') return 'line';
  if (t === 'Polygon' || t === 'MultiPolygon') return 'polygon';
  return 'other';
}

export function geometryLengthM(geom) {
  if (!geom) return 0;
  if (geom.type === 'LineString') return lineLengthM(geom.coordinates);
  if (geom.type === 'MultiLineString') return geom.coordinates.reduce((s, c) => s + lineLengthM(c), 0);
  return 0;
}

export function geometryAreaM2(geom) {
  if (!geom) return 0;
  if (geom.type === 'Polygon') return geom.coordinates.reduce((s, ring, i) => s + (i === 0 ? 1 : -1) * polygonAreaM2(ring), 0);
  if (geom.type === 'MultiPolygon') {
    return geom.coordinates.reduce((s, poly) => s + poly.reduce((ss, ring, i) => ss + (i === 0 ? 1 : -1) * polygonAreaM2(ring), 0), 0);
  }
  return 0;
}

export function geometryPerimeterM(geom) {
  if (!geom) return 0;
  if (geom.type === 'Polygon') return geom.coordinates.reduce((s, r) => s + lineLengthM(r), 0);
  if (geom.type === 'MultiPolygon') return geom.coordinates.reduce((s, p) => s + p.reduce((ss, r) => ss + lineLengthM(r), 0), 0);
  return 0;
}

export function featureMetrics(feature) {
  const kind = featureGeometryKind(feature);
  if (kind === 'line') return formatLength(geometryLengthM(feature.geometry));
  if (kind === 'polygon') return formatArea(geometryAreaM2(feature.geometry));
  return '';
}

// ---------------------------------------------------------------------------
// Geodesic circle polygon (used by the circle drawing tool)
// ---------------------------------------------------------------------------
export function destinationPoint(lat, lng, bearingDeg, distM) {
  const br = bearingDeg * DEG;
  const lat1 = lat * DEG, lng1 = lng * DEG;
  const d = distM / R;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(br));
  const lng2 = lng1 + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [lng2 / DEG, lat2 / DEG];
}

export function circlePolygon(center, radiusM, steps = 72) {
  const ring = [];
  for (let i = 0; i < steps; i++) {
    ring.push(destinationPoint(center.lat, center.lng, (360 * i) / steps, radiusM).map((v) => Number(v.toFixed(6))));
  }
  ring.push(ring[0]);
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}

// ---------------------------------------------------------------------------
// Popup content
// ---------------------------------------------------------------------------
const FIELD_LABELS = {
  name: '名称', id: '编号', code: '编码', type: '类型', zone: '所属分区', zone_type: '分区类型',
  landuse: '土地利用', elevation: '高程', ndvi: 'NDVI', soc: '土壤有机碳', depth: '采样深度',
  zone_name: '统计单元', stat_count: '像元数', stat_mean: '均值', stat_min: '最小值', stat_max: '最大值',
  stat_std: '标准差', stat_sum: '累计值', stat_area_km2: '面积 (km²)', area_km2: '面积 (km²)',
  layer_name: '数据来源', group_count: '合并要素数', a_name: '图层 A', b_name: '图层 B',
};

const FIELD_UNITS = {
  elevation: 'm', soc: 'g/kg', depth: '', stat_area_km2: 'km²', area_km2: 'km²', ndvi: '',
};

export const LANDUSE_COLORS = {
  林地: '#1F8A5B', 农田: '#E0A12B', 草地: '#7FB53F', 建设用地: '#E26D5A', 水域: '#2E8FD6', 其他: '#64748B',
};

function displayValue(key, value) {
  if (value == null || value === '') return '—';
  if (typeof value === 'number') {
    const digits = Math.abs(value) >= 1000 ? 1 : Math.abs(value) >= 100 ? 1 : 3;
    const s = formatNumber(value, digits);
    return FIELD_UNITS[key] ? `${s} ${FIELD_UNITS[key]}`.trim() : s;
  }
  return String(value);
}

export function featureTitle(feature, fallback = '要素') {
  const p = feature?.properties || {};
  return p.name || p.zone_name || p.label || p.id || fallback;
}

export function buildPopupData(layer, feature) {
  const p = feature.properties || {};
  const geom = feature.geometry || {};
  const kind = layer.style?.kind;
  const accent = layer.style?.color || LANDUSE_COLORS[p.landuse] || '#1463FF';
  const rows = [];
  let title = featureTitle(feature, typeLabel(geom.type));
  let subtitle = '';
  const add = (label, value) => rows.push({ label, value });

  if (kind === 'points') {
    subtitle = `${p.landuse || '采样点'} · ${p.zone || '示范区域'}`;
    add('采样编号', p.id);
    add('所属分区', p.zone);
    add('高程', displayValue('elevation', p.elevation));
    add('NDVI', displayValue('ndvi', p.ndvi));
    add('土壤有机碳 (0–20 cm)', `${displayValue('soc', p.soc)} g/kg`);
    add('土地利用', p.landuse);
    return { title, subtitle, accent: LANDUSE_COLORS[p.landuse] || accent, rows, badge: p.landuse };
  }
  if (kind === 'zones') {
    const isLake = p.type === '水域' || p.code === 'LAKE-01';
    title = p.name || p.zone || '规划单元';
    subtitle = `${p.code || 'ZONE'} · ${p.type || p.zone_type || '规划分区'}`;
    add('分区类型', p.type || p.zone_type || '—');
    add('面积', `${(geometryAreaM2(geom) / 1e6).toFixed(2)} km²`);
    add('边界周长', formatLength(geometryPerimeterM(geom)));
    add('规划说明', isLake ? '洱海湖泊生态保护核心区' : '示范规划单元（演示数据）');
    return { title, subtitle, accent: p.color || accent, rows, badge: p.code };
  }
  if (kind === 'streams') {
    title = p.name || '溪流';
    subtitle = '苍山溪流 · 示意线';
    add('类型', p.type || '溪流');
    add('长度', formatLength(geometryLengthM(geom)));
    add('说明', '由苍山向东汇入洱海（示意）');
    return { title, subtitle, accent: '#2E8FD6', rows };
  }
  if (kind === 'contour') {
    title = `等高线 ${p.label || p.elevation}`;
    subtitle = '等值线提取结果';
    add('高程值', p.label || p.elevation);
    add('线要素', '多段线');
    add('来源', layer.name);
    return { title, subtitle, accent: '#7A4B2A', rows };
  }
  if (kind === 'stats') {
    title = p.zone_name || p.name || '统计单元';
    subtitle = '分区统计结果';
    add('统计单元', p.zone_name || p.name);
    add('像元数', displayValue('stat_count', p.stat_count));
    add('均值', displayValue('stat_mean', p.stat_mean));
    add('最小值', displayValue('stat_min', p.stat_min));
    add('最大值', displayValue('stat_max', p.stat_max));
    add('标准差', displayValue('stat_std', p.stat_std));
    add('面积', displayValue('stat_area_km2', p.stat_area_km2));
    return { title, subtitle, accent: p._fill || layer.style?.color || '#0EA5A4', rows, badge: '统计' };
  }
  if (kind === 'draw') {
    title = p.name || '绘制要素';
    subtitle = `${typeLabel(geom.type)} · 我的绘制`;
    add('类型', typeLabel(geom.type));
    if (featureGeometryKind(feature) === 'line') add('长度', formatLength(geometryLengthM(geom)));
    if (featureGeometryKind(feature) === 'polygon') {
      add('面积', formatArea(geometryAreaM2(geom)));
      add('周长', formatLength(geometryPerimeterM(geom)));
    }
    if (featureGeometryKind(feature) === 'point') {
      const c = geom.coordinates;
      add('经度', Number(c[0]).toFixed(6));
      add('纬度', Number(c[1]).toFixed(6));
    }
    add('创建时间', formatDateTime(p.created_at));
    return { title, subtitle, accent: p.color || layer.style?.color || '#1463FF', rows, badge: '绘制', isDraw: true };
  }
  if (kind === 'result') {
    subtitle = layer.description || '空间分析结果';
    if (p.name) add('名称', p.name);
    if (p.a_name || p.b_name) add('叠加来源', `${p.a_name || '—'} × ${p.b_name || '—'}`);
    if (p.group_count != null) add('合并要素数', p.group_count);
    if (['Polygon', 'MultiPolygon'].includes(geom.type)) add('面积', formatArea(geometryAreaM2(geom)));
    if (['LineString', 'MultiLineString'].includes(geom.type)) add('长度', formatLength(geometryLengthM(geom)));
    if (!rows.length) {
      add('几何类型', typeLabel(geom.type));
      add('所属图层', layer.name);
    }
    return { title, subtitle, accent: layer.style?.color || '#F59E0B', rows };
  }
  // Generic / imported layer
  subtitle = layer.description || typeLabel(geom.type);
  if (['Polygon', 'MultiPolygon'].includes(geom.type)) add('面积', formatArea(geometryAreaM2(geom)));
  if (['LineString', 'MultiLineString'].includes(geom.type)) add('长度', formatLength(geometryLengthM(geom)));
  const skip = new Set(['_fill']);
  Object.entries(p).forEach(([k, v]) => {
    if (skip.has(k) || v == null || typeof v === 'object' || rows.length >= 8) return;
    add(FIELD_LABELS[k] || k, displayValue(k, v));
  });
  return { title, subtitle, accent: layer.style?.color || accent, rows };
}

export function createPopupElement({ data, onDelete, onEdit }) {
  const root = document.createElement('div');
  root.className = 'geo-popup-card';
  const rowsHtml = data.rows
    .map((r) => `<div class="gp-row"><span class="gp-k">${escapeHtml(r.label)}</span><span class="gp-v">${escapeHtml(r.value)}</span></div>`)
    .join('');
  root.innerHTML = `
    <div class="gp-head">
      <span class="gp-dot" style="background:${escapeHtml(data.accent || '#1463FF')}"></span>
      <div class="gp-titles">
        <div class="gp-title">${escapeHtml(data.title)}</div>
        <div class="gp-sub">${escapeHtml(data.subtitle || '')}</div>
      </div>
      ${data.badge ? `<span class="gp-badge">${escapeHtml(data.badge)}</span>` : ''}
    </div>
    <div class="gp-rows">${rowsHtml}</div>
    ${data.isDraw && (onEdit || onDelete) ? `
      <div class="gp-actions">
        ${onEdit ? '<button type="button" class="gp-btn" data-act="edit">编辑节点</button>' : ''}
        ${onDelete ? '<button type="button" class="gp-btn danger" data-act="delete">删除要素</button>' : ''}
      </div>` : ''}
  `;
  if (data.isDraw) {
    root.querySelector('[data-act="delete"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      onDelete?.();
    });
    root.querySelector('[data-act="edit"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      onEdit?.();
    });
  }
  return root;
}

export function countVertices(feature) {
  const g = feature.geometry;
  if (!g) return 0;
  if (g.type === 'Point') return 1;
  if (g.type === 'LineString') return g.coordinates.length;
  if (g.type === 'Polygon') return Math.max(0, g.coordinates[0].length - 1);
  return 0;
}

export function collectGeometryTypes(fc) {
  const kinds = new Set();
  (fc?.features || []).forEach((f) => kinds.add(featureGeometryKind(f)));
  return kinds;
}

export function turfAreaKm2(fc) {
  try {
    return turfArea(fc) / 1e6;
  } catch {
    return 0;
  }
}

export function turfLengthKm(fc) {
  try {
    return turfLength(fc, { units: 'kilometers' });
  } catch {
    return 0;
  }
}

export function downloadText(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

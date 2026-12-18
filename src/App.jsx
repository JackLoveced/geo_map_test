import React, { useEffect, useRef, useState } from 'react';
import { Loader2, AlertTriangle, RefreshCw } from 'lucide-react';
import { bbox as turfBbox } from '@turf/turf';
import MapView from './components/MapView.jsx';
import TopBar from './components/TopBar.jsx';
import Rail, { RAIL_ITEMS } from './components/Rail.jsx';
import RightControls from './components/RightControls.jsx';
import StatusBar from './components/StatusBar.jsx';
import Toasts from './components/Toasts.jsx';
import GuestTip from './components/GuestTip.jsx';
import AuthModal from './components/AuthModal.jsx';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import { BrandMark } from './components/Brand.jsx';
import LayersPanel from './components/Panels/LayersPanel.jsx';
import DrawPanel from './components/Panels/DrawPanel.jsx';
import VectorPanel from './components/Panels/VectorPanel.jsx';
import RasterPanel from './components/Panels/RasterPanel.jsx';
import MeasurePanel from './components/Panels/MeasurePanel.jsx';
import DataPanel from './components/Panels/DataPanel.jsx';
import { api } from './lib/api.js';
import { buildRaster, computeStats, makeGrid, profileRaster, clipRaster } from './lib/raster.js';
import { parseGeoJSONText, parseGeoTIFFFile } from './lib/geotiffImport.js';
import {
  uid, downloadText, featureGeometryKind, formatLength, formatArea,
} from './lib/geo.js';

const DEFAULT_DRAW_STYLE = { color: '#1463FF', opacity: 0.24, weight: 3 };
const RESULT_SOURCES = ['analysis', 'import', 'contour', 'stats'];
const INITIAL_VIEW = { center: { lat: 25.705, lng: 100.155 }, zoom: 11.4 };

function addIds(fc, prefix) {
  return {
    type: 'FeatureCollection',
    features: (fc.features || []).map((f, i) => ({ ...f, id: f.id ?? `${prefix}-${i + 1}`, properties: { ...(f.properties || {}) } })),
  };
}
function normalizeFeatureIds(fc, prefix) {
  return {
    type: 'FeatureCollection',
    features: (fc?.features || []).map((f, i) => ({ ...f, id: f.id ?? `${prefix}_${i + 1}`, properties: { ...(f.properties || {}) } })),
  };
}
function fileStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export default function App() {
  // Data & workspace state
  const [rasters, setRasters] = useState([]);
  const [vectors, setVectors] = useState([]);
  const [places, setPlaces] = useState([]);
  const [dataReady, setDataReady] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [basemap, setBasemap] = useState('amap');
  const [activePanel, setActivePanel] = useState('layers');
  const [activeRasterId, setActiveRasterId] = useState('dem_dali');
  const [drawStyle, setDrawStyle] = useState(DEFAULT_DRAW_STYLE);

  // Tool & selection state
  const [activeTool, setActiveTool] = useState(null);
  const [clearNonce, setClearNonce] = useState(0);
  const [selectedFeature, setSelectedFeature] = useState(null);

  // Raster analysis result state shared with the map
  const [profileResult, setProfileResult] = useState(null);
  const [zonalZones, setZonalZones] = useState([]);
  const [viewshedPoint, setViewshedPoint] = useState(null);
  const [clipResult, setClipResult] = useState(null);
  const [measureResult, setMeasureResult] = useState(null);

  // Map command & info
  const [searchMarker, setSearchMarker] = useState(null);
  const [mapCommand, setMapCommand] = useState(null);
  const [homeNonce, setHomeNonce] = useState(0);
  const [homeBounds, setHomeBounds] = useState(null);
  const [viewInfo, setViewInfo] = useState(INITIAL_VIEW);
  const [locating, setLocating] = useState(false);

  // Auth & cloud
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authReason, setAuthReason] = useState(null);
  const [savedWorkspaces, setSavedWorkspaces] = useState([]);
  const [saving, setSaving] = useState(false);

  // UI feedback
  const [toasts, setToasts] = useState([]);
  const [guestTipDismissed, setGuestTipDismissed] = useState(false);
  const [confirmState, setConfirmState] = useState(null);
  const [importing, setImporting] = useState(false);

  const pendingRef = useRef(null);
  const cursorRef = useRef({ lng: 100.16482, lat: 25.69125 });
  const mapApiRef = useRef(null);

  function toast(message, type = 'info') {
    const id = uid('t');
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3800);
  }

  // -------------------------------------------------------------------------
  // Initial data loading
  // -------------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [demMeta, ndviMeta, demo, placesData, demResp, ndviResp] = await Promise.all([
          fetch('/data/dem.json').then((r) => { if (!r.ok) throw new Error('DEM 元数据缺失'); return r.json(); }),
          fetch('/data/ndvi.json').then((r) => { if (!r.ok) throw new Error('NDVI 元数据缺失'); return r.json(); }),
          fetch('/data/demo_layers.json').then((r) => { if (!r.ok) throw new Error('示范图层缺失'); return r.json(); }),
          fetch('/data/places.json').then((r) => (r.ok ? r.json() : [])).catch(() => []),
          fetch('/data/dem.bin').then((r) => r.arrayBuffer()),
          fetch('/data/ndvi.bin').then((r) => r.arrayBuffer()),
        ]);
        if (cancelled) return;
        const demGrid = makeGrid({ width: demMeta.width, height: demMeta.height, bounds: demMeta.bounds, data: new Float32Array(demResp) });
        const demRaster = buildRaster({
          id: 'dem_dali', name: '苍山洱海 DEM', grid: demGrid,
          render: { type: 'continuous', ramp: 'terrainShade', shade: true, azimuth: 315, altitude: 45 },
          opacity: 0.7, visible: true, source: 'demo', removable: false, unit: 'm',
          description: `真实高程数据重采样 · 约 ${Math.round(demMeta.resolution_m)} m 分辨率 · 覆盖大理苍山与洱海区域（GCJ-02 对齐高德底图）`,
        });
        const ndviGrid = makeGrid({ width: ndviMeta.width, height: ndviMeta.height, bounds: ndviMeta.bounds, data: new Float32Array(ndviResp) });
        const ndviRaster = buildRaster({
          id: 'ndvi_dali', name: '植被指数 NDVI（模拟）', grid: ndviGrid,
          render: { type: 'continuous', ramp: 'ndvi' },
          opacity: 0.74, visible: false, source: 'demo', removable: false, unit: '', simulated: true,
          description: '基于 DEM 生成的模拟 NDVI 数据，仅用于演示栅格计算、重分类与分区统计流程',
        });
        const zonesFc = addIds(demo.zones, 'zone');
        const streamsFc = addIds(demo.streams, 'stream');
        const pointsFc = addIds(demo.points, 'pt');
        const demoVectors = [
          {
            id: 'zones', name: '规划单元', kind: 'vector', source: 'demo', removable: false, visible: true, rev: 1,
            style: { kind: 'zones', color: '#2E8B6E' }, geojson: zonesFc,
            description: '苍山—洱海示范规划分区（演示数据，共 5 个单元），可用于分区统计、裁剪与融合分析',
          },
          {
            id: 'streams', name: '水系（示意）', kind: 'vector', source: 'demo', removable: false, visible: true, rev: 1,
            style: { kind: 'streams', color: '#2E8FD6' }, geojson: streamsFc,
            description: '苍山十八溪中的 5 条代表溪流示意线',
          },
          {
            id: 'points', name: '土壤采样点', kind: 'vector', source: 'demo', removable: false, visible: true, rev: 1,
            style: { kind: 'points', color: '#1F8A5B' }, geojson: pointsFc,
            description: '23 个 0–20 cm 表层土壤采样点（演示数据），含高程、NDVI 与土壤有机碳属性',
          },
          {
            id: 'draw', name: '我的绘制', kind: 'vector', source: 'draw', removable: false, visible: true, rev: 1,
            style: { kind: 'draw', ...DEFAULT_DRAW_STYLE }, geojson: { type: 'FeatureCollection', features: [] },
            description: '用户手绘要素',
          },
        ];
        setRasters([demRaster, ndviRaster]);
        setVectors(demoVectors);
        setPlaces(Array.isArray(placesData) ? placesData : []);
        const [w, s, e, n] = demMeta.bounds;
        setHomeBounds([[s - 0.012, w - 0.008], [n + 0.012, e + 0.008]]);
        setDataReady(true);
      } catch (err) {
        console.error(err);
        if (!cancelled) setLoadError(err.message || '加载失败');
      }
    }
    load();
    return () => { cancelled = true; };
  }, []);

  // -------------------------------------------------------------------------
  // Auth & cloud workspaces
  // -------------------------------------------------------------------------
  useEffect(() => {
    let alive = true;
    api.me()
      .then((d) => { if (alive && d.user) { setUser(d.user); refreshWorkspaces(); } })
      .catch(() => {})
      .finally(() => { if (alive) setAuthChecked(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function refreshWorkspaces() {
    try {
      const d = await api.listWorkspaces();
      setSavedWorkspaces(d.workspaces || []);
    } catch (e) {
      if (e.status === 401) { setUser(null); setSavedWorkspaces([]); }
    }
  }

  function requireAuth(featureName, action) {
    if (user) { action?.(); return true; }
    pendingRef.current = action || null;
    setAuthReason(featureName);
    setAuthOpen(true);
    return false;
  }

  function handleLoginClick(reason = '高级工具') {
    pendingRef.current = null;
    setAuthReason(reason);
    setAuthOpen(true);
  }

  function handleAuthSuccess(u, mode) {
    setUser(u);
    setAuthOpen(false);
    setAuthReason(null);
    toast(mode === 'register' ? `注册成功，欢迎加入山河智图，${u.displayName || u.username}！` : `欢迎回来，${u.displayName || u.username}！高级工具已解锁`, 'success');
    refreshWorkspaces();
    const act = pendingRef.current;
    pendingRef.current = null;
    if (act) setTimeout(() => { try { act(); } catch (e) { console.error(e); } }, 100);
  }

  function resetWorkspaceToPreview() {
    setActiveTool(null);
    setClearNonce((n) => n + 1);
    setSelectedFeature(null);
    setRasters((rs) => rs.filter((r) => r.source === 'demo').map((r) => ({ ...r, visible: r.id === 'dem_dali' })));
    setVectors((vs) => {
      const demo = vs.filter((v) => v.source === 'demo').map((v) => ({ ...v, visible: true }));
      const oldDraw = vs.find((v) => v.id === 'draw');
      const draw = oldDraw
        ? { ...oldDraw, geojson: { type: 'FeatureCollection', features: [] }, style: { kind: 'draw', ...DEFAULT_DRAW_STYLE }, visible: true, rev: oldDraw.rev + 1 }
        : { id: 'draw', name: '我的绘制', kind: 'vector', source: 'draw', removable: false, visible: true, rev: 1, style: { kind: 'draw', ...DEFAULT_DRAW_STYLE }, geojson: { type: 'FeatureCollection', features: [] }, description: '用户手绘要素' };
      return [...demo, draw];
    });
    setDrawStyle(DEFAULT_DRAW_STYLE);
    setActiveRasterId('dem_dali');
    setProfileResult(null);
    setZonalZones([]);
    setViewshedPoint(null);
    setClipResult(null);
    setMeasureResult(null);
    setSearchMarker(null);
    setHomeNonce((n) => n + 1);
  }

  async function handleLogout() {
    try { await api.logout(); } catch { /* ignore */ }
    setUser(null);
    setSavedWorkspaces([]);
    resetWorkspaceToPreview();
    setActivePanel('layers');
    toast('已退出登录，当前为预览模式', 'info');
  }

  // -------------------------------------------------------------------------
  // Panels & tools
  // -------------------------------------------------------------------------
  function handleRailSelect(id) {
    if (activePanel === id) {
      setActivePanel(null);
      if (activeTool) { setActiveTool(null); setClearNonce((n) => n + 1); }
      return;
    }
    const item = RAIL_ITEMS.find((i) => i.id === id);
    if (item?.gated && !user) {
      requireAuth(item.title, () => setActivePanel(id));
      return;
    }
    if (activeTool) { setActiveTool(null); setClearNonce((n) => n + 1); }
    setActivePanel(id);
  }

  function closePanel() {
    setActivePanel(null);
    if (activeTool) { setActiveTool(null); setClearNonce((n) => n + 1); }
  }

  function openDataPanel() {
    if (!user) { requireAuth('数据中心', () => setActivePanel('data')); return; }
    if (activeTool) { setActiveTool(null); setClearNonce((n) => n + 1); }
    setActivePanel('data');
  }

  function startTool(type) {
    if (activeTool?.type === type) { setActiveTool(null); return; }
    setActiveTool({ type, nonce: Date.now() });
  }

  // -------------------------------------------------------------------------
  // Layer operations
  // -------------------------------------------------------------------------
  function selectActiveRaster(id) {
    if (id === activeRasterId) return;
    setActiveRasterId(id);
    setSelectedFeature(null);
    setProfileResult(null);
    setZonalZones([]);
    setViewshedPoint(null);
    setClipResult(null);
    setRasters((rs) => rs.map((r) => (r.id === id ? { ...r, visible: true } : r)));
    if (activeTool) { setActiveTool(null); setClearNonce((n) => n + 1); }
  }

  function setActiveRasterFromLayers(id) {
    if (id !== activeRasterId) {
      selectActiveRaster(id);
      const r = rasters.find((x) => x.id === id);
      if (r) toast(`已设为当前分析栅格：${r.name}`, 'info');
    }
  }

  function toggleRaster(id) {
    setRasters((rs) => rs.map((r) => (r.id === id ? { ...r, visible: !r.visible } : r)));
  }
  function setRasterOpacity(id, opacity) {
    setRasters((rs) => rs.map((r) => (r.id === id ? { ...r, opacity } : r)));
  }
  function toggleVector(id) {
    setVectors((vs) => vs.map((v) => (v.id === id ? { ...v, visible: !v.visible } : v)));
  }

  function addVectorLayer({ title, geojson, source = 'analysis', style = {}, description = '', legend = null, summary = null }) {
    const id = uid('vec');
    const fc = normalizeFeatureIds(geojson, id);
    const layer = {
      id, name: title, kind: 'vector', source, removable: true, visible: true, rev: 1,
      style: { kind: 'result', color: '#F59E0B', fillOpacity: 0.22, weight: 2.2, ...style },
      geojson: fc, description, legend, summary, createdAt: new Date().toISOString(),
    };
    setVectors((vs) => [...vs, layer]);
    return layer;
  }

  function addRasterLayer({ name, grid, render, unit = '', opacity = 0.72, description = '', source = 'analysis' }) {
    const id = uid('ras');
    const layer = buildRaster({ id, name, grid, render, opacity, visible: true, source, removable: true, description, unit });
    setRasters((rs) => [...rs, layer]);
    return layer;
  }

  function handleAddRaster(opts) {
    const layer = addRasterLayer(opts);
    toast(`已生成栅格图层「${layer.name}」`, 'success');
    return layer;
  }

  function handleAddVectorResult(payload) {
    const layer = addVectorLayer(payload);
    toast(`已生成矢量图层「${layer.name}」`, 'success');
    return layer;
  }

  function handleAddContour(out, { interval, rasterName, unit }) {
    return addVectorLayer({
      title: `等高线 · ${rasterName}（${interval}${unit ? ' ' + unit : ''}）`,
      geojson: out.geojson, source: 'contour', style: { kind: 'contour', color: '#7A4B2A' },
      description: `等值距 ${interval}${unit ? ' ' + unit : ''} · 源栅格：${rasterName} · 共 ${out.lines} 条线段 / ${out.levels} 个高程级`,
    });
  }

  function handleAddStatsLayer({ title, geojson, legend, description }) {
    const layer = addVectorLayer({ title, geojson, source: 'stats', style: { kind: 'stats', color: '#0D9488' }, legend, description });
    toast(`已生成分区统计图层「${layer.name}」`, 'success');
    return layer;
  }

  function handleRemoveLayer(id) {
    const ras = rasters.find((r) => r.id === id);
    const vec = vectors.find((v) => v.id === id);
    if (ras?.removable) {
      setRasters((rs) => rs.filter((r) => r.id !== id));
      if (activeRasterId === id) {
        setActiveRasterId('dem_dali');
        setProfileResult(null); setZonalZones([]); setViewshedPoint(null); setClipResult(null);
        if (activeTool) setActiveTool(null);
        setClearNonce((n) => n + 1);
      }
      if (selectedFeature?.layerId === id) setSelectedFeature(null);
      toast(`已移除栅格图层「${ras.name}」`, 'info');
    } else if (vec?.removable) {
      setVectors((vs) => vs.filter((v) => v.id !== id));
      if (selectedFeature?.layerId === id) setSelectedFeature(null);
      if (activeTool && (activeTool.type === 'edit' || activeTool.type === 'profile-line')) { setActiveTool(null); setClearNonce((n) => n + 1); }
      toast(`已移除矢量图层「${vec.name}」`, 'info');
    }
  }

  function fitLayer(layer) {
    if (!layer) return;
    let bounds = null;
    if (layer.kind === 'raster') {
      const [w, s, e, n] = layer.grid.bounds;
      bounds = [[s, w], [n, e]];
    } else {
      const feats = layer.geojson?.features || [];
      if (!feats.length) { toast('图层中没有可定位的要素', 'warning'); return; }
      try {
        const [minX, minY, maxX, maxY] = turfBbox(layer.geojson);
        bounds = [[minY, minX], [maxY, maxX]];
      } catch { toast('无法计算图层范围', 'warning'); return; }
    }
    setMapCommand({ type: 'fitBounds', bounds, nonce: Date.now(), maxZoom: 15.2 });
  }

  function zoomLayerById(id) {
    const l = rasters.find((r) => r.id === id) || vectors.find((v) => v.id === id);
    if (l) fitLayer(l);
  }

  // -------------------------------------------------------------------------
  // Drawing & editing handlers
  // -------------------------------------------------------------------------
  function handleDrawComplete(rawFeature) {
    const draw = vectors.find((v) => v.id === 'draw');
    const existing = draw?.geojson?.features || [];
    const kind = featureGeometryKind(rawFeature);
    const shape = rawFeature.properties?.shape;
    const base = kind === 'point' ? '点' : kind === 'line' ? '折线' : shape === 'rect' ? '矩形' : shape === 'circle' ? '圆' : '多边形';
    const num = existing.filter((f) => f.properties?.base === base).length + 1;
    const fid = uid('f');
    const now = new Date().toISOString();
    const feature = {
      ...rawFeature, id: fid,
      properties: { ...rawFeature.properties, id: fid, name: `${base} ${String(num).padStart(2, '0')}`, base, created_at: now, updated_at: now },
    };
    setVectors((vs) => vs.map((v) => (v.id === 'draw'
      ? { ...v, geojson: { type: 'FeatureCollection', features: [...(v.geojson?.features || []), feature] }, rev: v.rev + 1 }
      : v)));
  }

  function handleEditFeature(layerId, featureId) {
    if (layerId !== 'draw') return;
    setSelectedFeature({ layerId: 'draw', featureId });
    setActiveTool({ type: 'edit', nonce: Date.now() });
  }

  function handleStartEdit() {
    if (activeTool?.type === 'edit') return;
    const draw = vectors.find((v) => v.id === 'draw');
    const feats = draw?.geojson?.features || [];
    if (!feats.length) { toast('还没有可编辑的要素，请先绘制一个要素', 'warning'); return; }
    const sel = selectedFeature?.layerId === 'draw' ? selectedFeature.featureId : null;
    if (!sel || !feats.some((f) => String(f.id) === String(sel))) {
      toast('请先在列表或地图上选择一个手绘要素', 'warning');
      return;
    }
    setActiveTool({ type: 'edit', nonce: Date.now() });
  }

  function handleEditCommit(updated) {
    setVectors((vs) => vs.map((v) => (v.id === 'draw'
      ? { ...v, geojson: { type: 'FeatureCollection', features: (v.geojson?.features || []).map((f) => (String(f.id) === String(updated.id) ? updated : f)) }, rev: v.rev + 1 }
      : v)));
    setSelectedFeature({ layerId: 'draw', featureId: updated.id });
    setActiveTool(null);
    toast('要素节点已更新', 'success');
  }

  function handleDeleteFeature(layerId, featureId) {
    if (layerId !== 'draw') return;
    setVectors((vs) => vs.map((v) => (v.id === 'draw'
      ? { ...v, geojson: { type: 'FeatureCollection', features: (v.geojson?.features || []).filter((f) => String(f.id) !== String(featureId)) }, rev: v.rev + 1 }
      : v)));
    if (String(selectedFeature?.featureId) === String(featureId)) setSelectedFeature(null);
    if (activeTool?.type === 'edit') setActiveTool(null);
    toast('已删除手绘要素', 'info');
  }

  function handleFocusFeature(f) {
    if (activeTool) { setActiveTool(null); setClearNonce((n) => n + 1); }
    setSelectedFeature({ layerId: 'draw', featureId: f.id });
    try {
      const [minX, minY, maxX, maxY] = turfBbox({ type: 'FeatureCollection', features: [f] });
      setMapCommand({ type: 'fitBounds', bounds: [[minY, minX], [maxY, maxX]], nonce: Date.now(), maxZoom: 15.5 });
    } catch { /* ignore */ }
  }

  function handleClearAllDraw() {
    const draw = vectors.find((v) => v.id === 'draw');
    const count = draw?.geojson?.features?.length || 0;
    if (!count) return;
    setConfirmState({
      title: '清空全部手绘要素？',
      message: `将删除「我的绘制」中的 ${count} 个要素，此操作不可撤销。`,
      confirmLabel: '清空全部', danger: true,
      onConfirm: () => {
        setVectors((vs) => vs.map((v) => (v.id === 'draw' ? { ...v, geojson: { type: 'FeatureCollection', features: [] }, rev: v.rev + 1 } : v)));
        setSelectedFeature(null);
        if (activeTool) setActiveTool(null);
        toast('已清空全部手绘要素', 'info');
      },
    });
  }

  function handleDrawStyleChange(patch) {
    const next = { ...drawStyle, ...patch };
    setDrawStyle(next);
    setVectors((vs) => vs.map((v) => (v.id === 'draw'
      ? { ...v, style: { kind: 'draw', color: next.color, fillOpacity: next.opacity, weight: next.weight }, rev: v.rev + 1 }
      : v)));
  }

  function handleExportDraw() {
    const draw = vectors.find((v) => v.id === 'draw');
    if (!draw?.geojson?.features?.length) { toast('还没有可导出的手绘要素', 'warning'); return; }
    downloadText(`shanhe-draw-${fileStamp()}.geojson`, JSON.stringify(draw.geojson, null, 2), 'application/geo+json');
    toast(`已导出 ${draw.geojson.features.length} 个手绘要素`, 'success');
  }

  function handleExportResults() {
    const layers = vectors.filter((v) => RESULT_SOURCES.includes(v.source));
    if (!layers.length) { toast('还没有可导出的分析结果图层', 'warning'); return; }
    const fc = {
      type: 'FeatureCollection',
      features: layers.flatMap((l) => l.geojson.features.map((f) => ({ ...f, properties: { ...(f.properties || {}), _layer: l.name } }))),
    };
    downloadText(`shanhe-results-${fileStamp()}.geojson`, JSON.stringify(fc, null, 2), 'application/geo+json');
    toast(`已导出 ${layers.length} 个结果图层（${fc.features.length} 个要素）`, 'success');
  }

  // -------------------------------------------------------------------------
  // Measurement & map-interaction raster tools
  // -------------------------------------------------------------------------
  function handleStartMeasureTool(type) {
    if (activeTool?.type === type) { clearMeasurement(); return; }
    setMeasureResult(null);
    setActiveTool({ type, nonce: Date.now() });
  }

  function clearMeasurement() {
    setMeasureResult(null);
    setActiveTool(null);
    setClearNonce((n) => n + 1);
  }

  function handleToolComplete(type, payload) {
    if (type === 'measure-distance' || type === 'measure-area') {
      setMeasureResult(payload);
    }
    setActiveTool(null);
  }

  function handleProfileLine(coords) {
    const raster = rasters.find((r) => r.id === activeRasterId) || rasters[0];
    try {
      const res = profileRaster(raster.grid, coords);
      setProfileResult({ ...res, rasterId: raster.id, rasterName: raster.name, unit: raster.unit, lnglats: coords });
      setActiveTool(null);
      toast(`剖面分析完成 · 长度 ${res.totalKm.toFixed(2)} km`, 'success');
    } catch (e) {
      setActiveTool(null);
      setClearNonce((n) => n + 1);
      toast(e.message || '剖面分析失败', 'error');
    }
  }

  function handleZonalAdd(feature) {
    setZonalZones((prev) => {
      const n = prev.length + 1;
      return [...prev, { ...feature, id: `zz_${Date.now()}_${n}`, properties: { ...(feature.properties || {}), name: `统计区域 ${n}` } }];
    });
  }

  function handleClearZonal() {
    setZonalZones([]);
  }

  function handleViewshedPick(latlng) {
    setViewshedPoint(latlng);
    setActiveTool(null);
    toast('已设置观察点，请在「视域分析」中运行计算', 'info');
  }

  function handleClearViewshed() {
    setViewshedPoint(null);
    setActiveTool(null);
  }

  function handleClipDraw(feature) {
    const raster = rasters.find((r) => r.id === activeRasterId) || rasters[0];
    try {
      const res = clipRaster(raster.grid, feature);
      const total = raster.grid.width * raster.grid.height;
      const id = uid('ras');
      const layer = buildRaster({
        id, name: `${raster.name} · 裁剪`, grid: res.grid, render: raster.render, opacity: raster.opacity,
        visible: true, source: 'analysis', removable: true, unit: raster.unit,
        description: `按手绘范围裁剪 · 源栅格：${raster.name} · 有效像元 ${(res.count / total * 100).toFixed(1)}%`,
      });
      setRasters((rs) => [...rs, layer]);
      setClipResult({ ok: true, title: layer.name, count: res.count, total, pct: (res.count / total) * 100, layerId: id, rasterId: raster.id });
      setActiveTool(null);
      toast(`裁剪完成 · 有效像元 ${(res.count / total * 100).toFixed(1)}%`, 'success');
    } catch (e) {
      setActiveTool(null);
      setClearNonce((n) => n + 1);
      toast(e.message || '栅格裁剪失败', 'error');
    }
  }

  // -------------------------------------------------------------------------
  // Search, home, locate
  // -------------------------------------------------------------------------
  function handleSearchSelect(item) {
    const zoom = item.coord ? 14 : item.category?.includes('山脉') || item.category?.includes('湖泊') ? 12.2 : 14.2;
    setSearchMarker({ ...item, zoom, nonce: Date.now() });
    setMapCommand({ type: 'flyTo', lat: item.lat, lng: item.lng, zoom, offsetPanel: true, nonce: Date.now() });
  }
  function handleSearchClear() { setSearchMarker(null); }
  function handleHome() { setHomeNonce((n) => n + 1); }

  function handleLocate() {
    if (!navigator.geolocation) {
      toast('当前浏览器不支持定位，已返回示范区域', 'warning');
      setHomeNonce((n) => n + 1);
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const lng = pos.coords.longitude, lat = pos.coords.latitude;
        setSearchMarker({ coord: true, name: '我的位置', category: '设备定位', desc: '来自浏览器的当前位置（WGS84 坐标，高德底图下可能存在数百米偏移）', lng, lat, zoom: 13.5, nonce: Date.now() });
        setMapCommand({ type: 'flyTo', lat, lng, zoom: 13.5, offsetPanel: true, nonce: Date.now() });
        toast('已定位到当前位置', 'success');
      },
      () => {
        setLocating(false);
        toast('无法获取当前位置，已返回示范区域', 'warning');
        setHomeNonce((n) => n + 1);
      },
      { timeout: 7000, maximumAge: 60000 }
    );
  }

  // -------------------------------------------------------------------------
  // Import
  // -------------------------------------------------------------------------
  async function handleImportFile(file) {
    if (!user) { requireAuth('数据导入', null); return; }
    const lower = (file.name || '').toLowerCase();
    setImporting(true);
    try {
      if (lower.endsWith('.geojson') || lower.endsWith('.json')) {
        const text = await file.text();
        const fc = parseGeoJSONText(text);
        const layer = addVectorLayer({
          title: file.name.replace(/\.(geojson|json)$/i, ''), geojson: fc, source: 'import',
          style: { kind: 'import', color: '#0EA5A4', fillOpacity: 0.2 },
          description: `导入自 ${file.name} · ${fc.features.length} 个要素`,
        });
        toast(`已导入 GeoJSON：${fc.features.length} 个要素`, 'success');
        fitLayer(layer);
      } else if (lower.endsWith('.tif') || lower.endsWith('.tiff')) {
        const parsed = await parseGeoTIFFFile(file);
        const grid = makeGrid({ width: parsed.grid.width, height: parsed.grid.height, bounds: parsed.grid.bounds, data: parsed.grid.data });
        const stats = computeStats(grid);
        const unitLike = stats.min >= 0 && stats.max <= 1;
        const id = uid('ras');
        const layer = buildRaster({
          id, name: file.name.replace(/\.(tif|tiff)$/i, ''), grid,
          render: { type: 'continuous', ramp: unitLike ? 'ndvi' : stats.max - stats.min > 100 ? 'terrainShade' : 'spectral', shade: !unitLike && stats.max - stats.min > 100 },
          opacity: 0.76, visible: true, source: 'upload', removable: true,
          description: `上传自 ${file.name} · EPSG:${parsed.epsg} · 第 1/${parsed.bandCount} 波段 · 值域 ${stats.min.toFixed(2)} ~ ${stats.max.toFixed(2)}${parsed.resampled ? ` · 已重采样至 ${grid.width}×${grid.height}` : ''}`,
          unit: '',
        });
        setRasters((rs) => [...rs, layer]);
        setActiveRasterId(id);
        setSelectedFeature(null);
        setProfileResult(null); setZonalZones([]); setViewshedPoint(null); setClipResult(null);
        if (activeTool) setActiveTool(null);
        setClearNonce((n) => n + 1);
        setActivePanel('raster');
        fitLayer(layer);
        toast(`已导入 GeoTIFF：${grid.width}×${grid.height} 像元，已设为当前分析栅格`, 'success');
      } else {
        toast('不支持的文件类型，请选择 .geojson、.json、.tif 或 .tiff 文件', 'warning');
      }
    } catch (e) {
      console.error(e);
      toast(e.message || '文件导入失败', 'error');
    }
    setImporting(false);
  }

  // -------------------------------------------------------------------------
  // Workspace save / load
  // -------------------------------------------------------------------------
  function buildWorkspacePayload() {
    const draw = vectors.find((v) => v.id === 'draw');
    const resultLayers = vectors.filter((v) => RESULT_SOURCES.includes(v.source)).map((v) => ({
      name: v.name, source: v.source, style: v.style, description: v.description || '', legend: v.legend || null, geojson: v.geojson,
    }));
    return {
      version: 1,
      basemap,
      view: viewInfo,
      drawStyle,
      drawLayer: { geojson: draw?.geojson || { type: 'FeatureCollection', features: [] } },
      resultLayers,
      activeRasterId: rasters.some((r) => r.id === activeRasterId) ? activeRasterId : 'dem_dali',
    };
  }

  async function handleSaveWorkspace(name = '') {
    if (!user) { handleLoginClick('云端工作区'); return false; }
    if (saving) return false;
    setSaving(true);
    try {
      const res = await api.saveWorkspace(name || '', buildWorkspacePayload());
      setSavedWorkspaces((list) => [res.workspace, ...list].slice(0, 20));
      toast(`工作区已保存：${res.workspace.name}`, 'success');
      return true;
    } catch (e) {
      if (e.status === 401) { setUser(null); handleLoginClick('重新登录'); }
      toast(e.message || '保存失败', 'error');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleLoadWorkspace(id) {
    try {
      const res = await api.getWorkspace(id);
      const ws = res.workspace;
      const data = ws.data || {};
      const style = { ...DEFAULT_DRAW_STYLE, ...(data.drawStyle || {}) };
      setActiveTool(null);
      setClearNonce((n) => n + 1);
      setSelectedFeature(null);
      const demoVectors = vectors.filter((v) => v.source === 'demo').map((v) => ({ ...v, visible: true }));
      const oldDraw = vectors.find((v) => v.id === 'draw');
      const newDraw = {
        ...(oldDraw || { id: 'draw', name: '我的绘制', kind: 'vector', source: 'draw', removable: false, description: '用户手绘要素' }),
        geojson: normalizeFeatureIds(data.drawLayer?.geojson || { type: 'FeatureCollection', features: [] }, 'f'),
        style: { kind: 'draw', color: style.color, fillOpacity: style.opacity, weight: style.weight },
        visible: true, rev: (oldDraw?.rev || 0) + 1,
      };
      const loadedResults = (data.resultLayers || []).map((l, i) => ({
        name: l.name || `分析结果 ${i + 1}`, kind: 'vector', source: RESULT_SOURCES.includes(l.source) ? l.source : 'analysis',
        removable: true, visible: true, rev: 1, id: uid('vec'), style: l.style || { kind: 'result', color: '#F59E0B', fillOpacity: 0.22, weight: 2.2 },
        geojson: normalizeFeatureIds(l.geojson, `ws${i}`), description: l.description || '', legend: l.legend || null,
      }));
      setVectors([...demoVectors, newDraw, ...loadedResults]);
      setDrawStyle(style);
      const activeDemo = data.activeRasterId === 'ndvi_dali' ? 'ndvi_dali' : 'dem_dali';
      setRasters((rs) => rs.filter((r) => r.source === 'demo').map((r) => ({ ...r, visible: r.id === activeDemo })));
      setActiveRasterId(activeDemo);
      setBasemap(data.basemap || 'amap');
      setProfileResult(null); setZonalZones([]); setViewshedPoint(null); setClipResult(null); setMeasureResult(null);
      const view = data.view || INITIAL_VIEW;
      setMapCommand({ type: 'setView', lat: view.center?.lat ?? INITIAL_VIEW.center.lat, lng: view.center?.lng ?? INITIAL_VIEW.center.lng, zoom: view.zoom ?? INITIAL_VIEW.zoom, nonce: Date.now() });
      toast(`已加载工作区「${ws.name}」：${newDraw.geojson.features.length} 个手绘要素、${loadedResults.length} 个结果图层`, 'success');
    } catch (e) {
      toast(e.message || '工作区加载失败', 'error');
    }
  }

  function handleDeleteWorkspace(id) {
    const ws = savedWorkspaces.find((w) => w.id === id);
    if (!ws) return;
    setConfirmState({
      title: '删除工作区快照？',
      message: `「${ws.name}」将被永久删除，无法恢复。`,
      confirmLabel: '删除快照', danger: true,
      onConfirm: async () => {
        try {
          await api.deleteWorkspace(id);
          setSavedWorkspaces((list) => list.filter((w) => w.id !== id));
          toast(`已删除工作区「${ws.name}」`, 'info');
        } catch (e) {
          toast(e.message || '删除失败', 'error');
        }
      },
    });
  }

  // -------------------------------------------------------------------------
  // Derived values & render
  // -------------------------------------------------------------------------
  const drawLayer = vectors.find((v) => v.id === 'draw');
  const drawCount = drawLayer?.geojson?.features?.length || 0;
  const resultCount = vectors.filter((v) => RESULT_SOURCES.includes(v.source)).length;
  const guestTipVisible = dataReady && !user && authChecked && !guestTipDismissed && !authOpen;

  function renderPanel() {
    switch (activePanel) {
      case 'layers':
        return (
          <LayersPanel
            basemap={basemap} onBasemapChange={setBasemap} rasters={rasters} vectors={vectors}
            activeRasterId={activeRasterId} onToggleRaster={toggleRaster} onToggleVector={toggleVector}
            onOpacityRaster={setRasterOpacity} onRemoveLayer={handleRemoveLayer} onZoomLayer={fitLayer}
            onSetActiveRaster={setActiveRasterFromLayers} user={user} onLoginClick={() => handleLoginClick('图层与底图')} onClose={closePanel}
          />
        );
      case 'draw':
        return (
          <DrawPanel
            drawLayer={drawLayer} drawStyle={drawStyle} onStyleChange={handleDrawStyleChange} activeTool={activeTool}
            selectedFeature={selectedFeature} onStartTool={startTool} onStartEdit={handleStartEdit}
            onSelectFeature={(layerId, featureId) => setSelectedFeature(layerId ? { layerId, featureId } : null)}
            onFocusFeature={handleFocusFeature} onEditFeature={handleEditFeature} onDeleteFeature={handleDeleteFeature}
            onClearAll={handleClearAllDraw} onExportDraw={handleExportDraw} onClose={closePanel}
          />
        );
      case 'vector':
        return (
          <VectorPanel
            layers={vectors} onAddResult={handleAddVectorResult} onZoomLayer={zoomLayerById} onClose={closePanel}
          />
        );
      case 'raster':
        return (
          <RasterPanel
            rasters={rasters} vectorLayers={vectors} activeRasterId={activeRasterId} onSelectRaster={selectActiveRaster}
            onAddRaster={handleAddRaster} onAddStatsLayer={handleAddStatsLayer} onAddContour={handleAddContour}
            onZoomLayer={zoomLayerById} activeTool={activeTool} onStartTool={startTool} onEndTool={() => setActiveTool(null)}
            onClearTool={() => { setActiveTool(null); setClearNonce((n) => n + 1); }}
            zonalZones={zonalZones} onClearZonal={handleClearZonal} viewshedPoint={viewshedPoint} onClearViewshed={handleClearViewshed}
            profileResult={profileResult} clipResult={clipResult} onClose={closePanel} onToast={toast}
          />
        );
      case 'measure':
        return (
          <MeasurePanel
            activeTool={activeTool} measureResult={measureResult} onStartTool={handleStartMeasureTool}
            onClear={clearMeasurement} onClose={closePanel}
          />
        );
      case 'data':
        return (
          <DataPanel
            user={user} onLoginClick={() => handleLoginClick('云端工作区')} savedWorkspaces={savedWorkspaces}
            onSaveWorkspace={handleSaveWorkspace} onLoadWorkspace={handleLoadWorkspace} onDeleteWorkspace={handleDeleteWorkspace}
            onImportFile={handleImportFile} importing={importing} onExportDraw={handleExportDraw} onExportResults={handleExportResults}
            drawCount={drawCount} resultCount={resultCount} onClose={closePanel}
          />
        );
      default:
        return null;
    }
  }

  return (
    <div className={`app-root ${activePanel ? 'has-panel' : ''}`}>
      <MapView
        rasters={rasters} vectors={vectors} basemap={basemap} activeTool={activeTool} clearNonce={clearNonce}
        selectedFeature={selectedFeature} zonalZones={zonalZones} viewshedPoint={viewshedPoint} searchMarker={searchMarker}
        mapCommand={mapCommand} homeNonce={homeNonce} homeBounds={homeBounds} panelOpen={!!activePanel}
        cursorRef={cursorRef} mapApiRef={mapApiRef} onViewChange={setViewInfo}
        onSelectFeature={(layerId, featureId) => setSelectedFeature(layerId ? { layerId, featureId } : null)}
        onDrawComplete={handleDrawComplete} onEditCommit={handleEditCommit} onToolEnd={() => setActiveTool(null)}
        onToolCancel={() => setActiveTool(null)} onToolComplete={handleToolComplete} onZonalAdd={handleZonalAdd}
        onViewshedPick={handleViewshedPick} onClipDraw={handleClipDraw} onProfileLine={handleProfileLine}
        onEditFeature={handleEditFeature} onDeleteFeature={handleDeleteFeature}
      />

      <TopBar
        user={user} places={places} onSearchSelect={handleSearchSelect} onSearchClear={handleSearchClear}
        searchMarker={searchMarker} onLoginClick={() => handleLoginClick('高级工具')} onLogout={handleLogout}
        onSave={() => handleSaveWorkspace('')} onOpenData={openDataPanel} saving={saving}
      />

      <Rail activePanel={activePanel} onSelect={handleRailSelect} user={user} />

      {activePanel && dataReady && renderPanel()}

      <RightControls
        mapApiRef={mapApiRef} onHome={handleHome} onLocate={handleLocate}
        onOpenLayers={() => { if (activePanel !== 'layers') { if (activeTool) { setActiveTool(null); setClearNonce((n) => n + 1); } setActivePanel('layers'); } }}
        basemap={basemap} locating={locating}
      />

      <StatusBar cursorRef={cursorRef} viewInfo={viewInfo} basemap={basemap} />

      {guestTipVisible && (
        <GuestTip onLogin={() => handleLoginClick('高级工具')} onDismiss={() => setGuestTipDismissed(true)} />
      )}

      <Toasts toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />

      <AuthModal open={authOpen} reason={authReason} onClose={() => { setAuthOpen(false); pendingRef.current = null; }} onSuccess={handleAuthSuccess} />

      <ConfirmDialog
        open={!!confirmState} title={confirmState?.title} message={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel} danger={confirmState?.danger}
        onConfirm={() => { const cb = confirmState?.onConfirm; setConfirmState(null); cb?.(); }}
        onCancel={() => setConfirmState(null)}
      />

      {(!dataReady || loadError) && (
        <div className="app-loading">
          {loadError ? (
            <div className="load-card error">
              <div className="load-icon"><AlertTriangle size={24} /></div>
              <h3>地图数据加载失败</h3>
              <p>{loadError}</p>
              <button type="button" className="btn-primary" onClick={() => window.location.reload()}><RefreshCw size={15} /> 重新加载</button>
            </div>
          ) : (
            <div className="load-card">
              <BrandMark size={48} />
              <h3>山河智图</h3>
              <p><Loader2 size={15} className="spin" /> 正在加载地形与示范数据…</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

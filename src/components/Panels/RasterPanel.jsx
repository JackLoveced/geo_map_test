import React, { useEffect, useMemo, useState } from 'react';
import {
  Mountain, Calculator, Layers2, ChartSpline, ChartLine, ChartColumn, Eye, Scissors, ChevronDown,
  Play, Loader2, CheckCircle2, AlertTriangle, Crosshair, MapPin, Trash2, RefreshCw, Info, Check, X,
  CircleCheck, Sparkles, Rows3,
} from 'lucide-react';
import PanelShell from './PanelShell.jsx';
import { LegendView } from './LayersPanel.jsx';
import ProfileChart from '../ProfileChart.jsx';
import {
  RAMPS, RAMP_OPTIONS, rampCss, legendGradient, formatLegendNumber, sampleRamp, hslToRgb,
} from '../../lib/colormaps.js';
import {
  histogram, niceInterval, terrainAnalysis, runRasterCalc, reclassifyGrid, extractContours,
  zonalStats, viewshedAnalysis,
} from '../../lib/raster.js';
import { compileExpression } from '../../lib/expr.js';
import { applyChoropleth } from '../../lib/analysis.js';
import { featureGeometryKind, formatAreaKm2, formatLength, formatNumber } from '../../lib/geo.js';

const TOOLS = [
  { id: 'terrain', title: '地形分析', desc: '坡度 · 坡向 · 山体阴影（Horn 算法）', icon: Mountain, accent: '#F97316' },
  { id: 'calc', title: '栅格计算器', desc: '用 A、B 栅格与公式构建新栅格', icon: Calculator, accent: '#1463FF' },
  { id: 'reclass', title: '重分类', desc: '等间距 / 分位数 / 自定义断点分级', icon: Layers2, accent: '#8B5CF6' },
  { id: 'contour', title: '等值线提取', desc: 'Marching Squares 提取等值线为矢量', icon: ChartSpline, accent: '#B45309' },
  { id: 'profile', title: '剖面分析', desc: '沿手绘剖面线采样并绘制地形剖面', icon: ChartLine, accent: '#E11D48' },
  { id: 'zonal', title: '分区统计', desc: '统计手绘区域或规划单元内的栅格值', icon: ChartColumn, accent: '#0D9488' },
  { id: 'viewshed', title: '视域分析', desc: '基于 DEM 计算观察点的通视区域', icon: Eye, accent: '#16A36A' },
  { id: 'clip', title: '按区域裁剪', desc: '使用手绘多边形范围裁剪当前栅格', icon: Scissors, accent: '#7C3AED' },
];

const CALC_CHIPS = [
  { label: '(A−B)/(A+B)', expr: '(A - B) / (A + B)' },
  { label: 'A−B', expr: 'A - B' },
  { label: '均值', expr: '(A + B) / 2' },
  { label: '缩放 ×0.001', expr: 'A * 0.001' },
  { label: '|A−B| 开方', expr: 'sqrt(abs(A - B))' },
  { label: '取较大值', expr: 'con(A > B, A, B)' },
];

function histColor(legend, t) {
  if (!legend) return '#94a3b8';
  if (legend.type === 'classes' && legend.classes?.length) {
    const i = Math.min(legend.classes.length - 1, Math.floor(t * legend.classes.length));
    return legend.classes[i].color;
  }
  if (legend.type === 'aspect') {
    const [r, g, b] = hslToRgb(t * 360, 0.62, 0.54);
    return `rgb(${r},${g},${b})`;
  }
  const rgb = sampleRamp(legend.ramp, t);
  return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
}

function RampPills({ value, onChange }) {
  return (
    <div className="ramp-pills">
      {RAMP_OPTIONS.map((o) => (
        <button type="button" key={o.id} className={`ramp-pill ${value === o.id ? 'active' : ''}`} onClick={() => onChange(o.id)}>
          <i style={{ background: rampCss(RAMPS[o.id].stops) }} />
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

function ZonalTable({ rows, unit }) {
  const digits = unit === 'm' ? 0 : unit === '°' ? 1 : 2;
  return (
    <div className="stats-table-wrap">
      <table className="stats-table">
        <thead>
          <tr>
            <th>统计单元</th><th>像元数</th><th>均值{unit ? `(${unit})` : ''}</th><th>最小</th><th>最大</th><th>面积 km²</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.name}-${i}`}>
              <td title={r.name}>{r.name}</td>
              <td>{r.count}</td>
              <td>{r.mean != null ? formatNumber(r.mean, digits) : '—'}</td>
              <td>{r.min != null ? formatNumber(r.min, digits) : '—'}</td>
              <td>{r.max != null ? formatNumber(r.max, digits) : '—'}</td>
              <td>{r.area_km2 != null ? r.area_km2.toFixed(1) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ResultCard({ result, onLocate, children }) {
  if (!result) return null;
  if (!result.ok) {
    return (
      <div className="result-card error">
        <div className="result-head"><AlertTriangle size={17} /><div><strong>无法完成计算</strong><span>{result.error}</span></div></div>
      </div>
    );
  }
  return (
    <div className="result-card success">
      <div className="result-head">
        <CheckCircle2 size={17} />
        <div><strong>计算完成</strong><span>{result.title}</span></div>
      </div>
      {result.stats?.length > 0 && (
        <div className="result-stats">
          {result.stats.map((s) => (
            <div key={s.label}><span>{s.label}</span><b>{s.value}</b></div>
          ))}
        </div>
      )}
      {children}
      {result.layerId && onLocate && (
        <div className="result-actions">
          <button type="button" className="btn-soft sm" onClick={() => onLocate(result.layerId)}>
            <Crosshair size={13} /> 定位结果图层
          </button>
        </div>
      )}
    </div>
  );
}

export default function RasterPanel({
  rasters, vectorLayers, activeRasterId, onSelectRaster, onAddRaster, onAddStatsLayer, onAddContour,
  onZoomLayer, activeTool, onStartTool, onEndTool, onClearTool, zonalZones, onClearZonal, viewshedPoint,
  onClearViewshed, profileResult, clipResult, onClose, onToast,
}) {
  const [openTool, setOpenTool] = useState(null);
  const [params, setParams] = useState({
    terrainType: 'slope', zFactor: 1, azimuth: 315, altitude: 45,
    calcA: '', calcB: '', calcExpr: '(A - B) / (A + B)', calcRamp: 'spectral',
    reclassMode: 'equal', reclassClasses: 5, reclassBreaks: '', reclassRamp: 'spectral',
    contourInterval: 100, zonalSource: 'draw', zonalLayer: '',
    viewshedRadius: 4, viewshedObsH: 1.6, viewshedTgtH: 0,
  });
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [layerZonal, setLayerZonal] = useState(null);
  const [viewshedResult, setViewshedResult] = useState(null);
  const [statsLayer, setStatsLayer] = useState(null);

  const activeRaster = rasters.find((r) => r.id === activeRasterId) || rasters[0];
  const set = (patch) => setParams((p) => ({ ...p, ...patch }));

  const polyLayers = useMemo(() => vectorLayers.filter((l) => (l.geojson?.features || []).some((f) => featureGeometryKind(f) === 'polygon')), [vectorLayers]);

  // Reset local results when the analysis raster changes
  useEffect(() => {
    if (!activeRaster) return;
    setResult(null);
    setLayerZonal(null);
    setViewshedResult(null);
    setStatsLayer(null);
    const other = rasters.find((r) => r.id !== activeRaster.id && r.grid.width === activeRaster.grid.width && r.grid.height === activeRaster.grid.height)
      || rasters.find((r) => r.id !== activeRaster.id) || activeRaster;
    setParams((p) => ({
      ...p,
      calcA: activeRaster.id,
      calcB: other.id,
      contourInterval: Number(niceInterval(activeRaster.stats.max - activeRaster.stats.min).toFixed(2)),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRasterId]);

  useEffect(() => { setViewshedResult(null); }, [viewshedPoint]);
  useEffect(() => { setStatsLayer(null); }, [zonalZones, layerZonal]);

  const hist = useMemo(() => (activeRaster ? histogram(activeRaster.grid, 26) : null), [activeRaster]);
  const histMax = hist ? Math.max(1, ...hist.bins) : 1;

  const calcValidation = useMemo(() => {
    try { compileExpression(params.calcExpr); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  }, [params.calcExpr]);
  const calcA = rasters.find((r) => r.id === params.calcA);
  const calcB = rasters.find((r) => r.id === params.calcB);
  const calcDimsOk = !!(calcA && calcB && calcA.grid.width === calcB.grid.width && calcA.grid.height === calcB.grid.height);

  const drawnZonal = useMemo(() => {
    if (!zonalZones.length || !activeRaster) return null;
    const res = zonalStats(activeRaster.grid, { type: 'FeatureCollection', features: zonalZones });
    const ch = applyChoropleth(res.geojson, 'stat_mean', 'ylgnbu', 5);
    return { rows: res.rows, geojson: ch.geojson, legend: ch.legend };
  }, [zonalZones, activeRaster]);

  function toggleTool(id) {
    if (openTool === id) { setOpenTool(null); return; }
    setOpenTool(id);
    setResult(null);
    if (id === 'contour' && activeRaster) {
      set({ contourInterval: Number(niceInterval(activeRaster.stats.max - activeRaster.stats.min).toFixed(2)) });
    }
    if (id === 'calc' && activeRaster) {
      const other = rasters.find((r) => r.id !== activeRaster.id && r.grid.width === activeRaster.grid.width && r.grid.height === activeRaster.grid.height)
        || rasters.find((r) => r.id !== activeRaster.id) || activeRaster;
      set({ calcA: activeRaster.id, calcB: other.id });
    }
    if (id === 'reclass' && activeRaster) {
      const k = 5, { min, max } = activeRaster.stats;
      const br = Array.from({ length: k - 1 }, (_, i) => Math.round(min + ((max - min) * (i + 1)) / k)).join(', ');
      set({ reclassBreaks: br });
    }
    if (id === 'zonal') {
      const first = polyLayers.find((l) => l.id !== 'draw') || polyLayers[0];
      if (!polyLayers.some((l) => l.id === params.zonalLayer)) set({ zonalLayer: first?.id || '' });
    }
  }

  async function runCompute(toolId) {
    if (!activeRaster) return;
    setRunning(true);
    setResult(null);
    await new Promise((r) => setTimeout(r, 220));
    try {
      if (toolId === 'terrain') {
        const type = params.terrainType;
        const zFactor = Number(params.zFactor) || 1;
        const azimuth = Number(params.azimuth);
        const altitude = Number(params.altitude);
        if (type === 'hillshade' && (!(azimuth >= 0 && azimuth <= 360) || !(altitude > 0 && altitude <= 90))) throw new Error('光源方位需在 0–360° 之间，高度角需在 0–90° 之间');
        const out = terrainAnalysis(activeRaster.grid, { type, zFactor, azimuth: Number.isFinite(azimuth) ? azimuth : 315, altitude: Number.isFinite(altitude) ? altitude : 45 });
        const st = out.grid.data;
        let min = Infinity, max = -Infinity, sum = 0, cnt = 0;
        for (let i = 0; i < st.length; i++) { const v = st[i]; if (!Number.isFinite(v)) continue; if (v < min) min = v; if (v > max) max = v; sum += v; cnt++; }
        const mean = cnt ? sum / cnt : 0;
        const meta = {
          slope: { name: `坡度 · ${activeRaster.name}`, render: { type: 'continuous', ramp: 'slope' }, unit: '°', desc: `基于 ${activeRaster.name} 的坡度（Horn 算法，单位：度）` },
          aspect: { name: `坡向 · ${activeRaster.name}`, render: { type: 'continuous', ramp: 'aspect' }, unit: '°', desc: `基于 ${activeRaster.name} 的坡向（0° 正北，顺时针；平坦像元为 NoData）` },
          hillshade: { name: `山体阴影 · ${activeRaster.name}`, render: { type: 'continuous', ramp: 'hillshade' }, unit: '', desc: `基于 ${activeRaster.name} 的山体阴影（方位 ${azimuth}°，高度角 ${altitude}°）` },
        }[type];
        const layer = onAddRaster({ name: meta.name, grid: out.grid, render: meta.render, unit: meta.unit, opacity: type === 'hillshade' ? 0.78 : 0.74, description: meta.desc });
        const fmt = (v) => formatNumber(v, type === 'hillshade' ? 0 : 1);
        const stats = type === 'aspect'
          ? [{ label: '最小值', value: `${fmt(min)}°` }, { label: '最大值', value: `${fmt(max)}°` }, { label: '有效像元', value: `${cnt.toLocaleString('en-US')}` }]
          : [{ label: '最小值', value: `${fmt(min)}${meta.unit}` }, { label: '最大值', value: `${fmt(max)}${meta.unit}` }, { label: '平均值', value: `${fmt(mean)}${meta.unit}` }];
        setResult({ ok: true, toolId, title: layer.name, layerId: layer.id, stats });
      } else if (toolId === 'calc') {
        if (!calcValidation.ok) throw new Error(calcValidation.error);
        if (!calcA || !calcB) throw new Error('请选择栅格 A 与栅格 B');
        const out = runRasterCalc(calcA.grid, calcB.grid, params.calcExpr, { ramp: params.calcRamp });
        const short = params.calcExpr.length > 22 ? `${params.calcExpr.slice(0, 22)}…` : params.calcExpr;
        const layer = onAddRaster({
          name: `栅格计算 · ${short}`, grid: out.grid, render: out.render, unit: '', opacity: 0.74,
          description: `表达式：${params.calcExpr} · A = ${calcA.name}，B = ${calcB.name}`,
        });
        const stats = layer.stats;
        setResult({
          ok: true, toolId, title: layer.name, layerId: layer.id,
          stats: [
            { label: '最小值', value: formatNumber(stats.min, 3) },
            { label: '最大值', value: formatNumber(stats.max, 3) },
            { label: '平均值', value: formatNumber(stats.mean, 3) },
            { label: '有效像元', value: `${stats.validPct.toFixed(1)}%` },
          ],
        });
      } else if (toolId === 'reclass') {
        let custom = [];
        if (params.reclassMode === 'custom') {
          custom = String(params.reclassBreaks).split(/[,，\s]+/).map((s) => Number(s)).filter((v) => Number.isFinite(v));
          if (!custom.length) throw new Error('请输入至少一个有效断点（用逗号分隔）');
        }
        const out = reclassifyGrid(activeRaster.grid, {
          mode: params.reclassMode, classes: Number(params.reclassClasses), breaks: custom,
          ramp: params.reclassRamp, unit: activeRaster.unit,
        });
        const layer = onAddRaster({
          name: `重分类 · ${activeRaster.name}`, grid: out.grid, render: out.render, unit: activeRaster.unit, opacity: 0.76,
          description: `重分类（${params.reclassMode === 'equal' ? '等间距' : params.reclassMode === 'quantile' ? '分位数' : '自定义断点'}，${out.labels.length} 类）· 源栅格：${activeRaster.name}`,
        });
        setResult({
          ok: true, toolId, title: layer.name, layerId: layer.id,
          stats: [
            { label: '类别数', value: `${out.labels.length} 类` },
            { label: '最小值', value: formatNumber(activeRaster.stats.min, 1) },
            { label: '最大值', value: formatNumber(activeRaster.stats.max, 1) },
          ],
          classes: out.labels.map((label, i) => ({ label, color: out.colors[i] })),
        });
      } else if (toolId === 'contour') {
        const interval = Number(params.contourInterval);
        if (!(interval > 0)) throw new Error('等值距必须大于 0');
        const out = extractContours(activeRaster.grid, { interval });
        if (!out.geojson?.features?.length) throw new Error('未提取到等值线，请尝试减小等值距');
        const layer = onAddContour(out, { interval, rasterName: activeRaster.name, unit: activeRaster.unit });
        setResult({
          ok: true, toolId, title: layer.name, layerId: layer.id,
          stats: [
            { label: '等值线', value: `${out.levels} 条` },
            { label: '线段数', value: `${out.lines}` },
            { label: '总长度', value: formatLength(out.lengthKm * 1000) },
          ],
        });
      }
    } catch (e) {
      setResult({ ok: false, toolId, error: e.message || '计算失败' });
    }
    setRunning(false);
  }

  async function runViewshed() {
    if (!viewshedPoint || !activeRaster) return;
    setRunning(true);
    setViewshedResult(null);
    await new Promise((r) => setTimeout(r, 240));
    try {
      const radiusKm = Number(params.viewshedRadius);
      const res = viewshedAnalysis(activeRaster.grid, viewshedPoint, {
        radiusM: radiusKm * 1000, observerHeight: Number(params.viewshedObsH) || 0, targetHeight: Number(params.viewshedTgtH) || 0,
      });
      const layer = onAddRaster({
        name: `视域分析 · ${radiusKm} km`, grid: res.grid,
        render: { type: 'viewshed', visibleColor: '#16A36A', hiddenColor: '#E0604A', visibleAlpha: 212, hiddenAlpha: 118 },
        unit: '', opacity: 0.84,
        description: `观察点 (${viewshedPoint.lng.toFixed(5)}°E, ${viewshedPoint.lat.toFixed(5)}°N) · 半径 ${radiusKm} km · 视点高 ${params.viewshedObsH} m · 基于 ${activeRaster.name}`,
      });
      setViewshedResult({
        ok: true, layerId: layer.id, visiblePct: res.visiblePct, visibleAreaKm2: res.visibleAreaKm2,
        hiddenAreaKm2: res.hiddenAreaKm2, visibleCells: res.visibleCells, hiddenCells: res.hiddenCells,
        observerElevation: res.observerElevation, radiusKm,
      });
    } catch (e) {
      setViewshedResult({ ok: false, error: e.message || '视域分析失败' });
    }
    setRunning(false);
  }

  async function runLayerZonal() {
    if (!activeRaster) return;
    const layer = polyLayers.find((l) => l.id === params.zonalLayer);
    if (!layer) { setResult({ ok: false, toolId: 'zonal', error: '请选择包含面要素的统计图层' }); return; }
    setRunning(true);
    setResult(null);
    await new Promise((r) => setTimeout(r, 220));
    try {
      const res = zonalStats(activeRaster.grid, layer.geojson);
      const ch = applyChoropleth(res.geojson, 'stat_mean', 'ylgnbu', 5);
      setLayerZonal({ rows: res.rows, geojson: ch.geojson, legend: ch.legend, layerId: layer.id, layerName: layer.name });
    } catch (e) {
      setResult({ ok: false, toolId: 'zonal', error: e.message || '分区统计失败' });
    }
    setRunning(false);
  }

  function addStatsLayer(source) {
    const isDraw = source === 'draw';
    const src = isDraw ? drawnZonal : layerZonal;
    if (!src) return;
    const title = isDraw ? `分区统计 · ${activeRaster.name}` : `分区统计 · ${layerZonal.layerName} × ${activeRaster.name}`;
    const layer = onAddStatsLayer({
      title, geojson: src.geojson, legend: src.legend,
      description: `源栅格：${activeRaster.name} · 统计值：区域均值${activeRaster.unit ? ` (${activeRaster.unit})` : ''}`,
    });
    setStatsLayer({ layerId: layer.id, source });
  }

  if (!activeRaster) {
    return (
      <PanelShell icon={Mountain} title="栅格分析" subtitle="地形分析 · 栅格计算 · 空间建模" accent="#F97316" onClose={onClose}>
        <div className="empty-state"><strong>正在加载栅格数据…</strong><span>请稍候</span></div>
      </PanelShell>
    );
  }

  const rasterToolRunning = activeTool?.type && ['profile-line', 'zonal-draw', 'viewshed-point', 'clip-draw'].includes(activeTool.type);

  function renderForm(toolId) {
    if (toolId === 'terrain') {
      return (
        <>
          <div className="form-field">
            <label>分析类型</label>
            <div className="seg-control full">
              {[{ id: 'slope', label: '坡度' }, { id: 'aspect', label: '坡向' }, { id: 'hillshade', label: '山体阴影' }].map((o) => (
                <button type="button" key={o.id} className={params.terrainType === o.id ? 'active' : ''} onClick={() => set({ terrainType: o.id })}>{o.label}</button>
              ))}
            </div>
          </div>
          {params.terrainType === 'slope' && (
            <div className="form-field">
              <label>高程缩放因子（Z-factor）</label>
              <input className="field-input" type="number" min="0.1" step="0.1" value={params.zFactor} onChange={(e) => set({ zFactor: e.target.value })} />
              <div className="form-hint">输出坡度为角度制（0–90°）；高程与平面坐标单位一致时取 1。</div>
            </div>
          )}
          {params.terrainType === 'hillshade' && (
            <div className="form-row">
              <div className="form-field grow">
                <label>光源方位角 (°)</label>
                <input className="field-input" type="number" min="0" max="360" step="5" value={params.azimuth} onChange={(e) => set({ azimuth: e.target.value })} />
              </div>
              <div className="form-field grow">
                <label>光源高度角 (°)</label>
                <input className="field-input" type="number" min="1" max="90" step="1" value={params.altitude} onChange={(e) => set({ altitude: e.target.value })} />
              </div>
            </div>
          )}
          {params.terrainType === 'aspect' && <div className="form-hint">坡向以正北为 0°，顺时针计算至 360°；平坦区域不参与统计。</div>}
          {activeRaster.unit !== 'm' && <div className="form-warn">当前栅格不是高程单位（m），地形分析建议在「{rasters.find((r) => r.id === 'dem_dali')?.name || 'DEM'}」上运行。</div>}
        </>
      );
    }
    if (toolId === 'calc') {
      return (
        <>
          <div className="form-row">
            <div className="form-field grow">
              <label>栅格 A</label>
              <select className="field-select" value={params.calcA} onChange={(e) => set({ calcA: e.target.value })}>
                {rasters.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="form-field grow">
              <label>栅格 B</label>
              <select className="field-select" value={params.calcB} onChange={(e) => set({ calcB: e.target.value })}>
                {rasters.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          </div>
          {!calcDimsOk && <div className="form-warn">栅格 A 与 B 的尺寸不一致，无法逐像元计算。请选择同网格栅格。</div>}
          <div className="form-field">
            <label>计算表达式</label>
            <input className={`field-input mono ${calcValidation.ok ? '' : 'invalid'}`} value={params.calcExpr}
              onChange={(e) => set({ calcExpr: e.target.value })} placeholder="(A - B) / (A + B)" spellCheck="false" />
            {calcValidation.ok ? (
              <div className="form-ok"><CircleCheck size={12} /> 表达式语法正确</div>
            ) : (
              <div className="form-error"><AlertTriangle size={12} /> {calcValidation.error}</div>
            )}
          </div>
          <div className="chip-row">
            {CALC_CHIPS.map((c) => (
              <button type="button" key={c.label} className={`formula-chip ${params.calcExpr === c.expr ? 'active' : ''}`} onClick={() => set({ calcExpr: c.expr })}>{c.label}</button>
            ))}
          </div>
          <div className="form-field">
            <label>结果色带</label>
            <RampPills value={params.calcRamp} onChange={(v) => set({ calcRamp: v })} />
          </div>
          <div className="form-hint">变量 A、B 对应所选栅格；支持 + − × ÷ ^、括号、比较运算与 abs / sqrt / log / min / max / con 等函数。</div>
        </>
      );
    }
    if (toolId === 'reclass') {
      return (
        <>
          <div className="form-field">
            <label>分级方法</label>
            <div className="seg-control full">
              {[{ id: 'equal', label: '等间距' }, { id: 'quantile', label: '分位数' }, { id: 'custom', label: '自定义断点' }].map((o) => (
                <button type="button" key={o.id} className={params.reclassMode === o.id ? 'active' : ''} onClick={() => set({ reclassMode: o.id })}>{o.label}</button>
              ))}
            </div>
          </div>
          {params.reclassMode === 'custom' ? (
            <div className="form-field">
              <label>断点值（逗号分隔）</label>
              <input className="field-input" value={params.reclassBreaks} onChange={(e) => set({ reclassBreaks: e.target.value })} placeholder="例如 2000, 2500, 3000, 3500" />
              <div className="form-hint">有效范围 {formatLegendNumber(activeRaster.stats.min)} – {formatLegendNumber(activeRaster.stats.max)}{activeRaster.unit ? ` ${activeRaster.unit}` : ''}，超出范围的值会被忽略。</div>
            </div>
          ) : (
            <div className="form-field">
              <label>类别数量</label>
              <div className="stepper">
                <button type="button" onClick={() => set({ reclassClasses: Math.max(2, Number(params.reclassClasses) - 1) })}>−</button>
                <span>{params.reclassClasses} 类</span>
                <button type="button" onClick={() => set({ reclassClasses: Math.min(8, Number(params.reclassClasses) + 1) })}>+</button>
              </div>
            </div>
          )}
          <div className="form-field">
            <label>结果色带</label>
            <RampPills value={params.reclassRamp} onChange={(v) => set({ reclassRamp: v })} />
          </div>
        </>
      );
    }
    if (toolId === 'contour') {
      return (
        <>
          <div className="form-field">
            <label>等值距{activeRaster.unit ? `（${activeRaster.unit}）` : ''}</label>
            <input className="field-input" type="number" min="0.0001" step="any" value={params.contourInterval}
              onChange={(e) => set({ contourInterval: e.target.value })} />
            <div className="form-hint">
              当前栅格范围 {formatLegendNumber(activeRaster.stats.min)} – {formatLegendNumber(activeRaster.stats.max)}{activeRaster.unit ? ` ${activeRaster.unit}` : ''}；默认按范围自动推荐约 10–12 条等值线。
            </div>
          </div>
          <div className="form-hint">采用 Marching Squares 算法提取等值线，并输出为可参与矢量分析的多段线图层。</div>
        </>
      );
    }
    if (toolId === 'profile') {
      const active = activeTool?.type === 'profile-line';
      const pr = profileResult && profileResult.rasterId === activeRaster.id ? profileResult : null;
      return (
        <>
          <div className="form-hint">在当前栅格上绘制一条折线，系统将沿剖面线等距采样并生成地形剖面图。</div>
          <button type="button" className="btn-outline full" disabled={active} onClick={() => onStartTool('profile-line')}>
            {active ? <Loader2 size={15} className="spin" /> : pr ? <RefreshCw size={15} /> : <ChartLine size={15} />}
            {active ? '正在绘制剖面线…请在地图上操作' : pr ? '重新绘制剖面线' : '在地图上绘制剖面线'}
          </button>
          {pr && (
            <>
              <ProfileChart result={pr} unit={pr.unit || activeRaster.unit} />
              <div className="result-stats cols-3">
                <div><span>剖面长度</span><b>{pr.totalKm.toFixed(2)} km</b></div>
                <div><span>起点值</span><b>{formatNumber(pr.start, 1)} {pr.unit || activeRaster.unit}</b></div>
                <div><span>终点值</span><b>{formatNumber(pr.end, 1)} {pr.unit || activeRaster.unit}</b></div>
                <div><span>最高点</span><b>{formatNumber(pr.max, 1)}</b></div>
                <div><span>最低点</span><b>{formatNumber(pr.min, 1)}</b></div>
                <div><span>累计爬升</span><b>{formatNumber(pr.climb, 1)}</b></div>
              </div>
              <div className="form-hint">源栅格：{pr.rasterName} · 沿剖面线采样 {pr.points.length} 个点</div>
            </>
          )}
        </>
      );
    }
    if (toolId === 'zonal') {
      const drawing = activeTool?.type === 'zonal-draw';
      return (
        <>
          <div className="form-field">
            <label>统计范围</label>
            <div className="seg-control full">
              <button type="button" className={params.zonalSource === 'draw' ? 'active' : ''} onClick={() => set({ zonalSource: 'draw' })}>手绘区域</button>
              <button type="button" className={params.zonalSource === 'layer' ? 'active' : ''} onClick={() => set({ zonalSource: 'layer' })}>面图层</button>
            </div>
          </div>
          {params.zonalSource === 'draw' ? (
            <>
              {drawing ? (
                <div className="draw-active-row">
                  <span className="draw-live"><i /> 正在绘制统计区域</span>
                  <button type="button" className="btn-primary sm" onClick={onEndTool}><Check size={14} /> 完成绘制</button>
                </div>
              ) : (
                <button type="button" className="btn-outline full" onClick={() => onStartTool('zonal-draw')}>
                  <ChartColumn size={15} /> {zonalZones.length ? '继续添加统计区域' : '在地图上绘制统计区域'}
                </button>
              )}
              {zonalZones.length > 0 && (
                <>
                  <div className="zonal-toolbar">
                    <span>已绘制 {zonalZones.length} 个区域（可连续绘制）</span>
                    <button type="button" className="btn-text danger" onClick={onClearZonal}><Trash2 size={13} /> 清除</button>
                  </div>
                  {drawnZonal && (
                    <>
                      <ZonalTable rows={drawnZonal.rows} unit={activeRaster.unit} />
                      <div className="result-actions between">
                        {statsLayer?.source === 'draw' ? (
                          <>
                            <span className="active-chip"><Check size={13} /> 已生成分级图层</span>
                            <button type="button" className="btn-soft sm" onClick={() => onZoomLayer(statsLayer.layerId)}><Crosshair size={13} /> 定位</button>
                          </>
                        ) : (
                          <button type="button" className="btn-soft sm" onClick={() => addStatsLayer('draw')}><Layers2 size={13} /> 生成分级设色图层</button>
                        )}
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          ) : (
            <>
              <div className="form-field">
                <label>统计面图层</label>
                <select className="field-select" value={params.zonalLayer} onChange={(e) => set({ zonalLayer: e.target.value, })}>
                  {polyLayers.length === 0 && <option value="">暂无面图层</option>}
                  {polyLayers.map((l) => <option key={l.id} value={l.id}>{l.name}（{l.geojson.features.length}）</option>)}
                </select>
              </div>
              <button type="button" className="btn-primary full run-btn" disabled={running || !polyLayers.length} onClick={runLayerZonal}>
                {running ? <Loader2 size={15} className="spin" /> : <Play size={15} />}
                {running ? '正在统计…' : '运行分区统计'}
              </button>
              {layerZonal && (
                <>
                  <ZonalTable rows={layerZonal.rows} unit={activeRaster.unit} />
                  <div className="result-actions between">
                    {statsLayer?.source === 'layer' ? (
                      <>
                        <span className="active-chip"><Check size={13} /> 已生成分级图层</span>
                        <button type="button" className="btn-soft sm" onClick={() => onZoomLayer(statsLayer.layerId)}><Crosshair size={13} /> 定位</button>
                      </>
                    ) : (
                      <button type="button" className="btn-soft sm" onClick={() => addStatsLayer('layer')}><Layers2 size={13} /> 生成分级设色图层</button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
          <div className="form-hint">按像元中心是否落入统计单元进行汇总，均值基于当前分析栅格：{activeRaster.name}。</div>
        </>
      );
    }
    if (toolId === 'viewshed') {
      const picking = activeTool?.type === 'viewshed-point';
      return (
        <>
          <div className="form-field">
            <label>观察点</label>
            {viewshedPoint ? (
              <div className="picked-row">
                <span className="picked-coord"><MapPin size={14} /> {viewshedPoint.lng.toFixed(5)}°E, {viewshedPoint.lat.toFixed(5)}°N</span>
                <button type="button" className="icon-btn sm" title="清除观察点" onClick={onClearViewshed}><X size={15} /></button>
              </div>
            ) : (
              <div className="form-hint no-top">尚未选择观察点，请在地图上单击放置。</div>
            )}
            <button type="button" className="btn-outline full" disabled={picking} onClick={() => onStartTool('viewshed-point')}>
              {picking ? <Loader2 size={15} className="spin" /> : <MapPin size={15} />}
              {picking ? '请在地图上单击选择观察点…' : viewshedPoint ? '重新选择观察点' : '在地图上选择观察点'}
            </button>
          </div>
          <div className="form-row">
            <div className="form-field grow">
              <label>观察半径</label>
              <select className="field-select" value={params.viewshedRadius} onChange={(e) => set({ viewshedRadius: Number(e.target.value) })}>
                {[2, 4, 6, 8, 10].map((r) => <option key={r} value={r}>{r} km</option>)}
              </select>
            </div>
            <div className="form-field grow">
              <label>视点高 (m)</label>
              <input className="field-input" type="number" min="0" step="0.5" value={params.viewshedObsH} onChange={(e) => set({ viewshedObsH: e.target.value })} />
            </div>
          </div>
          <div className="form-field">
            <label>目标高 (m)</label>
            <input className="field-input" type="number" min="0" step="0.5" value={params.viewshedTgtH} onChange={(e) => set({ viewshedTgtH: e.target.value })} />
          </div>
          {activeRaster.unit !== 'm' && <div className="form-warn">当前栅格不是高程单位（m），视域分析建议在 DEM 栅格上运行。</div>}
          <button type="button" className="btn-primary full run-btn" disabled={running || !viewshedPoint} onClick={runViewshed}>
            {running ? <Loader2 size={15} className="spin" /> : <Eye size={15} />}
            {running ? '正在计算视域…' : '运行视域分析'}
          </button>
          {viewshedResult && (
            viewshedResult.ok ? (
              <div className="result-card success">
                <div className="result-head"><CheckCircle2 size={17} /><div><strong>视域分析完成</strong><span>视域分析 · {viewshedResult.radiusKm} km</span></div></div>
                <div className="vis-bar">
                  <div className="vis-bar-visible" style={{ width: `${Math.max(2, viewshedResult.visiblePct)}%` }} />
                </div>
                <div className="vis-legend">
                  <span><i className="visible" /> 可见 {viewshedResult.visiblePct.toFixed(1)}% · {formatAreaKm2(viewshedResult.visibleAreaKm2)}</span>
                  <span><i className="hidden" /> 遮挡 {(100 - viewshedResult.visiblePct).toFixed(1)}% · {formatAreaKm2(viewshedResult.hiddenAreaKm2)}</span>
                </div>
                <div className="result-stats">
                  <div><span>观察点高程</span><b>{formatNumber(viewshedResult.observerElevation, 0)} m</b></div>
                  <div><span>可见像元</span><b>{viewshedResult.visibleCells.toLocaleString('en-US')}</b></div>
                  <div><span>遮挡像元</span><b>{viewshedResult.hiddenCells.toLocaleString('en-US')}</b></div>
                </div>
                <div className="result-actions">
                  <button type="button" className="btn-soft sm" onClick={() => onZoomLayer(viewshedResult.layerId)}><Crosshair size={13} /> 定位视域结果</button>
                </div>
              </div>
            ) : (
              <div className="result-card error">
                <div className="result-head"><AlertTriangle size={17} /><div><strong>视域分析失败</strong><span>{viewshedResult.error}</span></div></div>
              </div>
            )
          )}
          <div className="form-hint">采用视线插值判断每个像元与观察点之间的通视情况（局部视域，不考虑地球曲率与折射）。</div>
        </>
      );
    }
    if (toolId === 'clip') {
      const drawing = activeTool?.type === 'clip-draw';
      const cr = clipResult && clipResult.rasterId === activeRaster.id ? clipResult : null;
      return (
        <>
          <div className="form-hint">在地图上绘制一个多边形，范围外的像元将设为 NoData，结果保留当前栅格的渲染样式。</div>
          <button type="button" className="btn-outline full" disabled={drawing} onClick={() => onStartTool('clip-draw')}>
            {drawing ? <Loader2 size={15} className="spin" /> : <Scissors size={15} />}
            {drawing ? '正在绘制裁剪范围…请在地图上双击闭合' : cr ? '重新绘制裁剪范围' : '在地图上绘制裁剪范围'}
          </button>
          {cr && cr.ok && (
            <div className="result-card success">
              <div className="result-head"><CheckCircle2 size={17} /><div><strong>裁剪完成</strong><span>{cr.title}</span></div></div>
              <div className="result-stats">
                <div><span>有效像元</span><b>{cr.count.toLocaleString('en-US')}</b></div>
                <div><span>占源栅格</span><b>{cr.pct.toFixed(1)}%</b></div>
                <div><span>源栅格</span><b>{activeRaster.name}</b></div>
              </div>
              <div className="result-actions">
                <button type="button" className="btn-soft sm" onClick={() => onZoomLayer(cr.layerId)}><Crosshair size={13} /> 定位裁剪结果</button>
              </div>
            </div>
          )}
        </>
      );
    }
    return null;
  }

  const activeIcon = TOOLS.find((t) => t.id === openTool)?.icon;

  return (
    <PanelShell icon={Mountain} title="栅格分析" subtitle="地形分析 · 栅格计算 · 空间建模" accent="#F97316" onClose={onClose}>
      <section className="panel-section">
        <div className="raster-active-card">
          <div className="rac-top">
            <div className="rac-label"><span className="live-dot" /> 当前分析栅格</div>
            <select className="rac-select" value={activeRaster.id} onChange={(e) => onSelectRaster(e.target.value)} aria-label="选择分析栅格">
              {rasters.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <div className="rac-meta">
            <span>{activeRaster.grid.width} × {activeRaster.grid.height} 像元</span>
            <span>{activeRaster.unit ? `单位 ${activeRaster.unit}` : '无量纲'}</span>
            {activeRaster.simulated && <span className="mini-tag amber">模拟数据</span>}
            {activeRaster.source !== 'demo' && <span className="mini-tag blue">{activeRaster.source === 'upload' ? '上传' : '结果'}</span>}
          </div>
          <div className="rac-hist">
            {hist && hist.bins.map((b, i) => (
              <i key={i} style={{ height: `${Math.max(4, (b / histMax) * 100)}%`, background: histColor(activeRaster.legend, (i + 0.5) / hist.bins.length) }} />
            ))}
          </div>
          <div className="rac-axis">
            <span>{formatLegendNumber(activeRaster.stats.min)}{activeRaster.unit ? ` ${activeRaster.unit}` : ''}</span>
            <span>均值 {formatLegendNumber(activeRaster.stats.mean)}</span>
            <span>{formatLegendNumber(activeRaster.stats.max)}{activeRaster.unit ? ` ${activeRaster.unit}` : ''}</span>
          </div>
        </div>
      </section>

      {rasterToolRunning && (
        <div className="panel-live-banner">
          <span className="draw-live"><i /> 地图交互进行中</span>
          <span>{TOOLS.find((t) => t.id === ({ 'profile-line': 'profile', 'zonal-draw': 'zonal', 'viewshed-point': 'viewshed', 'clip-draw': 'clip' }[activeTool.type]))?.title} 正在等待地图操作</span>
        </div>
      )}

      <div className="tool-accordion">
        {TOOLS.map((t) => {
          const Icon = t.icon;
          const open = openTool === t.id;
          return (
            <div className={`acc-item ${open ? 'open' : ''}`} key={t.id}>
              <button type="button" className="acc-head" onClick={() => toggleTool(t.id)} aria-expanded={open}>
                <span className="acc-icon" style={{ color: t.accent, background: `${t.accent}14` }}><Icon size={17} /></span>
                <span className="acc-title"><strong>{t.title}</strong><em>{t.desc}</em></span>
                <ChevronDown size={16} className={`chev ${open ? 'rot' : ''}`} />
              </button>
              {open && (
                <div className="acc-body">
                  {renderForm(t.id)}
                  {['terrain', 'calc', 'reclass', 'contour'].includes(t.id) && (
                    <>
                      <button type="button" className="btn-primary full run-btn" disabled={running || (t.id === 'calc' && (!calcValidation.ok || !calcDimsOk))} onClick={() => runCompute(t.id)}>
                        {running ? <Loader2 size={15} className="spin" /> : <Play size={15} />}
                        {running ? '正在计算…' : t.id === 'terrain' ? `生成${params.terrainType === 'slope' ? '坡度' : params.terrainType === 'aspect' ? '坡向' : '山体阴影'}栅格` : t.id === 'calc' ? '计算并生成栅格' : t.id === 'reclass' ? '执行重分类' : '提取等值线'}
                      </button>
                      {result && result.toolId === t.id && (
                        <ResultCard result={result} onLocate={onZoomLayer}>
                          {result.classes && (
                            <div className="reclass-list">
                              {result.classes.map((c) => (
                                <div key={c.label}><i style={{ background: c.color }} /><span>{c.label}</span></div>
                              ))}
                            </div>
                          )}
                        </ResultCard>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="panel-note">
        <Info size={13} />
        <span>所有栅格计算均在浏览器本地完成，不会上传原始数据；生成的结果图层会加入「图层」面板并可用于后续分析。</span>
      </div>
    </PanelShell>
  );
}

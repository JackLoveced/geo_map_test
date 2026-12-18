import React, { useMemo, useState } from 'react';
import {
  Shapes, CircleDot, Scissors, Blend, Eraser, Combine, ChartColumn, ChevronDown, Play, Loader2,
  CheckCircle2, AlertTriangle, Crosshair, Info, Table2,
} from 'lucide-react';
import PanelShell from './PanelShell.jsx';
import {
  bufferAnalysis, clipAnalysis, intersectAnalysis, eraseAnalysis, dissolveAnalysis, spatialStats,
} from '../../lib/analysis.js';
import { featureGeometryKind, formatAreaKm2, formatNumber, formatLength } from '../../lib/geo.js';

const TOOLS = [
  { id: 'buffer', title: '缓冲区分析', desc: '按指定距离生成点、线、面的缓冲范围', icon: CircleDot, accent: '#F59E0B' },
  { id: 'clip', title: '裁剪分析', desc: '用面状掩膜裁剪点、线、面要素', icon: Scissors, accent: '#0EA5A4' },
  { id: 'intersect', title: '相交分析', desc: '提取两个面图层重叠部分的几何', icon: Blend, accent: '#8B5CF6' },
  { id: 'erase', title: '擦除分析', desc: '从输入面中扣除与擦除面重叠的区域', icon: Eraser, accent: '#EC4899' },
  { id: 'dissolve', title: '融合（Dissolve）', desc: '按属性字段合并相邻或同类面要素', icon: Combine, accent: '#2563EB' },
  { id: 'stats', title: '空间统计', desc: '统计落入各面内的点数量与属性均值', icon: ChartColumn, accent: '#0D9488' },
];

const RESULT_COLORS = { buffer: '#F59E0B', clip: '#0EA5A4', intersect: '#8B5CF6', erase: '#EC4899', dissolve: '#2563EB', stats: '#0D9488' };
const FIELD_TITLES = { soc: '土壤有机碳 SOC (g/kg)', elevation: '高程 (m)', ndvi: 'NDVI' };

function kinds(layer) {
  const set = new Set();
  (layer.geojson?.features || []).forEach((f) => set.add(featureGeometryKind(f)));
  return set;
}
function hasAny(layer, ks) {
  const s = kinds(layer);
  return ks.some((k) => s.has(k));
}

function CategoricalFields(layer) {
  const feats = layer?.geojson?.features || [];
  const counts = new Map();
  feats.forEach((f) => {
    Object.entries(f.properties || {}).forEach(([k, v]) => {
      if (typeof v !== 'string' || !v || k.startsWith('_') || ['created_at', 'updated_at', 'name', 'label', 'color', 'id', 'code'].includes(k)) return;
      if (v.length > 24) return;
      if (!counts.has(k)) counts.set(k, new Set());
      counts.get(k).add(v);
    });
  });
  return [...counts.entries()].filter(([, set]) => set.size >= 1 && set.size <= 12).map(([k, set]) => ({ key: k, values: set.size }));
}
function NumericFields(layer) {
  const feats = layer?.geojson?.features || [];
  const found = new Map();
  feats.forEach((f) => {
    Object.entries(f.properties || {}).forEach(([k, v]) => {
      if (typeof v === 'number' && Number.isFinite(v) && !k.startsWith('_') && !['buffer_m'].includes(k)) {
        found.set(k, (found.get(k) || 0) + 1);
      }
    });
  });
  const order = ['soc', 'elevation', 'ndvi', 'stat_mean', 'stat_count'];
  return [...found.keys()].sort((a, b) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

export default function VectorPanel({ layers, onAddResult, onZoomLayer, onClose }) {
  const [openTool, setOpenTool] = useState(null);
  const [params, setParams] = useState({
    bufferLayer: '', bufferDist: 1.5, bufferUnit: 'km', bufferDissolve: false,
    clipInput: '', clipMask: '', intersectA: '', intersectB: '', eraseInput: '', eraseLayer: '',
    dissolveLayer: '', dissolveField: 'all', statsPoints: '', statsPolygons: '', statsField: '',
  });
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);

  const nonEmpty = useMemo(() => layers.filter((l) => (l.geojson?.features?.length || 0) > 0), [layers]);
  const polyLayers = useMemo(() => nonEmpty.filter((l) => hasAny(l, ['polygon'])), [nonEmpty]);
  const pointLayers = useMemo(() => nonEmpty.filter((l) => hasAny(l, ['point'])), [nonEmpty]);
  const layerById = (id) => nonEmpty.find((l) => l.id === id) || null;
  const optLabel = (l) => `${l.name}（${l.geojson.features.length}）`;

  function pickDefault(toolId) {
    const draw = layerById('draw');
    const drawPoly = draw && hasAny(draw, ['polygon']) ? draw : null;
    const drawPoint = draw && hasAny(draw, ['point']) ? draw : null;
    const zones = layerById('zones');
    const points = layerById('points');
    const otherPoly = polyLayers.find((l) => l.id !== (drawPoly?.id || zones?.id));
    if (toolId === 'buffer') {
      const target = draw || points || zones || nonEmpty[0];
      return { bufferLayer: target?.id || '' };
    }
    if (toolId === 'clip') {
      const input = draw || zones || nonEmpty[0];
      const mask = polyLayers.find((l) => l.id !== input?.id) || polyLayers[0];
      return { clipInput: input?.id || '', clipMask: mask?.id || '' };
    }
    if (toolId === 'intersect') {
      const a = drawPoly || zones || polyLayers[0];
      const b = polyLayers.find((l) => l.id !== a?.id) || polyLayers[0];
      return { intersectA: a?.id || '', intersectB: b?.id || '' };
    }
    if (toolId === 'erase') {
      const input = zones || drawPoly || polyLayers[0];
      const er = polyLayers.find((l) => l.id !== input?.id) || polyLayers[0];
      return { eraseInput: input?.id || '', eraseLayer: er?.id || '' };
    }
    if (toolId === 'dissolve') {
      const layer = drawPoly || zones || polyLayers[0];
      const fields = CategoricalFields(layer);
      const pref = fields.find((f) => ['type', 'zone_type', 'landuse', 'zone', 'landuse_type'].includes(f.key)) || fields[0];
      return { dissolveLayer: layer?.id || '', dissolveField: pref ? pref.key : 'all' };
    }
    if (toolId === 'stats') {
      const pts = points || drawPoint || pointLayers[0];
      const polys = zones || drawPoly || polyLayers[0];
      const nums = NumericFields(pts);
      return { statsPoints: pts?.id || '', statsPolygons: polys?.id || '', statsField: nums[0] || '' };
    }
    return {};
  }

  function toggleTool(id) {
    if (openTool === id) { setOpenTool(null); return; }
    setOpenTool(id);
    setResult(null);
    setParams((p) => ({ ...p, ...pickDefault(id) }));
  }

  const set = (patch) => setParams((p) => ({ ...p, ...patch }));

  async function runTool(toolId) {
    setRunning(true);
    setResult(null);
    await new Promise((r) => setTimeout(r, 280));
    try {
      let res, source = 'analysis', style = { kind: 'result', color: RESULT_COLORS[toolId] };
      let description = '';
      if (toolId === 'buffer') {
        const layer = layerById(params.bufferLayer);
        if (!layer) throw new Error('请选择目标图层');
        res = bufferAnalysis(layer, { distance: Number(params.bufferDist), unit: params.bufferUnit, dissolve: params.bufferDissolve });
        description = `${layer.name} · 缓冲距离 ${params.bufferDist} ${params.bufferUnit === 'km' ? '千米' : '米'}${params.bufferDissolve ? ' · 已融合' : ''}`;
        style.fillOpacity = 0.18;
      } else if (toolId === 'clip') {
        const input = layerById(params.clipInput), mask = layerById(params.clipMask);
        if (!input || !mask) throw new Error('请选择输入图层与裁剪掩膜');
        res = clipAnalysis(input, mask);
        description = `输入：${input.name} · 掩膜：${mask.name}`;
        style.fillOpacity = 0.24;
      } else if (toolId === 'intersect') {
        const a = layerById(params.intersectA), b = layerById(params.intersectB);
        if (!a || !b) throw new Error('请选择参与相交的两个面图层');
        res = intersectAnalysis(a, b);
        description = `${a.name} 与 ${b.name} 的重叠区域`;
        style.fillOpacity = 0.26;
      } else if (toolId === 'erase') {
        const input = layerById(params.eraseInput), er = layerById(params.eraseLayer);
        if (!input || !er) throw new Error('请选择输入图层与擦除图层');
        res = eraseAnalysis(input, er);
        description = `${input.name} 扣除 ${er.name} 后的剩余区域`;
        style.fillOpacity = 0.24;
      } else if (toolId === 'dissolve') {
        const layer = layerById(params.dissolveLayer);
        if (!layer) throw new Error('请选择需要融合的面图层');
        const field = params.dissolveField === 'all' ? '' : params.dissolveField;
        res = dissolveAnalysis(layer, field);
        description = `${layer.name} · ${field ? `按字段 ${field} 融合` : '全部融合'}`;
        style.fillOpacity = 0.28;
      } else if (toolId === 'stats') {
        const pts = layerById(params.statsPoints), polys = layerById(params.statsPolygons);
        if (!pts || !polys) throw new Error('请选择点图层与面图层');
        const field = params.statsField || '';
        res = spatialStats(pts, polys, field);
        source = 'stats';
        style = { kind: 'stats', color: RESULT_COLORS.stats, fillOpacity: 0.74 };
        description = `点图层：${pts.name} · 统计字段：${field || '点数量'} · 面图层：${polys.name}`;
      }
      const layer = onAddResult({
        title: res.title, geojson: res.geojson, source, style, description,
        legend: res.legend || null, summary: res.summary,
      });
      setResult({
        ok: true, toolId, title: res.title, summary: res.summary, rows: res.rows, field: res.field,
        fieldLabel: res.fieldLabel, layerId: layer.id,
      });
    } catch (e) {
      setResult({ ok: false, toolId, error: e.message || '分析执行失败' });
    }
    setRunning(false);
  }

  const selLayer = (key) => layerById(params[key]);
  const dissolveFields = CategoricalFields(selLayer('dissolveLayer'));
  const numericFields = NumericFields(selLayer('statsPoints'));

  function renderForm(toolId) {
    if (toolId === 'buffer') {
      const layer = selLayer('bufferLayer');
      return (
        <>
          <div className="form-field">
            <label>目标图层</label>
            <select className="field-select" value={params.bufferLayer} onChange={(e) => set({ bufferLayer: e.target.value })}>
              {nonEmpty.map((l) => <option key={l.id} value={l.id}>{optLabel(l)}</option>)}
            </select>
          </div>
          <div className="form-row">
            <div className="form-field grow">
              <label>缓冲距离</label>
              <input className="field-input" type="number" min="0.01" step="0.1" value={params.bufferDist}
                onChange={(e) => set({ bufferDist: e.target.value })} />
            </div>
            <div className="form-field w-90">
              <label>单位</label>
              <select className="field-select" value={params.bufferUnit} onChange={(e) => set({ bufferUnit: e.target.value })}>
                <option value="km">千米</option>
                <option value="m">米</option>
              </select>
            </div>
          </div>
          <label className="check-row">
            <input type="checkbox" checked={params.bufferDissolve} onChange={(e) => set({ bufferDissolve: e.target.checked })} />
            <span className="check-box" />
            <span>融合相邻 / 重叠的缓冲区</span>
          </label>
          {layer && <div className="form-hint">将对「{layer.name}」中的 {layer.geojson.features.length} 个要素生成缓冲范围。</div>}
        </>
      );
    }
    if (toolId === 'clip') {
      return (
        <>
          <div className="form-field">
            <label>输入图层</label>
            <select className="field-select" value={params.clipInput} onChange={(e) => set({ clipInput: e.target.value })}>
              {nonEmpty.map((l) => <option key={l.id} value={l.id}>{optLabel(l)}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label>裁剪掩膜（面图层）</label>
            <select className="field-select" value={params.clipMask} onChange={(e) => set({ clipMask: e.target.value })}>
              {polyLayers.map((l) => <option key={l.id} value={l.id}>{optLabel(l)}</option>)}
            </select>
          </div>
          <div className="form-hint">支持点、线、面输入；结果仅保留掩膜多边形内部的部分。</div>
        </>
      );
    }
    if (toolId === 'intersect') {
      return (
        <>
          <div className="form-field">
            <label>面图层 A</label>
            <select className="field-select" value={params.intersectA} onChange={(e) => set({ intersectA: e.target.value })}>
              {polyLayers.map((l) => <option key={l.id} value={l.id}>{optLabel(l)}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label>面图层 B</label>
            <select className="field-select" value={params.intersectB} onChange={(e) => set({ intersectB: e.target.value })}>
              {polyLayers.map((l) => <option key={l.id} value={l.id}>{optLabel(l)}</option>)}
            </select>
          </div>
          <div className="form-hint">输出 A 与 B 重叠部分的几何；可先用缓冲区分析生成第二个面图层。</div>
        </>
      );
    }
    if (toolId === 'erase') {
      return (
        <>
          <div className="form-field">
            <label>输入图层（面）</label>
            <select className="field-select" value={params.eraseInput} onChange={(e) => set({ eraseInput: e.target.value })}>
              {polyLayers.map((l) => <option key={l.id} value={l.id}>{optLabel(l)}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label>擦除图层（面）</label>
            <select className="field-select" value={params.eraseLayer} onChange={(e) => set({ eraseLayer: e.target.value })}>
              {polyLayers.map((l) => <option key={l.id} value={l.id}>{optLabel(l)}</option>)}
            </select>
          </div>
          <div className="form-hint">从输入图层中扣除与擦除图层重叠的区域，保留剩余部分。</div>
        </>
      );
    }
    if (toolId === 'dissolve') {
      return (
        <>
          <div className="form-field">
            <label>面图层</label>
            <select className="field-select" value={params.dissolveLayer}
              onChange={(e) => {
                const layer = layerById(e.target.value);
                const fields = CategoricalFields(layer);
                const pref = fields.find((f) => ['type', 'zone_type', 'landuse', 'zone'].includes(f.key)) || fields[0];
                set({ dissolveLayer: e.target.value, dissolveField: pref ? pref.key : 'all' });
              }}>
              {polyLayers.map((l) => <option key={l.id} value={l.id}>{optLabel(l)}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label>融合字段</label>
            <select className="field-select" value={params.dissolveField} onChange={(e) => set({ dissolveField: e.target.value })}>
              <option value="all">全部融合为一个要素</option>
              {dissolveFields.map((f) => <option key={f.key} value={f.key}>{f.key}（{f.values} 类）</option>)}
            </select>
          </div>
          <div className="form-hint">具有相同字段值的相邻面将合并为一个要素，并记录合并数量。</div>
        </>
      );
    }
    if (toolId === 'stats') {
      return (
        <>
          <div className="form-field">
            <label>点图层</label>
            <select className="field-select" value={params.statsPoints}
              onChange={(e) => {
                const nums = NumericFields(layerById(e.target.value));
                set({ statsPoints: e.target.value, statsField: nums.includes(params.statsField) ? params.statsField : (nums[0] || '') });
              }}>
              {pointLayers.map((l) => <option key={l.id} value={l.id}>{optLabel(l)}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label>面图层</label>
            <select className="field-select" value={params.statsPolygons} onChange={(e) => set({ statsPolygons: e.target.value })}>
              {polyLayers.map((l) => <option key={l.id} value={l.id}>{optLabel(l)}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label>统计字段</label>
            <select className="field-select" value={params.statsField} onChange={(e) => set({ statsField: e.target.value })}>
              <option value="">仅统计点数量</option>
              {numericFields.map((f) => <option key={f} value={f}>{FIELD_TITLES[f] || f}</option>)}
            </select>
          </div>
          <div className="form-hint">逐面统计落入内部的点数量，并计算所选数值字段的均值、极值与标准差。</div>
        </>
      );
    }
    return null;
  }

  return (
    <PanelShell icon={Shapes} title="矢量空间分析" subtitle="Turf.js 驱动的在线矢量分析" accent="#7C3AED" onClose={onClose}>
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
                  {t.id === 'clip' && nonEmpty.length === 0 && <div className="form-warn">当前没有可用图层，请先绘制或加载数据。</div>}
                  <button type="button" className="btn-primary full run-btn" disabled={running || nonEmpty.length === 0} onClick={() => runTool(t.id)}>
                    {running ? <Loader2 size={15} className="spin" /> : <Play size={15} />}
                    {running ? '正在分析…' : `运行${t.title.replace('（Dissolve）', '')}`}
                  </button>
                  {result && result.toolId === t.id && (
                    result.ok ? (
                      <div className="result-card success">
                        <div className="result-head">
                          <CheckCircle2 size={17} />
                          <div><strong>分析完成</strong><span>{result.title}</span></div>
                        </div>
                        <div className="result-stats">
                          <div><span>要素数量</span><b>{result.summary.featureCount}</b></div>
                          {result.summary.areaKm2 > 0 && <div><span>总面积</span><b>{formatAreaKm2(result.summary.areaKm2)}</b></div>}
                          {result.summary.lengthKm > 0 && <div><span>总长度</span><b>{formatLength(result.summary.lengthKm * 1000)}</b></div>}
                          {result.toolId === 'stats' && <div><span>落入点总数</span><b>{result.summary.totalPoints}</b></div>}
                        </div>
                        {result.toolId === 'stats' && result.rows && (
                          <div className="stats-table-wrap">
                            <table className="stats-table">
                              <thead>
                                <tr><th>统计单元</th><th>点数</th><th>均值</th><th>最小</th><th>最大</th></tr>
                              </thead>
                              <tbody>
                                {result.rows.map((r) => (
                                  <tr key={r.name}>
                                    <td title={r.name}>{r.name}</td>
                                    <td>{r.count}</td>
                                    <td>{r.mean != null ? formatNumber(r.mean, 2) : '—'}</td>
                                    <td>{r.min != null ? formatNumber(r.min, 2) : '—'}</td>
                                    <td>{r.max != null ? formatNumber(r.max, 2) : '—'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            <div className="table-note"><Table2 size={12} /> 统计字段：{result.fieldLabel}；已生成分级设色图层</div>
                          </div>
                        )}
                        <div className="result-actions">
                          <button type="button" className="btn-soft sm" onClick={() => onZoomLayer(result.layerId)}>
                            <Crosshair size={13} /> 定位结果图层
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="result-card error">
                        <div className="result-head"><AlertTriangle size={17} /><div><strong>无法完成分析</strong><span>{result.error}</span></div></div>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="panel-note">
        <Info size={13} />
        <span>分析结果将作为新图层添加到「图层」面板，可继续参与后续叠加分析。</span>
      </div>
    </PanelShell>
  );
}

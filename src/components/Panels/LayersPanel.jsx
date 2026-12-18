import React, { useState } from 'react';
import {
  Layers, Eye, EyeOff, Trash2, Crosshair, Lock, Check, ChevronDown, MapPin, Spline, Shapes,
  PenTool, ChartColumn, ChartSpline, FileJson, SlidersHorizontal, ArrowRight, Sparkles, Mountain, Info,
} from 'lucide-react';
import PanelShell from './PanelShell.jsx';
import { BASEMAP_LIST } from '../../lib/basemaps.js';
import { legendGradient, formatLegendNumber } from '../../lib/colormaps.js';

function VectorGlyph({ kind }) {
  const map = {
    zones: Shapes, points: MapPin, streams: Spline, contour: ChartSpline, stats: ChartColumn,
    choropleth: ChartColumn, profile: ChartSpline, draw: PenTool, result: Layers, import: FileJson,
  };
  const Icon = map[kind] || Shapes;
  return <Icon size={17} strokeWidth={2} />;
}

function sourceLabel(layer) {
  if (layer.source === 'demo') return '示范数据';
  if (layer.source === 'draw') return '手绘要素';
  if (layer.source === 'import') return '导入数据';
  if (layer.source === 'contour') return '等值线';
  if (layer.source === 'stats') return '分区统计';
  return '分析结果';
}

export function LegendView({ legend }) {
  if (!legend) return null;
  if (legend.type === 'classes') {
    return (
      <div className="legend-block">
        <div className="legend-bar" style={{ background: legendGradient(legend) }} />
        <div className="legend-classes">
          {legend.classes.map((c) => (
            <div className="legend-class" key={c.label}>
              <i style={{ background: c.color }} />
              <span>{c.label}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (legend.type === 'aspect') {
    return (
      <div className="legend-block">
        <div className="legend-bar" style={{ background: legendGradient(legend) }} />
        <div className="legend-ticks aspect">
          <span>北 0°</span><span>东 90°</span><span>南 180°</span><span>西 270°</span><span>北 360°</span>
        </div>
      </div>
    );
  }
  const digits = legend.digits ?? 1;
  const unit = legend.unit ? ` ${legend.unit}` : '';
  return (
    <div className="legend-block">
      <div className="legend-bar" style={{ background: legendGradient(legend) }} />
      <div className="legend-ticks">
        <span>{formatLegendNumber(legend.min)}</span>
        <span>{formatLegendNumber((legend.min + legend.max) / 2)}</span>
        <span>{formatLegendNumber(legend.max)}{unit}</span>
      </div>
    </div>
  );
}

export default function LayersPanel({
  basemap, onBasemapChange, rasters, vectors, activeRasterId, onToggleRaster, onToggleVector,
  onOpacityRaster, onRemoveLayer, onZoomLayer, onSetActiveRaster, user, onLoginClick, onClose,
}) {
  const [expandedId, setExpandedId] = useState(activeRasterId || null);

  const demoVectors = vectors.filter((v) => v.source === 'demo');
  const drawLayer = vectors.find((v) => v.id === 'draw');
  const userVectors = vectors.filter((v) => v.source !== 'demo' && v.id !== 'draw');
  const hasUserLayers = userVectors.length > 0 || (drawLayer?.geojson?.features?.length || 0) > 0 || rasters.some((r) => r.removable);

  const toggleExpand = (id) => setExpandedId((prev) => (prev === id ? null : id));

  const renderRasterRow = (r) => {
    const open = expandedId === r.id;
    const isActive = r.id === activeRasterId;
    return (
      <div className={`layer-item ${open ? 'open' : ''} ${r.visible ? '' : 'is-hidden'}`} key={r.id}>
        <div className="layer-row" onClick={() => toggleExpand(r.id)} role="button" tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleExpand(r.id); } }}>
          <div className="layer-thumb raster" style={{ background: legendGradient(r.legend) }}>
            <Mountain size={13} color="#fff" strokeWidth={2.4} />
          </div>
          <div className="layer-info">
            <div className="layer-name">
              {r.name}
              {isActive && <span className="mini-tag blue">分析对象</span>}
            </div>
            <div className="layer-sub">
              栅格 · {r.grid.width}×{r.grid.height}
              {r.simulated ? ' · 模拟' : ''}
              {r.removable ? ' · 结果' : ''}
            </div>
          </div>
          <button type="button" className="icon-btn sm" title={r.visible ? '隐藏图层' : '显示图层'}
            onClick={(e) => { e.stopPropagation(); onToggleRaster(r.id); }}>
            {r.visible ? <Eye size={16} /> : <EyeOff size={16} />}
          </button>
          <ChevronDown size={15} className={`chev ${open ? 'rot' : ''}`} />
        </div>
        {open && (
          <div className="layer-detail">
            {r.description && <p className="layer-desc">{r.description}</p>}
            <div className="opacity-row">
              <span>透明度</span>
              <input type="range" min="0" max="1" step="0.02" value={r.opacity}
                onChange={(e) => onOpacityRaster(r.id, Number(e.target.value))} />
              <b>{Math.round(r.opacity * 100)}%</b>
            </div>
            <LegendView legend={r.legend} />
            <div className="layer-detail-actions">
              {isActive ? (
                <span className="active-chip"><Check size={13} /> 当前栅格分析对象</span>
              ) : (
                <button type="button" className="btn-soft sm" onClick={() => onSetActiveRaster(r.id)}>
                  <SlidersHorizontal size={13} /> 设为分析栅格
                </button>
              )}
              <div className="spacer" />
              {r.removable && (
                <button type="button" className="btn-text danger" onClick={() => onRemoveLayer(r.id)}>
                  <Trash2 size={13} /> 移除
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderVectorRow = (v) => {
    const open = expandedId === v.id;
    const count = v.geojson?.features?.length || 0;
    const color = v.style?.color || '#2E8B6E';
    const kind = v.style?.kind;
    return (
      <div className={`layer-item ${open ? 'open' : ''} ${v.visible ? '' : 'is-hidden'}`} key={v.id}>
        <div className="layer-row" onClick={() => toggleExpand(v.id)} role="button" tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleExpand(v.id); } }}>
          <div className="layer-thumb vector" style={{ color, background: `${color}16` }}>
            <VectorGlyph kind={kind} />
          </div>
          <div className="layer-info">
            <div className="layer-name">
              {v.name}
              {v.legend && <span className="mini-tag teal">分级</span>}
            </div>
            <div className="layer-sub">
              {count} 个要素 · {sourceLabel(v)}
            </div>
          </div>
          <button type="button" className="icon-btn sm" title="定位到图层"
            onClick={(e) => { e.stopPropagation(); onZoomLayer(v); }}>
            <Crosshair size={15} />
          </button>
          <button type="button" className="icon-btn sm" title={v.visible ? '隐藏图层' : '显示图层'}
            onClick={(e) => { e.stopPropagation(); onToggleVector(v.id); }}>
            {v.visible ? <Eye size={16} /> : <EyeOff size={16} />}
          </button>
          <ChevronDown size={15} className={`chev ${open ? 'rot' : ''}`} />
        </div>
        {open && (
          <div className="layer-detail">
            {v.description && <p className="layer-desc">{v.description}</p>}
            {v.legend && <LegendView legend={v.legend} />}
            {v.legend && v.legend.unit && <div className="legend-unit">数值单位：{v.legend.unit}</div>}
            <div className="layer-detail-actions">
              <button type="button" className="btn-soft sm" onClick={() => onZoomLayer(v)}>
                <Crosshair size={13} /> 定位到图层
              </button>
              <div className="spacer" />
              {v.removable && (
                <button type="button" className="btn-text danger" onClick={() => onRemoveLayer(v.id)}>
                  <Trash2 size={13} /> 移除
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <PanelShell icon={Layers} title="图层与底图" subtitle="切换底图 · 管理业务图层与结果" accent="#1463FF" onClose={onClose}>
      <section className="panel-section">
        <div className="section-title"><span>底图风格</span><em>4 种</em></div>
        <div className="basemap-grid">
          {BASEMAP_LIST.map((b) => (
            <button type="button" key={b.id} className={`basemap-card ${basemap === b.id ? 'active' : ''}`}
              onClick={() => onBasemapChange(b.id)} aria-pressed={basemap === b.id}>
              <div className="bm-thumb">
                <img src={b.thumb} alt={b.name} draggable="false" />
                {basemap === b.id && <span className="bm-check"><Check size={12} strokeWidth={3} /></span>}
              </div>
              <div className="bm-meta">
                <strong>{b.name}</strong>
                <span>{b.desc}</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="panel-section">
        <div className="section-title"><span>栅格图层</span><em>{rasters.length} 个</em></div>
        <div className="layer-list">{rasters.map(renderRasterRow)}</div>
      </section>

      <section className="panel-section">
        <div className="section-title"><span>矢量图层</span><em>{demoVectors.length + userVectors.length + (drawLayer?.geojson?.features?.length ? 1 : 0)} 个</em></div>
        <div className="layer-list">
          {demoVectors.map(renderVectorRow)}
          {drawLayer && drawLayer.geojson.features.length > 0 && renderVectorRow(drawLayer)}
          {userVectors.map(renderVectorRow)}
        </div>
      </section>

      {!user && (
        <div className="panel-cta-card">
          <div className="cta-icon"><Lock size={16} /></div>
          <div className="cta-text">
            <strong>解锁完整工作区</strong>
            <span>登录后可使用绘制编辑、矢量分析、栅格分析与云端保存</span>
          </div>
          <button type="button" className="btn-primary sm" onClick={onLoginClick}>
            立即登录 <ArrowRight size={14} />
          </button>
        </div>
      )}
      {user && !hasUserLayers && (
        <div className="panel-tip-card">
          <Sparkles size={15} />
          <span>登录成功！从左侧工具栏开始绘制要素或运行空间分析，结果会自动出现在「我的图层」中。</span>
        </div>
      )}
      {user && hasUserLayers && (
        <div className="panel-note">
          <Info size={13} />
          <span>分析结果仅保存在当前会话；点击右上角「保存」可将矢量成果存入云端工作区。</span>
        </div>
      )}
    </PanelShell>
  );
}

import React from 'react';
import {
  PenTool, MapPin, Waypoints, Pentagon, Square, Circle as CircleIcon, PencilRuler, Crosshair,
  Trash2, Download, Eraser, MousePointerClick, Clock, Info,
} from 'lucide-react';
import PanelShell from './PanelShell.jsx';
import { featureMetrics, formatDateTime, featureGeometryKind, featureTypeShort } from '../../lib/geo.js';

const COLORS = [
  { hex: '#1463FF', name: '远山蓝' },
  { hex: '#0D9488', name: '松石绿' },
  { hex: '#F59E0B', name: '琥珀黄' },
  { hex: '#E11D48', name: '山茶红' },
  { hex: '#7C3AED', name: '紫藤' },
  { hex: '#0F172A', name: '墨色' },
];

const TOOLS = [
  { type: 'draw-point', label: '点标记', desc: '采样点 / 地标', icon: MapPin },
  { type: 'draw-line', label: '折线', desc: '路径 / 剖面线', icon: Waypoints },
  { type: 'draw-polygon', label: '多边形', desc: '地块 / 研究区', icon: Pentagon },
  { type: 'draw-rect', label: '矩形', desc: '框选范围', icon: Square },
  { type: 'draw-circle', label: '圆形', desc: '缓冲区 / 影响域', icon: CircleIcon },
];

export default function DrawPanel({
  drawLayer, drawStyle, onStyleChange, activeTool, onStartTool, onStartEdit, onSelectFeature,
  onFocusFeature, onEditFeature, onDeleteFeature, onClearAll, onExportDraw, onClose, selectedFeature,
}) {
  const features = drawLayer?.geojson?.features || [];
  const activeType = activeTool?.type;
  const isEditing = activeType === 'edit';
  const selectedId = selectedFeature?.layerId === 'draw' ? String(selectedFeature.featureId) : null;

  return (
    <PanelShell icon={PenTool} title="绘制与编辑" subtitle="点、线、面要素绘制 · 节点编辑" accent="#1463FF" onClose={onClose}>
      <section className="panel-section">
        <div className="section-title"><span>绘制工具</span><em>单击地图开始</em></div>
        <div className="draw-tool-grid">
          {TOOLS.map((t) => {
            const Icon = t.icon;
            const active = activeType === t.type;
            return (
              <button type="button" key={t.type} className={`draw-tool-card ${active ? 'active' : ''}`}
                onClick={() => onStartTool(t.type)} aria-pressed={active}>
                <span className="dt-icon"><Icon size={19} strokeWidth={2} /></span>
                <strong>{t.label}</strong>
                <em>{t.desc}</em>
                {active && <span className="dt-live">绘制中</span>}
              </button>
            );
          })}
        </div>
        <button type="button" className={`edit-feature-btn ${isEditing ? 'active' : ''}`}
          onClick={onStartEdit} disabled={isEditing || features.length === 0}>
          <span className="ef-icon"><PencilRuler size={17} /></span>
          <span className="ef-text">
            <strong>{isEditing ? '正在编辑节点…' : '编辑选中要素'}</strong>
            <em>{isEditing ? '拖拽地图上的节点，底部工具条可保存或取消' : '先在地图或下方列表中选择一个手绘要素'}</em>
          </span>
        </button>
      </section>

      <section className="panel-section">
        <div className="section-title"><span>要素样式</span><em>实时生效</em></div>
        <div className="style-row">
          <span className="style-label">颜色</span>
          <div className="swatch-row">
            {COLORS.map((c) => (
              <button type="button" key={c.hex} className={`swatch ${drawStyle.color === c.hex ? 'active' : ''}`}
                style={{ background: c.hex }} title={c.name} aria-label={c.name}
                onClick={() => onStyleChange({ color: c.hex })} />
            ))}
          </div>
        </div>
        <div className="opacity-row">
          <span>填充透明度</span>
          <input type="range" min="0.04" max="0.6" step="0.02" value={drawStyle.opacity}
            onChange={(e) => onStyleChange({ opacity: Number(e.target.value) })} />
          <b>{Math.round(drawStyle.opacity * 100)}%</b>
        </div>
        <div className="style-row">
          <span className="style-label">线宽</span>
          <div className="seg-control small">
            {[2, 3, 4].map((w) => (
              <button type="button" key={w} className={drawStyle.weight === w ? 'active' : ''}
                onClick={() => onStyleChange({ weight: w })}>{w} px</button>
            ))}
          </div>
        </div>
      </section>

      <section className="panel-section">
        <div className="section-title">
          <span>我的绘制</span>
          <em>{features.length} 个要素</em>
        </div>
        {features.length === 0 ? (
          <div className="empty-state">
            <div className="empty-art">
              <svg viewBox="0 0 120 74" width="120" height="74" fill="none">
                <path d="M12 56 L36 22 L58 46 L78 16 L108 56" stroke="currentColor" strokeWidth="2" strokeDasharray="6 5" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="36" cy="22" r="4" fill="currentColor" />
                <circle cx="78" cy="16" r="4" fill="currentColor" />
                <circle cx="58" cy="46" r="3" fill="currentColor" opacity=".55" />
              </svg>
            </div>
            <strong>还没有绘制要素</strong>
            <span>选择上方工具，在地图上单击开始绘制</span>
          </div>
        ) : (
          <div className="feature-list">
            {features.map((f) => {
              const kind = featureGeometryKind(f);
              const selected = selectedId === String(f.id);
              const metrics = featureMetrics(f);
              return (
                <div key={f.id} className={`feature-row ${selected ? 'selected' : ''}`} onClick={() => onSelectFeature('draw', f.id)}>
                  <span className={`fr-type ${kind}`} title={featureTypeShort(f.geometry.type)}>
                    {kind === 'point' ? <MapPin size={15} /> : kind === 'line' ? <Waypoints size={15} /> : <Pentagon size={15} />}
                  </span>
                  <div className="fr-info">
                    <strong>{f.properties?.name || '未命名要素'}</strong>
                    <span>{metrics || '点要素'} · {formatDateTime(f.properties?.created_at || f.properties?.updated_at)}</span>
                  </div>
                  <div className="fr-actions">
                    <button type="button" className="icon-btn sm" title="定位并查看"
                      onClick={(e) => { e.stopPropagation(); onFocusFeature(f); }}><Crosshair size={14} /></button>
                    <button type="button" className="icon-btn sm" title="编辑节点"
                      onClick={(e) => { e.stopPropagation(); onEditFeature(f.id); }}><PencilRuler size={14} /></button>
                    <button type="button" className="icon-btn sm danger" title="删除要素"
                      onClick={(e) => { e.stopPropagation(); onDeleteFeature('draw', f.id); }}><Trash2 size={14} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="panel-footer-row">
        <button type="button" className="btn-outline" onClick={onExportDraw} disabled={!features.length}>
          <Download size={15} /> 导出 GeoJSON
        </button>
        <button type="button" className="btn-text danger" onClick={onClearAll} disabled={!features.length}>
          <Eraser size={15} /> 清空全部
        </button>
      </div>

      <div className="panel-note">
        <Info size={13} />
        <span>双击或按 <kbd>Enter</kbd> 结束当前要素；按 <kbd>Esc</kbd> 取消绘制。右键编辑节点可删除顶点。</span>
      </div>
    </PanelShell>
  );
}

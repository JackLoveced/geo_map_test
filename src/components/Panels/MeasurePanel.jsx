import React from 'react';
import { Ruler, LandPlot, Trash2, RefreshCw, MousePointerClick, Info, Loader2 } from 'lucide-react';
import PanelShell from './PanelShell.jsx';
import { formatArea, formatLength, formatNumber } from '../../lib/geo.js';

export default function MeasurePanel({ activeTool, measureResult, onStartTool, onClear, onClose }) {
  const activeType = activeTool?.type;
  const measuring = activeType === 'measure-distance' || activeType === 'measure-area';

  return (
    <PanelShell icon={Ruler} title="测量工具" subtitle="距离与面积量算 · 实时结果反馈" accent="#1463FF" onClose={onClose}>
      <section className="panel-section">
        <div className="measure-tool-grid">
          <button type="button" className={`measure-tool-card ${activeType === 'measure-distance' ? 'active' : ''}`} onClick={() => onStartTool('measure-distance')}>
            <span className="mt-icon"><Ruler size={20} /></span>
            <strong>距离测量</strong>
            <em>沿折线路径量算累计距离</em>
            {activeType === 'measure-distance' && <span className="mt-live"><i /> 测量中</span>}
          </button>
          <button type="button" className={`measure-tool-card ${activeType === 'measure-area' ? 'active' : ''}`} onClick={() => onStartTool('measure-area')}>
            <span className="mt-icon"><LandPlot size={20} /></span>
            <strong>面积测量</strong>
            <em>闭合多边形面积与周长</em>
            {activeType === 'measure-area' && <span className="mt-live"><i /> 测量中</span>}
          </button>
        </div>
      </section>

      {measuring && (
        <div className="measure-live-card">
          <Loader2 size={16} className="spin" />
          <div>
            <strong>{activeType === 'measure-distance' ? '距离测量进行中' : '面积测量进行中'}</strong>
            <span>在地图上单击添加节点，双击或按 Enter 完成测量</span>
          </div>
          <button type="button" className="btn-text danger" onClick={onClear}>取消</button>
        </div>
      )}

      {measureResult ? (
        <section className="panel-section">
          <div className="measure-result-card">
            <div className="mr-label">{measureResult.type === 'distance' ? '累计距离' : '区域面积'}</div>
            <div className="mr-value">
              {measureResult.type === 'distance' ? formatLength(measureResult.totalM) : formatArea(measureResult.areaM2)}
            </div>
            <div className="mr-sub">
              {measureResult.type === 'distance'
                ? `折线路径 · ${measureResult.segments} 段 · ${measureResult.points.length} 个节点`
                : `闭合多边形 · 周长 ${formatLength(measureResult.perimeterM)} · ${measureResult.points.length} 个节点`}
            </div>
            <div className="mr-grid">
              {measureResult.type === 'distance' ? (
                <>
                  <div><span>起点经度</span><b>{measureResult.points[0][0].toFixed(5)}°</b></div>
                  <div><span>起点纬度</span><b>{measureResult.points[0][1].toFixed(5)}°</b></div>
                  <div><span>终点经度</span><b>{measureResult.points[measureResult.points.length - 1][0].toFixed(5)}°</b></div>
                  <div><span>终点纬度</span><b>{measureResult.points[measureResult.points.length - 1][1].toFixed(5)}°</b></div>
                </>
              ) : (
                <>
                  <div><span>面积（公顷）</span><b>{formatNumber(measureResult.areaM2 / 1e4, 2)} ha</b></div>
                  <div><span>面积（平方米）</span><b>{formatNumber(measureResult.areaM2, 0)} m²</b></div>
                  <div><span>折合亩数</span><b>{formatNumber(measureResult.areaM2 / 666.6667, 1)} 亩</b></div>
                  <div><span>周长（米）</span><b>{formatNumber(measureResult.perimeterM, 0)} m</b></div>
                </>
              )}
            </div>
            <div className="mr-actions">
              <button type="button" className="btn-primary sm" onClick={() => onStartTool(measureResult.type === 'distance' ? 'measure-distance' : 'measure-area')}>
                <RefreshCw size={14} /> 重新测量
              </button>
              <button type="button" className="btn-outline sm" onClick={onClear}><Trash2 size={14} /> 清除结果</button>
            </div>
          </div>
        </section>
      ) : (
        !measuring && (
          <div className="empty-state compact">
            <div className="empty-art">
              <svg viewBox="0 0 120 70" width="120" height="70" fill="none">
                <path d="M14 48 L42 20 L72 38 L104 14" stroke="currentColor" strokeWidth="2" strokeDasharray="6 5" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="14" cy="48" r="4" fill="currentColor" />
                <circle cx="42" cy="20" r="4" fill="currentColor" />
                <circle cx="72" cy="38" r="4" fill="currentColor" />
                <circle cx="104" cy="14" r="4" fill="currentColor" />
              </svg>
            </div>
            <strong>选择工具开始测量</strong>
            <span>在地图上单击添加节点，双击或按 Enter 完成</span>
          </div>
        )
      )}

      <div className="panel-tip-list">
        <div><MousePointerClick size={14} /><span>单击地图添加节点，移动鼠标可实时预览距离 / 面积</span></div>
        <div><Info size={14} /><span>距离与面积均基于球面（WGS84 椭球近似）计算，适合小区域量算</span></div>
      </div>
    </PanelShell>
  );
}

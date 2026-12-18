import React, { useRef, useState } from 'react';
import {
  Database, CloudUpload, FileJson, FileDown, Save, FolderOpen, Trash2, Lock, Loader2,
  HardDrive, Layers, CheckCircle2, Info, Map, FileUp, Clock,
} from 'lucide-react';
import PanelShell from './PanelShell.jsx';
import { formatDateTime } from '../../lib/geo.js';

export default function DataPanel({
  user, onLoginClick, savedWorkspaces, onSaveWorkspace, onLoadWorkspace, onDeleteWorkspace,
  onImportFile, importing, onExportDraw, onExportResults, drawCount, resultCount, onClose,
}) {
  const inputRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [loadingId, setLoadingId] = useState(null);
  const [savedFlash, setSavedFlash] = useState(false);

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    try {
      const ok = await onSaveWorkspace(name.trim());
      if (ok === false) return;
      setName('');
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2400);
    } finally {
      setSaving(false);
    }
  }

  async function handleLoad(id) {
    setLoadingId(id);
    try { await onLoadWorkspace(id); } finally { setLoadingId(null); }
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) onImportFile(file);
  }

  function handlePick(e) {
    const file = e.target.files?.[0];
    if (file) onImportFile(file);
    e.target.value = '';
  }

  return (
    <PanelShell icon={Database} title="数据中心" subtitle="导入数据 · 导出成果 · 云端工作区" accent="#0D9488" onClose={onClose}>
      <section className="panel-section">
        <div className="section-title"><span>导入数据</span><em>GeoJSON / GeoTIFF</em></div>
        <div
          className={`dropzone ${dragOver ? 'over' : ''} ${importing ? 'busy' : ''}`}
          onClick={() => !importing && inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          role="button" tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
        >
          {importing ? <Loader2 size={26} className="spin" /> : <CloudUpload size={26} />}
          <strong>{importing ? '正在解析文件…' : '拖拽文件到此处，或点击选择'}</strong>
          <span>支持 GeoJSON 矢量与 GeoTIFF 栅格</span>
          <div className="dz-chips">
            <span><FileJson size={12} /> .geojson / .json</span>
            <span><Map size={12} /> .tif / .tiff</span>
          </div>
        </div>
        <input ref={inputRef} type="file" accept=".geojson,.json,.tif,.tiff,application/json,image/tiff" hidden onChange={handlePick} />
        <div className="form-hint">
          GeoJSON 作为矢量图层加载；GeoTIFF 读取第一波段并重采样至 512 像元以内，支持 EPSG:4326 / 4490 / 3857 / UTM 等坐标系，其余投影将尝试在线解析。
        </div>
      </section>

      <section className="panel-section">
        <div className="section-title"><span>导出成果</span><em>标准 GeoJSON</em></div>
        <div className="export-list">
          <div className="export-row">
            <span className="ex-icon"><FileDown size={17} /></span>
            <div className="ex-text"><strong>我的绘制</strong><span>{drawCount} 个手绘要素 · 点 / 线 / 面</span></div>
            <button type="button" className="btn-outline sm" disabled={!drawCount} onClick={onExportDraw}>导出</button>
          </div>
          <div className="export-row">
            <span className="ex-icon"><Layers size={17} /></span>
            <div className="ex-text"><strong>分析结果图层</strong><span>{resultCount} 个矢量结果图层</span></div>
            <button type="button" className="btn-outline sm" disabled={!resultCount} onClick={onExportResults}>导出</button>
          </div>
        </div>
      </section>

      <section className="panel-section">
        <div className="section-title"><span>我的工作区</span><em>{user ? `${savedWorkspaces.length} 个快照` : '需登录'}</em></div>
        {!user ? (
          <div className="panel-cta-card column">
            <div className="cta-icon"><Lock size={16} /></div>
            <strong>登录后开启云端工作区</strong>
            <span>保存手绘要素、矢量分析结果、底图与地图视图，下次登录可一键恢复。</span>
            <button type="button" className="btn-primary sm" onClick={onLoginClick}>立即登录</button>
          </div>
        ) : (
          <>
            <div className="save-row">
              <input className="field-input" value={name} maxLength={40} placeholder="工作区名称（可选）"
                onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') handleSave(); }} />
              <button type="button" className="btn-primary" disabled={saving} onClick={handleSave}>
                {saving ? <Loader2 size={15} className="spin" /> : <Save size={15} />} 保存
              </button>
            </div>
            {savedFlash && <div className="form-ok"><CheckCircle2 size={12} /> 工作区已保存到云端</div>}
            <div className="ws-list">
              {savedWorkspaces.length === 0 && (
                <div className="ws-empty"><HardDrive size={18} /><span>还没有保存过工作区，点击「保存」创建第一个快照。</span></div>
              )}
              {savedWorkspaces.map((w) => (
                <div className="ws-row" key={w.id}>
                  <span className="ws-icon"><HardDrive size={16} /></span>
                  <div className="ws-info">
                    <strong>{w.name}</strong>
                    <span>
                      {w.summary?.drawCount || 0} 个手绘 · {w.summary?.resultLayers || 0} 个结果图层 · {formatDateTime(w.updatedAt)}
                    </span>
                  </div>
                  <button type="button" className="btn-soft sm" disabled={loadingId === w.id} onClick={() => handleLoad(w.id)}>
                    {loadingId === w.id ? <Loader2 size={13} className="spin" /> : <FolderOpen size={13} />} 加载
                  </button>
                  <button type="button" className="icon-btn sm danger" title="删除快照" onClick={() => onDeleteWorkspace(w.id)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
            <div className="form-hint">工作区保存手绘要素、矢量分析结果、底图与视图；栅格分析结果与上传栅格不随工作区保存。</div>
          </>
        )}
      </section>

      <div className="panel-note">
        <Info size={13} />
        <span>所有空间分析均可在浏览器本地完成；导入的文件仅用于当前会话，不会上传到服务器。</span>
      </div>
    </PanelShell>
  );
}

import React, { useEffect, useState } from 'react';
import { Plus, Minus, Home, LocateFixed, Maximize2, Minimize2, Layers } from 'lucide-react';
import { BASEMAPS } from '../lib/basemaps.js';

export default function RightControls({ mapApiRef, onHome, onLocate, onOpenLayers, basemap, locating }) {
  const [isFull, setIsFull] = useState(false);

  useEffect(() => {
    const onChange = () => setIsFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  const bm = BASEMAPS[basemap] || BASEMAPS.amap;

  return (
    <>
      <div className="map-controls" aria-label="地图控制">
        <div className="ctrl-group">
          <button type="button" className="ctrl-btn" title="放大" aria-label="放大" onClick={() => mapApiRef.current?.zoomIn?.()}>
            <Plus size={19} strokeWidth={2.2} />
          </button>
          <span className="ctrl-sep" />
          <button type="button" className="ctrl-btn" title="缩小" aria-label="缩小" onClick={() => mapApiRef.current?.zoomOut?.()}>
            <Minus size={19} strokeWidth={2.2} />
          </button>
        </div>
        <div className="ctrl-group">
          <button type="button" className="ctrl-btn" title="回到初始视图" aria-label="回到初始视图" onClick={onHome}>
            <Home size={17} />
          </button>
          <span className="ctrl-sep" />
          <button type="button" className={`ctrl-btn ${locating ? 'busy' : ''}`} title="定位到我的位置" aria-label="定位到我的位置" onClick={onLocate}>
            <LocateFixed size={17} className={locating ? 'pulse' : ''} />
          </button>
          <span className="ctrl-sep" />
          <button type="button" className="ctrl-btn" title={isFull ? '退出全屏' : '全屏显示'} aria-label={isFull ? '退出全屏' : '全屏显示'} onClick={toggleFullscreen}>
            {isFull ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>

      <button type="button" className="basemap-fab" onClick={onOpenLayers} title="切换底图与图层" aria-label="切换底图与图层">
        <span className="bf-thumb">
          <img src={bm.thumb} alt={bm.name} draggable="false" />
          <span className="bf-icon"><Layers size={13} /></span>
        </span>
        <span className="bf-label">{bm.name}</span>
      </button>
    </>
  );
}

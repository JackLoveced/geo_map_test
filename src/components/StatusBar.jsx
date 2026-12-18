import React, { useEffect, useState } from 'react';
import { BASEMAPS } from '../lib/basemaps.js';

const DEG = Math.PI / 180;

function niceScale(mpp) {
  const raw = mpp * 78;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / pow;
  const step = norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10;
  const meters = step * pow;
  return { meters, widthPx: Math.max(40, Math.min(110, meters / mpp)) };
}

function scaleLabel(m) {
  if (m >= 1000) return `${Number((m / 1000).toFixed(m >= 10000 ? 0 : 1))} km`;
  return `${Math.round(m)} m`;
}

export default function StatusBar({ cursorRef, viewInfo, basemap }) {
  const [cursor, setCursor] = useState({ lng: 100.16482, lat: 25.69125 });

  useEffect(() => {
    let raf;
    let last = '';
    const tick = () => {
      const c = cursorRef?.current;
      if (c && Number.isFinite(c.lng) && Number.isFinite(c.lat)) {
        const key = `${c.lng.toFixed(5)},${c.lat.toFixed(5)}`;
        if (key !== last) {
          last = key;
          setCursor({ lng: c.lng, lat: c.lat });
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cursorRef]);

  const zoom = viewInfo?.zoom ?? 11.4;
  const lat = viewInfo?.center?.lat ?? 25.7;
  const mpp = (156543.03392 * Math.cos(lat * DEG)) / 2 ** zoom;
  const scale = niceScale(mpp);
  const denom = Math.round((mpp * 96) / 0.0254);
  const bm = BASEMAPS[basemap] || BASEMAPS.amap;

  return (
    <footer className="statusbar">
      <div className="sb-left">
        <span className="sb-live"><i className="pulse-dot" /> 实时预览</span>
        <span className="sb-divider" />
        <span className="sb-item"><em>经度</em> {cursor.lng.toFixed(5)}°E</span>
        <span className="sb-item"><em>纬度</em> {cursor.lat.toFixed(5)}°N</span>
        <span className="sb-divider" />
        <span className="sb-item"><em>缩放</em> {zoom.toFixed(2)}</span>
        <span className="sb-divider" />
        <span className="sb-scale" title={`比例尺 1:${denom.toLocaleString('en-US')}`}>
          <span className="sb-scale-bar" style={{ width: `${scale.widthPx}px` }} />
          <span className="sb-scale-label">{scaleLabel(scale.meters)}</span>
        </span>
        <span className="sb-item sb-ratio">1:{denom.toLocaleString('en-US')}</span>
      </div>
      <div className="sb-right">
        <span className="sb-item"><em>底图</em> {bm.name}</span>
        <span className="sb-crs">{bm.crs} · Web Mercator</span>
        <span className="sb-divider" />
        <span className="sb-attr">{bm.attribution} · 演示数据</span>
      </div>
    </footer>
  );
}

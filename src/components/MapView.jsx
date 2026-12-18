import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  MapPin, Waypoints, Pentagon, Square, Circle as CircleIcon, PencilRuler, Ruler, LandPlot,
  ChartSpline, ScanLine, Eye, Scissors, Check, X,
} from 'lucide-react';
import { BASEMAPS } from '../lib/basemaps.js';
import {
  LANDUSE_COLORS, buildPopupData, createPopupElement, lineLengthM, polygonAreaM2,
  formatLength, formatArea, circlePolygon, featureTitle, typeLabel, featureGeometryKind,
} from '../lib/geo.js';

const TOOL_CONFIG = {
  'draw-point': { title: '点标记', hint: '单击地图放置点要素，可连续添加', icon: MapPin, mode: 'point', keep: true, finishLabel: '完成绘制', noun: '点', color: '#1463FF' },
  'draw-line': { title: '折线绘制', hint: '单击添加节点，双击或按 Enter 结束', icon: Waypoints, mode: 'line', keep: true, finishLabel: '完成绘制', noun: '折线', color: '#1463FF' },
  'draw-polygon': { title: '多边形绘制', hint: '单击添加节点，双击或按 Enter 闭合', icon: Pentagon, mode: 'area', keep: true, finishLabel: '完成绘制', noun: '多边形', color: '#1463FF' },
  'draw-rect': { title: '矩形绘制', hint: '按住鼠标拖拽绘制矩形，可连续绘制', icon: Square, mode: 'rect', keep: true, finishLabel: '完成绘制', noun: '矩形', color: '#1463FF' },
  'draw-circle': { title: '圆形绘制', hint: '按住鼠标从圆心拖拽确定半径，可连续绘制', icon: CircleIcon, mode: 'circle', keep: true, finishLabel: '完成绘制', noun: '圆形', color: '#1463FF' },
  edit: { title: '编辑节点', hint: '拖拽节点调整形状，右键节点可删除', icon: PencilRuler, mode: 'edit', finishLabel: '保存修改', color: '#F59E0B' },
  'measure-distance': { title: '距离测量', hint: '单击添加节点，双击或按 Enter 完成测量', icon: Ruler, mode: 'line', finishLabel: '完成测量', color: '#1463FF' },
  'measure-area': { title: '面积测量', hint: '单击添加节点，双击或按 Enter 闭合并计算面积', icon: LandPlot, mode: 'area', finishLabel: '完成测量', color: '#1463FF' },
  'profile-line': { title: '绘制剖面线', hint: '单击添加节点，双击或按 Enter 生成地形剖面', icon: ChartSpline, mode: 'line', finishLabel: '生成剖面', color: '#E11D48' },
  'zonal-draw': { title: '绘制统计区域', hint: '单击添加节点，双击闭合；可连续绘制多个区域', icon: ScanLine, mode: 'area', keep: true, finishLabel: '完成绘制', noun: '统计区域', color: '#0D9488' },
  'viewshed-point': { title: '选择观察点', hint: '在地图上单击放置观察点', icon: Eye, mode: 'pick', finishLabel: '完成', color: '#16A36A' },
  'clip-draw': { title: '绘制裁剪范围', hint: '单击添加节点，双击闭合并裁剪当前栅格', icon: Scissors, mode: 'area', finishLabel: '完成裁剪', color: '#7C3AED' },
};

function sketchStyle(type) {
  const cfg = TOOL_CONFIG[type] || {};
  const color = cfg.color || '#1463FF';
  const isDraw = type.startsWith('draw');
  return {
    color, weight: 2.6, opacity: 0.96, dashArray: isDraw ? null : '7 5',
    fillColor: color, fillOpacity: isDraw ? 0.16 : 0.13, lineJoin: 'round', lineCap: 'round',
    pane: 'sketchPane', interactive: false,
  };
}

function vertexStyle(type) {
  return {
    radius: 4, color: '#ffffff', weight: 2, opacity: 1,
    fillColor: (TOOL_CONFIG[type] || {}).color || '#1463FF', fillOpacity: 1,
    pane: 'sketchPane', interactive: false,
  };
}

function styleForFeature(layer, feature, isSelected = false) {
  const kind = layer.style?.kind;
  const p = feature?.properties || {};
  const geomType = feature?.geometry?.type;
  if (kind === 'zones') {
    const isLake = p.code === 'LAKE-01' || p.type === '水域';
    const color = p.color || layer.style.color || '#2E8B6E';
    return { color, weight: 1.9, opacity: 0.92, fillColor: color, fillOpacity: isLake ? 0.30 : 0.09 };
  }
  if (kind === 'streams') {
    return { color: layer.style.color || '#2E8FD6', weight: 1.9, opacity: 0.85, dashArray: '8 5', lineCap: 'round', fill: false };
  }
  if (kind === 'draw') {
    return {
      color: layer.style.color || '#1463FF',
      weight: (layer.style.weight || 3) + (isSelected ? 2 : 0),
      opacity: 0.96,
      fillColor: layer.style.color || '#1463FF',
      fillOpacity: Math.min(0.65, (layer.style.fillOpacity ?? 0.24) + (isSelected ? 0.1 : 0)),
      lineJoin: 'round', lineCap: 'round',
    };
  }
  if (kind === 'contour') {
    return { color: layer.style.color || '#7A4B2A', weight: 1.15, opacity: 0.72, fill: false, lineJoin: 'round' };
  }
  if (kind === 'stats' || kind === 'choropleth') {
    return { color: '#ffffff', weight: 1.8, opacity: 0.95, fillColor: p._fill || '#CBD5E1', fillOpacity: 0.74, lineJoin: 'round' };
  }
  if (kind === 'profile') {
    return { color: layer.style.color || '#E11D48', weight: 3, opacity: 0.95, fill: false };
  }
  if (kind === 'result') {
    const color = layer.style.color || '#F59E0B';
    return {
      color, weight: 2.2, opacity: 0.96, fillColor: color, fillOpacity: layer.style.fillOpacity ?? 0.2,
      lineJoin: 'round', dashArray: geomType === 'LineString' ? null : null,
    };
  }
  const color = layer.style.color || '#0EA5A4';
  return { color, weight: 2.2, opacity: 0.95, fillColor: color, fillOpacity: 0.18, lineJoin: 'round' };
}

function pointStyleFor(layer, feature) {
  const kind = layer.style?.kind;
  const p = feature?.properties || {};
  if (kind === 'points') {
    return { radius: 5.8, color: '#ffffff', weight: 1.8, opacity: 1, fillColor: LANDUSE_COLORS[p.landuse] || '#1F8A5B', fillOpacity: 0.96, pane: 'vectorPane' };
  }
  if (kind === 'draw') {
    return { radius: 6.4, color: '#ffffff', weight: 2.2, opacity: 1, fillColor: layer.style.color || '#1463FF', fillOpacity: 1, pane: 'vectorPane' };
  }
  return { radius: 5.8, color: '#ffffff', weight: 1.6, opacity: 1, fillColor: layer.style.color || '#0EA5A4', fillOpacity: 0.95, pane: 'vectorPane' };
}

const PIN_SVG = `<svg viewBox="0 0 36 44" width="36" height="44" xmlns="http://www.w3.org/2000/svg">
  <path d="M18 1.5C9.2 1.5 2 8.6 2 17.3c0 11.4 16 25.2 16 25.2s16-13.8 16-25.2C34 8.6 26.8 1.5 18 1.5z" fill="#1463FF" stroke="#fff" stroke-width="2.5"/>
  <circle cx="18" cy="17" r="6" fill="#fff"/>
</svg>`;

const OBSERVER_SVG = `<div class="observer-pin"><span class="observer-ring"></span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg></div>`;

export default function MapView({
  rasters, vectors, basemap, activeTool, clearNonce, selectedFeature, zonalZones, viewshedPoint,
  searchMarker, mapCommand, homeNonce, homeBounds, panelOpen, cursorRef, mapApiRef,
  onViewChange, onSelectFeature, onDrawComplete, onEditCommit, onToolEnd, onToolCancel,
  onToolComplete, onZonalAdd, onViewshedPick, onClipDraw, onProfileLine, onEditFeature, onDeleteFeature,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const baseLayersRef = useRef([]);
  const rasterRefs = useRef(new Map());
  const vectorRefs = useRef(new Map());
  const transientRef = useRef(null);
  const resultSketchRef = useRef(null);
  const zonalGroupRef = useRef(null);
  const observerRef = useRef(null);
  const searchRef = useRef(null);
  const sketchRef = useRef(null);
  const handlersRef = useRef([]);
  const drawnCountRef = useRef(0);
  const activeToolRef = useRef(activeTool);
  const cbRef = useRef({});
  const propsRef = useRef({});
  const sketchActionsRef = useRef({});
  const clearNonceRef = useRef(clearNonce);
  const initialFitRef = useRef(false);
  const [sketchUI, setSketchUI] = useState(null);
  const [mapReady, setMapReady] = useState(false);

  activeToolRef.current = activeTool;
  propsRef.current = { vectors, selectedFeature, panelOpen, homeBounds, rasters };
  cbRef.current = {
    onSelectFeature, onDrawComplete, onEditCommit, onToolEnd, onToolCancel, onToolComplete,
    onZonalAdd, onViewshedPick, onClipDraw, onProfileLine, onEditFeature, onDeleteFeature, onViewChange,
  };

  // -------------------------------------------------------------------------
  // Map initialisation
  // -------------------------------------------------------------------------
  useEffect(() => {
    const map = L.map(containerRef.current, {
      center: [25.705, 100.155], zoom: 11.4, minZoom: 5, maxZoom: 18, zoomSnap: 0.25,
      zoomDelta: 0.75, wheelPxPerZoomLevel: 110, zoomControl: false, attributionControl: false,
      doubleClickZoom: true, preferCanvas: false, worldCopyJump: false,
    });
    mapRef.current = map;
    map.createPane('rasterPane');
    map.getPane('rasterPane').style.zIndex = '350';
    map.getPane('rasterPane').style.pointerEvents = 'none';
    map.createPane('vectorPane');
    map.getPane('vectorPane').style.zIndex = '420';
    map.createPane('resultSketchPane');
    map.getPane('resultSketchPane').style.zIndex = '455';
    map.createPane('sketchPane');
    map.getPane('sketchPane').style.zIndex = '475';
    transientRef.current = L.layerGroup().addTo(map);
    resultSketchRef.current = L.layerGroup().addTo(map);
    zonalGroupRef.current = L.layerGroup().addTo(map);

    map.on('mousemove', (e) => {
      if (cursorRef) cursorRef.current = { lng: e.latlng.lng, lat: e.latlng.lat };
    });
    const emitView = () => {
      const c = map.getCenter();
      cbRef.current.onViewChange?.({ center: { lat: c.lat, lng: c.lng }, zoom: map.getZoom() });
    };
    map.on('moveend', emitView);
    map.on('zoomend', emitView);
    map.on('click', () => {
      if (!sketchRef.current && !activeToolRef.current) {
        cbRef.current.onSelectFeature?.(null);
      }
    });
    // Never pop up feature cards while drawing / measuring / picking on the map
    map.on('popupopen', (e) => {
      if (sketchRef.current || activeToolRef.current) map.closePopup(e.popup);
    });

    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(containerRef.current);

    mapApiRef.current = {
      map,
      zoomIn: () => map.zoomIn(0.75),
      zoomOut: () => map.zoomOut(0.75),
      fitBounds: (bounds, opts = {}) => map.fitBounds(bounds, opts),
      flyTo: (lat, lng, zoom) => map.flyTo([lat, lng], zoom, { duration: 0.85 }),
      getCenter: () => map.getCenter(),
    };
    setMapReady(true);
    emitView();
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Basemap switching
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    baseLayersRef.current.forEach((lyr) => map.removeLayer(lyr));
    baseLayersRef.current = [];
    const def = BASEMAPS[basemap] || BASEMAPS.amap;
    def.layers.forEach((cfg) => {
      const lyr = L.tileLayer(cfg.url, {
        subdomains: cfg.subdomains || 'abc',
        maxZoom: cfg.maxZoom || 18,
        minZoom: 4,
        className: 'basemap-tiles',
        crossOrigin: false,
        keepBuffer: 4,
        updateWhenZooming: false,
      });
      lyr.addTo(map);
      baseLayersRef.current.push(lyr);
    });
  }, [basemap, mapReady]);

  // Raster overlays
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const seen = new Set();
    rasters.forEach((r) => {
      seen.add(r.id);
      let entry = rasterRefs.current.get(r.id);
      if (!entry || entry.url !== r.url) {
        if (entry?.layer) map.removeLayer(entry.layer);
        const [w, s, e, n] = r.grid.bounds;
        const layer = L.imageOverlay(r.url, [[s, w], [n, e]], {
          pane: 'rasterPane', opacity: r.opacity ?? 0.7, interactive: false, className: 'raster-overlay',
        });
        entry = { layer, url: r.url };
        rasterRefs.current.set(r.id, entry);
      }
      if (r.visible) {
        if (!map.hasLayer(entry.layer)) entry.layer.addTo(map);
        entry.layer.setOpacity(r.opacity ?? 0.7);
      } else if (map.hasLayer(entry.layer)) {
        map.removeLayer(entry.layer);
      }
    });
    for (const [id, entry] of [...rasterRefs.current.entries()]) {
      if (!seen.has(id)) {
        if (map.hasLayer(entry.layer)) map.removeLayer(entry.layer);
        rasterRefs.current.delete(id);
      }
    }
    rasters.forEach((r) => {
      const entry = rasterRefs.current.get(r.id);
      if (entry && map.hasLayer(entry.layer)) entry.layer.bringToFront();
    });
  }, [rasters, mapReady]);

  // Vector layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const seen = new Set();
    vectors.forEach((layer) => {
      seen.add(layer.id);
      let entry = vectorRefs.current.get(layer.id);
      if (!entry || entry.rev !== layer.rev) {
        if (entry?.layer) map.removeLayer(entry.layer);
        entry = buildVectorLayer(map, layer);
        vectorRefs.current.set(layer.id, entry);
      }
      if (layer.visible) {
        if (!map.hasLayer(entry.layer)) entry.layer.addTo(map);
      } else if (map.hasLayer(entry.layer)) {
        map.removeLayer(entry.layer);
      }
    });
    for (const [id, entry] of [...vectorRefs.current.entries()]) {
      if (!seen.has(id)) {
        if (map.hasLayer(entry.layer)) map.removeLayer(entry.layer);
        vectorRefs.current.delete(id);
      }
    }
    // preserve draw order
    vectors.forEach((layer) => {
      const entry = vectorRefs.current.get(layer.id);
      if (entry && map.hasLayer(entry.layer)) {
        entry.layer.eachLayer((l) => { if (l.bringToFront) l.bringToFront(); });
      }
    });
  }, [vectors, mapReady]);

  function buildVectorLayer(map, layer) {
    const entry = { layer: null, rev: layer.rev, byId: new Map() };
    const geo = L.geoJSON(layer.geojson, {
      pane: 'vectorPane',
      style: (feature) => styleForFeature(layer, feature, false),
      pointToLayer: (feature, latlng) => L.circleMarker(latlng, pointStyleFor(layer, feature)),
      onEachFeature: (feature, lyr) => {
        if (feature.id == null) feature.id = `${layer.id}_${entry.byId.size + 1}`;
        entry.byId.set(String(feature.id), lyr);
        const kind = layer.style?.kind;
        const p = feature.properties || {};
        const title = featureTitle(feature, typeLabel(feature.geometry?.type));
        // Tooltips
        if (kind === 'zones') {
          const isLake = p.code === 'LAKE-01' || p.type === '水域';
          lyr.bindTooltip(p.label || p.name || title, {
            permanent: true, direction: 'center', className: `zone-label${isLake ? ' lake-label' : ''}`,
            interactive: false, opacity: 1,
          });
        } else if (kind === 'stats' || kind === 'choropleth') {
          lyr.bindTooltip(p.zone_name || title, {
            permanent: true, direction: 'center', className: 'stat-label', interactive: false, opacity: 1,
          });
        } else if (kind === 'contour') {
          lyr.bindTooltip(`等高线 ${p.label || p.elevation || ''}`, { sticky: true, className: 'geo-tip', opacity: 1 });
        } else if (kind === 'points') {
          lyr.bindTooltip(`${p.id || ''} · ${p.landuse || '采样点'} · SOC ${p.soc ?? '—'} g/kg`, { sticky: true, className: 'geo-tip', opacity: 1 });
        } else if (kind === 'draw') {
          lyr.bindTooltip(title, { sticky: true, className: 'geo-tip', opacity: 1 });
        } else if (kind === 'streams') {
          lyr.bindTooltip(title, { sticky: true, className: 'geo-tip', opacity: 1 });
        } else {
          lyr.bindTooltip(title, { sticky: true, className: 'geo-tip', opacity: 1 });
        }
        // Popup
        const data = buildPopupData(layer, feature);
        const el = createPopupElement({
          data,
          onDelete: kind === 'draw' ? () => {
            map.closePopup();
            cbRef.current.onDeleteFeature?.(layer.id, feature.id);
          } : null,
          onEdit: kind === 'draw' ? () => {
            map.closePopup();
            cbRef.current.onEditFeature?.(layer.id, feature.id);
          } : null,
        });
        lyr.bindPopup(el, {
          className: 'geo-popup', closeButton: true, maxWidth: 320, minWidth: 236,
          offset: L.point(0, featureGeometryKind(feature) === 'point' ? -8 : 0),
          autoPan: true, autoPanPaddingTopLeft: L.point(430, 96), autoPanPaddingBottomRight: L.point(86, 76),
        });
        // Open popups manually so that Leaflet's built-in click handler (which calls
        // stopPropagation) does not swallow map clicks while drawing / measuring.
        if (lyr._openPopup) lyr.off('click', lyr._openPopup, lyr);
        lyr.on('click', (e) => {
          if (sketchRef.current || activeToolRef.current) return;
          L.DomEvent.stopPropagation(e);
          cbRef.current.onSelectFeature?.(layer.id, feature.id);
          lyr.openPopup();
        });
      },
    });
    entry.layer = geo;
    return entry;
  }

  // Selection highlight + open popup when selected from a panel
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const drawLayer = propsRef.current.vectors.find((v) => v.id === 'draw');
    const drawEntry = vectorRefs.current.get('draw');
    if (drawEntry && drawLayer && map.hasLayer(drawEntry.layer)) {
      const selId = selectedFeature?.layerId === 'draw' ? String(selectedFeature.featureId) : null;
      drawEntry.layer.eachLayer((l) => {
        if (!l.feature) return;
        const on = String(l.feature.id) === selId;
        l.setStyle(styleForFeature(drawLayer, l.feature, on));
        if (l.setRadius && l.feature.geometry?.type === 'Point') l.setRadius(on ? 8.4 : 6.4);
      });
    }
    if (!selectedFeature) return;
    const entry = vectorRefs.current.get(selectedFeature.layerId);
    if (!entry || !map.hasLayer(entry.layer)) return;
    const target = entry.byId.get(String(selectedFeature.featureId));
    if (target) {
      const t = setTimeout(() => {
        if (mapRef.current && map.hasLayer(entry.layer)) target.openPopup();
      }, 40);
      return () => clearTimeout(t);
    }
  }, [selectedFeature, vectors, mapReady]);

  // Fit home / initial view
  function fitHome(animate = true) {
    const map = mapRef.current;
    const { homeBounds, panelOpen: po } = propsRef.current;
    if (!map || !homeBounds) return;
    const narrow = window.innerWidth < 980;
    map.fitBounds(homeBounds, {
      paddingTopLeft: [narrow ? 76 : po ? 438 : 92, 88],
      paddingBottomRight: [narrow ? 60 : 86, 72],
      maxZoom: 13.4, animate, duration: 0.8,
    });
  }
  useEffect(() => {
    if (!mapReady || !homeBounds) return;
    if (initialFitRef.current) return;
    initialFitRef.current = true;
    setTimeout(() => fitHome(false), 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, homeBounds]);
  useEffect(() => {
    if (!homeNonce || !mapReady) return;
    fitHome(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeNonce]);

  // Commands from app (zoom to layer, search fly, workspace restore)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !mapCommand) return;
    if (mapCommand.type === 'fitBounds' && mapCommand.bounds) {
      const po = propsRef.current.panelOpen;
      const b = mapCommand.bounds;
      const isTiny = Math.abs(b[1][0] - b[0][0]) < 1e-6 && Math.abs(b[1][1] - b[0][1]) < 1e-6;
      if (isTiny) {
        map.flyTo(b[0], mapCommand.zoom || 15, { duration: 0.85 });
      } else {
        map.fitBounds(b, {
          paddingTopLeft: [po ? 438 : 92, 92], paddingBottomRight: [90, 80],
          maxZoom: mapCommand.maxZoom || 15.2, animate: true, duration: 0.8,
        });
      }
    } else if (mapCommand.type === 'flyTo') {
      const zoom = mapCommand.zoom || 14;
      let lng = mapCommand.lng;
      if (mapCommand.offsetPanel !== false && propsRef.current.panelOpen) {
        lng -= (190 * 360) / (256 * 2 ** zoom);
      }
      map.flyTo([mapCommand.lat, lng], zoom, { duration: 0.9 });
    } else if (mapCommand.type === 'setView') {
      map.setView([mapCommand.lat, mapCommand.lng], mapCommand.zoom || 12, { animate: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapCommand?.nonce, mapReady]);

  // Search marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (searchRef.current) { map.removeLayer(searchRef.current); searchRef.current = null; }
    if (!searchMarker) return;
    const icon = L.divIcon({ className: 'search-pin-wrap', html: PIN_SVG, iconSize: [36, 44], iconAnchor: [18, 42], popupAnchor: [0, -36] });
    const marker = L.marker([searchMarker.lat, searchMarker.lng], { icon, zIndexOffset: 1200 });
    const el = document.createElement('div');
    el.className = 'search-popup-card';
    el.innerHTML = `
      <div class="sp-cat">${searchMarker.category || '地点'}</div>
      <div class="sp-name">${searchMarker.name}</div>
      <div class="sp-desc">${searchMarker.desc || ''}</div>
      <div class="sp-coord">${Number(searchMarker.lng).toFixed(5)}°E, ${Number(searchMarker.lat).toFixed(5)}°N</div>`;
    marker.bindPopup(el, { className: 'geo-popup search-popup', closeButton: true, maxWidth: 280, offset: L.point(0, 0), autoPan: false });
    marker.addTo(map);
    searchRef.current = marker;
    const t = setTimeout(() => {
      if (searchRef.current && mapRef.current) marker.openPopup();
    }, 820);
    return () => clearTimeout(t);
  }, [searchMarker, mapReady]);

  // Viewshed observer marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (observerRef.current) { map.removeLayer(observerRef.current); observerRef.current = null; }
    if (!viewshedPoint) return;
    const icon = L.divIcon({ className: 'observer-wrap', html: OBSERVER_SVG, iconSize: [34, 34], iconAnchor: [17, 17] });
    const m = L.marker([viewshedPoint.lat, viewshedPoint.lng], { icon, zIndexOffset: 1100, interactive: false }).addTo(map);
    observerRef.current = m;
  }, [viewshedPoint, mapReady]);

  // Zonal statistics zones overlay
  useEffect(() => {
    const map = mapRef.current;
    const grp = zonalGroupRef.current;
    if (!map || !grp || !mapReady) return;
    grp.clearLayers();
    if (!zonalZones || !zonalZones.length) return;
    const geo = L.geoJSON({ type: 'FeatureCollection', features: zonalZones }, {
      pane: 'resultSketchPane',
      interactive: false,
      style: { color: '#0D9488', weight: 2.2, dashArray: '6 4', fillColor: '#0D9488', fillOpacity: 0.12 },
      onEachFeature: (feature, lyr) => {
        lyr.bindTooltip(feature.properties?.name || '统计区域', {
          permanent: true, direction: 'center', className: 'zonal-label', interactive: false, opacity: 1,
        });
      },
    });
    grp.addLayer(geo);
  }, [zonalZones, mapReady]);

  // Clear static sketch overlays when requested by the app
  useEffect(() => {
    if (clearNonceRef.current === clearNonce) return;
    clearNonceRef.current = clearNonce;
    resultSketchRef.current?.clearLayers();
  }, [clearNonce]);

  // -------------------------------------------------------------------------
  // Sketch engine
  // -------------------------------------------------------------------------
  function clearTransient() {
    transientRef.current?.clearLayers();
  }

  function cleanupHandlers() {
    const map = mapRef.current;
    if (map) {
      handlersRef.current.forEach(({ event, fn }) => map.off(event, fn));
    }
    handlersRef.current = [];
    if (map) {
      map.doubleClickZoom.enable();
      map.dragging.enable();
      map.getContainer().classList.remove('is-drawing');
    }
  }

  function bind(event, fn) {
    const map = mapRef.current;
    map.on(event, fn);
    handlersRef.current.push({ event, fn });
  }

  function setupLineLayers(s) {
    const style = sketchStyle(s.type);
    s.previewPoly = L.polygon([], style);
    s.previewLine = L.polyline([], style);
    transientRef.current.addLayer(s.previewPoly);
    transientRef.current.addLayer(s.previewLine);
    s.markers = [];
  }

  function updatePreview(s, cursor) {
    if (!s || !s.previewLine) return;
    const pts = s.pts;
    if (s.mode === 'line') {
      s.previewLine.setLatLngs(cursor ? [...pts, cursor] : pts);
      s.previewPoly.setLatLngs([]);
    } else {
      if (!pts.length) { s.previewLine.setLatLngs([]); s.previewPoly.setLatLngs([]); }
      else if (pts.length === 1) { s.previewLine.setLatLngs(cursor ? [pts[0], cursor] : [pts[0]]); s.previewPoly.setLatLngs([]); }
      else {
        s.previewLine.setLatLngs([]);
        s.previewPoly.setLatLngs(cursor ? [...pts, cursor] : pts);
      }
    }
  }

  function updateLineUI(s, cursor) {
    const cfg = TOOL_CONFIG[s.type];
    const pts = s.pts || [];
    const arr = cursor && pts.length ? [...pts, cursor] : pts;
    const coords = arr.map((p) => [p.lng, p.lat]);
    const stats = [];
    let canFinish = false;
    if (cfg.mode === 'line') {
      if (coords.length >= 2) {
        const len = lineLengthM(coords);
        if (s.type === 'measure-distance') {
          stats.push({ label: '距离', value: formatLength(len) });
          stats.push({ label: '节点', value: `${pts.length}` });
        } else {
          stats.push({ label: '长度', value: formatLength(len) });
          stats.push({ label: '节点', value: `${pts.length}` });
        }
      }
      canFinish = pts.length >= 2;
    } else {
      if (coords.length >= 3) {
        const ring = [...coords, coords[0]];
        const area = polygonAreaM2(ring);
        const per = lineLengthM(ring);
        if (s.type === 'measure-area') {
          stats.push({ label: '面积', value: formatArea(area) });
          stats.push({ label: '周长', value: formatLength(per) });
        } else if (s.type === 'zonal-draw' || s.type === 'clip-draw') {
          stats.push({ label: '面积', value: formatArea(area) });
          stats.push({ label: '节点', value: `${pts.length}` });
        } else {
          stats.push({ label: '面积', value: formatArea(area) });
          stats.push({ label: '节点', value: `${pts.length}` });
        }
      } else if (coords.length === 2) {
        stats.push({ label: '边长', value: formatLength(lineLengthM(coords)) });
        stats.push({ label: '节点', value: `${pts.length}` });
      } else if (coords.length === 1) {
        stats.push({ label: '节点', value: '1' });
      }
      canFinish = pts.length >= 3;
    }
    if (cfg.keep && drawnCountRef.current > 0 && pts.length === 0) {
      canFinish = true;
    }
    let hint = cfg.hint;
    if (cfg.keep && drawnCountRef.current > 0 && pts.length === 0) {
      hint = `已添加 ${drawnCountRef.current} 个${cfg.noun}，继续绘制或点击「${cfg.finishLabel}」结束`;
    }
    setSketchUI((prev) => ({
      ...(prev || {}), title: cfg.title, hint, stats, canFinish, finishLabel: cfg.finishLabel, icon: cfg.icon, tone: cfg.color,
    }));
  }

  function resetLineSketch(s) {
    clearTransient();
    s.pts = [];
    s.cursor = null;
    setupLineLayers(s);
    updateLineUI(s, null);
  }

  function emitDraw(feature) {
    cbRef.current.onDrawComplete?.(feature);
    drawnCountRef.current += 1;
  }

  function finishLineLike() {
    const map = mapRef.current;
    const s = sketchRef.current;
    if (!map || !s) return;
    const cfg = TOOL_CONFIG[s.type];
    const pts = s.pts;
    const coords = pts.map((p) => [Number(p.lng.toFixed(6)), Number(p.lat.toFixed(6))]);
    if (cfg.mode === 'line') {
      if (coords.length < 2) return;
      if (s.type === 'draw-line') {
        emitDraw({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
        resetLineSketch(s);
        return;
      }
      const totalM = lineLengthM(coords);
      const isProfile = s.type === 'profile-line';
      const line = L.polyline(pts, {
        color: isProfile ? '#E11D48' : '#1463FF', weight: 3, opacity: 0.95,
        pane: 'resultSketchPane', interactive: false,
      });
      line.bindTooltip(isProfile ? `剖面线 · ${formatLength(totalM)}` : `测量距离 ${formatLength(totalM)}`, { sticky: true, className: 'geo-tip', opacity: 1 });
      resultSketchRef.current.addLayer(line);
      cleanupHandlers();
      clearTransient();
      sketchRef.current = null;
      setSketchUI(null);
      if (isProfile) cbRef.current.onProfileLine?.(coords);
      else cbRef.current.onToolComplete?.('measure-distance', { type: 'distance', totalM, segments: coords.length - 1, points: coords });
      return;
    }
    // area modes
    if (coords.length < 3) return;
    const ring = [...coords, coords[0]];
    const feature = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
    if (s.type === 'draw-polygon') {
      emitDraw(feature);
      resetLineSketch(s);
      return;
    }
    if (s.type === 'zonal-draw') {
      zonalCountRef.current += 1;
      cbRef.current.onZonalAdd?.(feature);
      resetLineSketch(s);
      const n = zonalCountRef.current;
      setSketchUI((prev) => prev ? {
        ...prev,
        hint: `已添加 ${n} 个统计区域，可继续绘制，点击「完成绘制」或按 Esc 结束`,
        canFinish: true, stats: [],
      } : prev);
      return;
    }
    if (s.type === 'measure-area') {
      const areaM2 = polygonAreaM2(ring);
      const perimeter = lineLengthM(ring);
      const poly = L.polygon(pts, {
        color: '#1463FF', weight: 2.5, opacity: 0.95, fillColor: '#1463FF', fillOpacity: 0.16,
        pane: 'resultSketchPane', interactive: false,
      });
      poly.bindTooltip(`测量面积 ${formatArea(areaM2)}`, { sticky: true, className: 'geo-tip', opacity: 1 });
      resultSketchRef.current.addLayer(poly);
      cleanupHandlers();
      clearTransient();
      sketchRef.current = null;
      setSketchUI(null);
      cbRef.current.onToolComplete?.('measure-area', { type: 'area', areaM2, perimeterM: perimeter, points: coords });
      return;
    }
    if (s.type === 'clip-draw') {
      const outline = L.polygon(pts, {
        color: '#7C3AED', weight: 2, dashArray: '6 4', fillColor: '#7C3AED', fillOpacity: 0.08,
        pane: 'resultSketchPane', interactive: false,
      });
      resultSketchRef.current.addLayer(outline);
      cleanupHandlers();
      clearTransient();
      sketchRef.current = null;
      setSketchUI(null);
      cbRef.current.onClipDraw?.(feature);
    }
  }

  const zonalCountRef = useRef(0);

  function emitPoint(ll) {
    emitDraw({
      type: 'Feature', properties: {},
      geometry: { type: 'Point', coordinates: [Number(ll.lng.toFixed(6)), Number(ll.lat.toFixed(6))] },
    });
    const cfg = TOOL_CONFIG['draw-point'];
    setSketchUI((prev) => prev ? {
      ...prev,
      hint: `已添加 ${drawnCountRef.current} 个点，继续单击放置或点击「完成绘制」结束`,
      canFinish: true, stats: [{ label: '已添加', value: `${drawnCountRef.current} 个` }],
    } : prev);
  }

  function updateShapeUI(s, extra) {
    const cfg = TOOL_CONFIG[s.type];
    setSketchUI((prev) => prev ? { ...prev, stats: extra.stats, hint: extra.hint || cfg.hint } : prev);
  }

  function startTool(type) {
    const map = mapRef.current;
    if (!map) return;
    cleanupHandlers();
    clearTransient();
    resultSketchRef.current?.clearLayers();
    drawnCountRef.current = 0;
    zonalCountRef.current = 0;
    sketchRef.current = null;
    const cfg = TOOL_CONFIG[type];
    if (!cfg) return;
    map.doubleClickZoom.disable();
    map.getContainer().classList.add('is-drawing');
    if (type === 'edit') { beginEdit(); return; }

    const s = { type, mode: cfg.mode, active: true, pts: [], markers: [], cursor: null, dragging: false, start: null, preview: null };
    sketchRef.current = s;
    setSketchUI({
      title: cfg.title, hint: cfg.hint, stats: [], canFinish: false,
      finishLabel: cfg.finishLabel, icon: cfg.icon, tone: cfg.color,
    });

    if (cfg.mode === 'rect' || cfg.mode === 'circle') map.dragging.disable();

    if (cfg.mode === 'point' || cfg.mode === 'pick') {
      bind('click', (e) => {
        if (!sketchRef.current || sketchRef.current !== s) return;
        if (e.originalEvent && e.originalEvent.detail > 1) return;
        if (cfg.mode === 'point') {
          emitPoint(e.latlng);
        } else {
          const ll = e.latlng;
          const m = L.circleMarker(ll, {
            radius: 7, color: '#fff', weight: 2.5, fillColor: cfg.color, fillOpacity: 1, pane: 'sketchPane', interactive: false,
          });
          transientRef.current.addLayer(m);
          cbRef.current.onViewshedPick?.({ lng: Number(ll.lng.toFixed(6)), lat: Number(ll.lat.toFixed(6)) });
        }
      });
      return;
    }

    if (cfg.mode === 'line' || cfg.mode === 'area') {
      setupLineLayers(s);
      bind('click', (e) => {
        if (!sketchRef.current || sketchRef.current !== s) return;
        if (e.originalEvent && e.originalEvent.detail > 1) return;
        const ll = e.latlng;
        if (s.pts.length) {
          const prev = s.pts[s.pts.length - 1];
          const p1 = map.latLngToContainerPoint(prev);
          const p2 = map.latLngToContainerPoint(ll);
          if (p1.distanceTo(p2) < 4) return;
        }
        s.pts.push(ll);
        const vm = L.circleMarker(ll, vertexStyle(type));
        transientRef.current.addLayer(vm);
        if (vm.bringToFront) vm.bringToFront();
        s.markers.push(vm);
        updatePreview(s, s.cursor || ll);
        updateLineUI(s, s.cursor || ll);
      });
      bind('mousemove', (e) => {
        if (!sketchRef.current || sketchRef.current !== s) return;
        s.cursor = e.latlng;
        updatePreview(s, e.latlng);
        updateLineUI(s, e.latlng);
      });
      bind('dblclick', () => {
        if (!sketchRef.current || sketchRef.current !== s) return;
        const min = cfg.mode === 'line' ? 2 : 3;
        if (s.pts.length >= min) finishLineLike();
        else {
          setSketchUI((prev) => prev ? { ...prev, hint: `至少需要 ${min} 个节点才能完成，请继续单击添加` } : prev);
        }
      });
      return;
    }

    if (cfg.mode === 'rect') {
      bind('mousedown', (e) => {
        if (!sketchRef.current || sketchRef.current !== s) return;
        if (e.originalEvent && e.originalEvent.button !== 0) return;
        clearTransient();
        s.markers = [];
        s.start = e.latlng;
        s.dragging = true;
        s.preview = L.rectangle(L.latLngBounds(e.latlng, e.latlng), sketchStyle(type));
        transientRef.current.addLayer(s.preview);
        updateShapeUI(s, { stats: [{ label: '面积', value: '0 m²' }, { label: '提示', value: '拖拽中…' }] });
      });
      bind('mousemove', (e) => {
        if (!sketchRef.current || sketchRef.current !== s || !s.dragging || !s.start) return;
        const bounds = L.latLngBounds(s.start, e.latlng);
        s.preview.setBounds(bounds);
        const w = map.distance(L.latLng(s.start.lat, s.start.lng), L.latLng(s.start.lat, e.latlng.lng));
        const h = map.distance(L.latLng(s.start.lat, s.start.lng), L.latLng(e.latlng.lat, s.start.lng));
        updateShapeUI(s, { stats: [{ label: '面积', value: formatArea(w * h) }, { label: '宽 × 高', value: `${formatLength(w)} × ${formatLength(h)}` }] });
      });
      bind('mouseup', (e) => {
        if (!sketchRef.current || sketchRef.current !== s || !s.dragging) return;
        s.dragging = false;
        const start = s.start;
        if (!start) return;
        const bounds = L.latLngBounds(start, e.latlng);
        const sw = bounds.getSouthWest(), ne = bounds.getNorthEast();
        const w = map.distance(L.latLng(start.lat, start.lng), L.latLng(start.lat, e.latlng.lng));
        const h = map.distance(L.latLng(start.lat, start.lng), L.latLng(e.latlng.lat, start.lng));
        clearTransient();
        s.preview = null; s.start = null; s.markers = [];
        if (w < 2 || h < 2) {
          setSketchUI((prev) => prev ? { ...prev, stats: [], hint: cfg.hint } : prev);
          return;
        }
        const ring = [
          [Number(sw.lng.toFixed(6)), Number(sw.lat.toFixed(6))],
          [Number(ne.lng.toFixed(6)), Number(sw.lat.toFixed(6))],
          [Number(ne.lng.toFixed(6)), Number(ne.lat.toFixed(6))],
          [Number(sw.lng.toFixed(6)), Number(ne.lat.toFixed(6))],
          [Number(sw.lng.toFixed(6)), Number(sw.lat.toFixed(6))],
        ];
        emitDraw({ type: 'Feature', properties: { shape: 'rect' }, geometry: { type: 'Polygon', coordinates: [ring] } });
        setSketchUI((prev) => prev ? {
          ...prev, stats: [], hint: `已添加 ${drawnCountRef.current} 个矩形，继续拖拽绘制或点击「完成绘制」结束`, canFinish: true,
        } : prev);
      });
      return;
    }

    if (cfg.mode === 'circle') {
      bind('mousedown', (e) => {
        if (!sketchRef.current || sketchRef.current !== s) return;
        if (e.originalEvent && e.originalEvent.button !== 0) return;
        clearTransient();
        s.markers = [];
        s.start = e.latlng;
        s.dragging = true;
        s.preview = L.circle(e.latlng, { radius: 1, ...sketchStyle(type) });
        transientRef.current.addLayer(s.preview);
        updateShapeUI(s, { stats: [{ label: '半径', value: '0 m' }, { label: '提示', value: '拖拽中…' }] });
      });
      bind('mousemove', (e) => {
        if (!sketchRef.current || sketchRef.current !== s || !s.dragging || !s.start) return;
        const r = map.distance(s.start, e.latlng);
        s.preview.setRadius(Math.max(1, r));
        updateShapeUI(s, { stats: [{ label: '半径', value: formatLength(r) }, { label: '面积', value: formatArea(Math.PI * r * r) }] });
      });
      bind('mouseup', (e) => {
        if (!sketchRef.current || sketchRef.current !== s || !s.dragging) return;
        s.dragging = false;
        const start = s.start;
        if (!start) return;
        const r = map.distance(start, e.latlng);
        clearTransient();
        s.preview = null; s.start = null; s.markers = [];
        if (r < 2) {
          setSketchUI((prev) => prev ? { ...prev, stats: [], hint: cfg.hint } : prev);
          return;
        }
        const feat = circlePolygon({ lat: start.lat, lng: start.lng }, r, 72);
        feat.geometry.coordinates[0] = feat.geometry.coordinates[0].map((c) => [Number(c[0].toFixed(6)), Number(c[1].toFixed(6))]);
        feat.properties = { shape: 'circle', radius_m: Math.round(r) };
        emitDraw(feat);
        setSketchUI((prev) => prev ? {
          ...prev, stats: [], hint: `已添加 ${drawnCountRef.current} 个圆形，继续拖拽绘制或点击「完成绘制」结束`, canFinish: true,
        } : prev);
      });
    }
  }

  // -------------------------------------------------------------------------
  // Edit engine
  // -------------------------------------------------------------------------
  function beginEdit() {
    const map = mapRef.current;
    const { vectors: vs, selectedFeature: sel } = propsRef.current;
    const drawLayer = vs.find((v) => v.id === 'draw');
    const feature = drawLayer?.geojson.features.find((f) => String(f.id) === String(sel?.featureId));
    if (!feature) {
      cleanupHandlers();
      cbRef.current.onToolCancel?.();
      return;
    }
    const type = feature.geometry.type;
    const g = feature.geometry;
    const pts = type === 'Point'
      ? [L.latLng(g.coordinates[1], g.coordinates[0])]
      : type === 'Polygon'
        ? g.coordinates[0].slice(0, -1).map((c) => L.latLng(c[1], c[0]))
        : g.coordinates.map((c) => L.latLng(c[1], c[0]));
    const color = drawLayer.style.color || '#1463FF';
    const s = { type: 'edit', mode: 'edit', active: true, feature, geomType: type, pts, handles: [], preview: null };
    sketchRef.current = s;
    if (type === 'Point') {
      s.preview = L.circleMarker(pts[0], { radius: 7.4, color: '#fff', weight: 2.5, fillColor: color, fillOpacity: 1, pane: 'sketchPane', interactive: false });
    } else if (type === 'Polygon') {
      s.preview = L.polygon(pts, { color, weight: 3, opacity: 0.95, fillColor: color, fillOpacity: 0.22, dashArray: '6 4', pane: 'sketchPane', interactive: false });
    } else {
      s.preview = L.polyline(pts, { color, weight: 3, opacity: 0.95, dashArray: '6 4', pane: 'sketchPane', interactive: false });
    }
    transientRef.current.addLayer(s.preview);
    refreshEditHandles(s);
    updateEditUI(s);
  }

  function updateEditUI(s) {
    const stats = [];
    if (s.geomType === 'Point') {
      stats.push({ label: '经度', value: s.pts[0].lng.toFixed(5) });
      stats.push({ label: '纬度', value: s.pts[0].lat.toFixed(5) });
    } else if (s.geomType === 'Polygon') {
      const coords = s.pts.map((p) => [p.lng, p.lat]);
      const ring = [...coords, coords[0]];
      stats.push({ label: '面积', value: formatArea(polygonAreaM2(ring)) });
      stats.push({ label: '节点', value: `${s.pts.length}` });
    } else {
      const coords = s.pts.map((p) => [p.lng, p.lat]);
      stats.push({ label: '长度', value: formatLength(lineLengthM(coords)) });
      stats.push({ label: '节点', value: `${s.pts.length}` });
    }
    const cfg = TOOL_CONFIG.edit;
    setSketchUI({
      title: cfg.title, hint: cfg.hint, stats, canFinish: true, finishLabel: cfg.finishLabel, icon: cfg.icon, tone: cfg.color,
    });
  }

  function refreshEditHandles(s) {
    s.handles.forEach((h) => transientRef.current.removeLayer(h));
    s.handles = [];
    const icon = L.divIcon({ className: 'edit-handle', html: '<span></span>', iconSize: [16, 16], iconAnchor: [8, 8] });
    s.pts.forEach((pt, idx) => {
      const marker = L.marker(pt, { icon, draggable: true, autoPan: true, zIndexOffset: 1500, pane: 'sketchPane' });
      marker.on('drag', () => {
        s.pts[idx] = marker.getLatLng();
        if (s.geomType === 'Point') s.preview.setLatLng(s.pts[0]);
        else if (s.geomType === 'Polygon') s.preview.setLatLngs(s.pts);
        else s.preview.setLatLngs(s.pts);
        updateEditUI(s);
      });
      marker.on('click', (e) => L.DomEvent.stopPropagation(e));
      marker.on('contextmenu', (e) => {
        L.DomEvent.stopPropagation(e);
        L.DomEvent.preventDefault(e);
        if (s.geomType === 'LineString' && s.pts.length <= 2) {
          setSketchUI((prev) => prev ? { ...prev, hint: '折线至少需要保留 2 个节点' } : prev);
          return;
        }
        if (s.geomType === 'Polygon' && s.pts.length <= 3) {
          setSketchUI((prev) => prev ? { ...prev, hint: '多边形至少需要保留 3 个节点' } : prev);
          return;
        }
        if (s.geomType === 'Point') return;
        s.pts.splice(idx, 1);
        if (s.geomType === 'Polygon') s.preview.setLatLngs(s.pts); else s.preview.setLatLngs(s.pts);
        refreshEditHandles(s);
        updateEditUI(s);
      });
      marker.addTo(transientRef.current);
      s.handles.push(marker);
    });
  }

  function commitEdit() {
    const map = mapRef.current;
    const s = sketchRef.current;
    if (!map || !s || s.type !== 'edit') return;
    const coords = s.pts.map((p) => [Number(p.lng.toFixed(6)), Number(p.lat.toFixed(6))]);
    let geometry;
    if (s.geomType === 'Point') geometry = { type: 'Point', coordinates: coords[0] };
    else if (s.geomType === 'Polygon') {
      if (coords.length < 3) return;
      geometry = { type: 'Polygon', coordinates: [[...coords, coords[0]]] };
    } else {
      if (coords.length < 2) return;
      geometry = { type: 'LineString', coordinates: coords };
    }
    const updated = { ...s.feature, geometry, properties: { ...s.feature.properties, updated_at: new Date().toISOString() } };
    cleanupHandlers();
    clearTransient();
    sketchRef.current = null;
    setSketchUI(null);
    cbRef.current.onEditCommit?.(updated);
  }

  function cancelEdit() {
    cleanupHandlers();
    clearTransient();
    sketchRef.current = null;
    setSketchUI(null);
    cbRef.current.onToolCancel?.();
  }

  function cancelCurrent() {
    const s = sketchRef.current;
    if (!s) return;
    if (s.type === 'edit') { cancelEdit(); return; }
    const cfg = TOOL_CONFIG[s.type];
    if (cfg.keep) {
      // draw tools & zonal-draw: end tool, keep already-added features
      cleanupHandlers();
      clearTransient();
      sketchRef.current = null;
      setSketchUI(null);
      cbRef.current.onToolEnd?.();
      return;
    }
    cleanupHandlers();
    clearTransient();
    resultSketchRef.current?.clearLayers();
    sketchRef.current = null;
    setSketchUI(null);
    cbRef.current.onToolCancel?.();
  }

  function handleBarFinish() {
    const s = sketchRef.current;
    if (!s) return;
    const cfg = TOOL_CONFIG[s.type];
    if (s.type === 'edit') { commitEdit(); return; }
    if (cfg.mode === 'line') {
      if (s.pts.length >= 2) {
        finishLineLike();
        if (cfg.keep) {
          // finish current feature and end the tool
          cleanupHandlers();
          clearTransient();
          sketchRef.current = null;
          setSketchUI(null);
          cbRef.current.onToolEnd?.();
        }
      } else if (cfg.keep) {
        cancelCurrent();
      } else {
        cancelCurrent();
      }
      return;
    }
    if (cfg.mode === 'area') {
      if (s.pts.length >= 3) {
        const wasZonal = s.type === 'zonal-draw';
        finishLineLike();
        if (cfg.keep) {
          cleanupHandlers();
          clearTransient();
          sketchRef.current = null;
          setSketchUI(null);
          cbRef.current.onToolEnd?.();
        }
      } else if (cfg.keep) {
        cancelCurrent();
      } else {
        cancelCurrent();
      }
      return;
    }
    // point / rect / circle
    cleanupHandlers();
    clearTransient();
    sketchRef.current = null;
    setSketchUI(null);
    cbRef.current.onToolEnd?.();
  }

  function handleBarCancel() {
    cancelCurrent();
  }

  sketchActionsRef.current = { finish: handleBarFinish, cancel: handleBarCancel };

  // Start / stop tools based on activeTool
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (!activeTool || !activeTool.type) {
      cleanupHandlers();
      if (sketchRef.current) {
        clearTransient();
        sketchRef.current = null;
        setSketchUI(null);
      }
      return;
    }
    startTool(activeTool.type);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool?.nonce, activeTool?.type, mapReady]);

  // Keyboard shortcuts while sketching
  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
      if (!activeToolRef.current || !sketchRef.current) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        sketchActionsRef.current.cancel?.();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        sketchActionsRef.current.finish?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const BarIcon = sketchUI?.icon || MapPin;

  return (
    <div className="map-shell">
      <div ref={containerRef} className="map-canvas" aria-label="交互式地图" />
      {sketchUI && (
        <div className="sketch-bar" role="status">
          <div className="sketch-bar-icon" style={{ background: sketchUI.tone || '#1463FF' }}>
            <BarIcon size={17} strokeWidth={2.2} />
          </div>
          <div className="sketch-bar-text">
            <strong>{sketchUI.title}</strong>
            <span>{sketchUI.hint}</span>
          </div>
          {sketchUI.stats?.length > 0 && (
            <div className="sketch-bar-stats">
              {sketchUI.stats.map((st) => (
                <div className="sbs-item" key={st.label}>
                  <span>{st.label}</span>
                  <b>{st.value}</b>
                </div>
              ))}
            </div>
          )}
          <div className="sketch-bar-actions">
            {sketchUI.canFinish && (
              <button type="button" className="sk-btn primary" onClick={handleBarFinish}>
                <Check size={14} strokeWidth={2.6} /> {sketchUI.finishLabel || '完成'}
              </button>
            )}
            <button type="button" className="sk-btn ghost" onClick={handleBarCancel}>
              <X size={14} strokeWidth={2.4} /> 取消 <kbd>Esc</kbd>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, MapPin, Crosshair, X, CornerDownLeft, Sparkles, Navigation } from 'lucide-react';

const HOT_NAMES = ['大理古城', '洱海', '苍山', '崇圣寺三塔', '喜洲古镇'];

export default function SearchBox({ places, onSelect, onClear, hasMarker }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, []);

  const results = useMemo(() => {
    const query = q.trim();
    if (!query) {
      return HOT_NAMES.map((n) => places.find((p) => p.name === n)).filter(Boolean);
    }
    const coordMatch = query.match(/^(-?\d{1,3}(?:\.\d+)?)\s*[,，\s]\s*(-?\d{1,2}(?:\.\d+)?)$/);
    const out = [];
    if (coordMatch) {
      const lng = Number(coordMatch[1]), lat = Number(coordMatch[2]);
      if (lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90) {
        out.push({
          coord: true, name: `坐标定位 ${lng.toFixed(5)}, ${lat.toFixed(5)}`, category: '经纬度坐标',
          desc: '按输入的经纬度飞行定位（按当前底图坐标系解释）', lng, lat,
        });
      }
    }
    const lower = query.toLowerCase();
    places.forEach((p) => {
      const hay = `${p.name} ${p.category} ${p.desc}`.toLowerCase();
      if (hay.includes(lower)) out.push(p);
    });
    return out;
  }, [q, places]);

  useEffect(() => { setActiveIdx(0); }, [q, open]);

  function choose(item) {
    if (!item) return;
    onSelect(item);
    setQ(item.coord ? `${item.lng.toFixed(5)}, ${item.lat.toFixed(5)}` : item.name);
    setOpen(false);
    inputRef.current?.blur();
  }

  function clearAll() {
    setQ('');
    onClear?.();
    setOpen(false);
    inputRef.current?.focus();
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActiveIdx((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && results[activeIdx]) choose(results[activeIdx]);
      else if (results[0]) choose(results[0]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    }
  }

  const showEmpty = open && q.trim() && results.length === 0;

  return (
    <div className={`search-box ${open ? 'open' : ''}`} ref={wrapRef}>
      <Search size={18} className="sb-icon" />
      <input
        ref={inputRef}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder="搜索地点、地标，或输入经纬度（如 100.16, 25.70）"
        aria-label="搜索地点或经纬度"
        spellCheck="false"
      />
      {(q || hasMarker) && (
        <button type="button" className="sb-clear" onClick={clearAll} aria-label="清除搜索" title="清除搜索">
          <X size={15} />
        </button>
      )}
      <span className="sb-kbd">Ctrl K</span>

      {open && (
        <div className="search-dropdown">
          <div className="sd-head">
            {q.trim() ? <span>搜索结果 · {results.length} 个匹配</span> : <span><Sparkles size={13} /> 大理 · 热门地点</span>}
            <em>GCJ-02 底图坐标</em>
          </div>
          {showEmpty && (
            <div className="sd-empty">
              <div className="sd-empty-icon"><Navigation size={20} /></div>
              <strong>没有找到「{q.trim()}」</strong>
              <span>试试「大理古城」「洱海」「苍山」，或输入经纬度 100.16, 25.70</span>
            </div>
          )}
          {!showEmpty && results.map((p, i) => (
            <button type="button" key={`${p.name}-${i}`} className={`sd-item ${i === activeIdx ? 'active' : ''}`}
              onMouseEnter={() => setActiveIdx(i)} onClick={() => choose(p)}>
              <span className={`sd-icon ${p.coord ? 'coord' : ''}`}>
                {p.coord ? <Crosshair size={16} /> : <MapPin size={16} />}
              </span>
              <span className="sd-main">
                <strong>{p.name}</strong>
                <em>{p.coord ? p.desc : `${p.category} · ${p.desc}`}</em>
              </span>
              {i === activeIdx && <CornerDownLeft size={14} className="sd-enter" />}
            </button>
          ))}
          <div className="sd-foot">支持地名检索与经纬度定位 · 点击结果飞行至目标位置</div>
        </div>
      )}
    </div>
  );
}

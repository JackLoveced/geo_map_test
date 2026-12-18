import React from 'react';
import { Layers, PenTool, Shapes, Mountain, Ruler, Database, Lock } from 'lucide-react';

export const RAIL_ITEMS = [
  { id: 'layers', label: '图层', title: '图层与底图', icon: Layers, gated: false },
  { id: 'draw', label: '绘制', title: '绘制与编辑', icon: PenTool, gated: true },
  { id: 'vector', label: '分析', title: '矢量空间分析', icon: Shapes, gated: true },
  { id: 'raster', label: '栅格', title: '栅格分析', icon: Mountain, gated: true },
  { id: 'measure', label: '测量', title: '测量工具', icon: Ruler, gated: true },
  { id: 'data', label: '数据', title: '数据中心', icon: Database, gated: true },
];

export default function Rail({ activePanel, onSelect, user }) {
  return (
    <nav className="rail" aria-label="主工具栏">
      {RAIL_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activePanel === item.id;
        const locked = item.gated && !user;
        return (
          <button
            type="button"
            key={item.id}
            className={`rail-item ${active ? 'active' : ''} ${locked ? 'locked' : ''}`}
            onClick={() => onSelect(item.id)}
            data-tip={locked ? `${item.title} · 登录后使用` : item.title}
            aria-label={item.title}
            aria-pressed={active}
          >
            <span className="rail-icon-wrap">
              <Icon size={20} strokeWidth={active ? 2.3 : 2} />
              {locked && <span className="rail-lock"><Lock size={8} strokeWidth={3} /></span>}
            </span>
            <span className="rail-label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

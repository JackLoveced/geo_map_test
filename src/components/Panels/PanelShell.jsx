import React from 'react';
import { X } from 'lucide-react';

export default function PanelShell({ icon: Icon, title, subtitle, accent = '#1463FF', onClose, children, headerExtra }) {
  return (
    <aside className="side-panel" aria-label={title}>
      <header className="panel-head">
        <div className="panel-head-icon" style={{ color: accent, background: `${accent}14` }}>
          <Icon size={18} strokeWidth={2.1} />
        </div>
        <div className="panel-head-text">
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        {headerExtra}
        <button type="button" className="icon-btn panel-close" onClick={onClose} aria-label="收起面板" title="收起面板">
          <X size={17} />
        </button>
      </header>
      <div className="panel-body">{children}</div>
    </aside>
  );
}

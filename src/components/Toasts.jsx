import React from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';

const ICONS = { success: CheckCircle2, error: XCircle, warning: AlertTriangle, info: Info };

export default function Toasts({ toasts, onDismiss }) {
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => {
        const Icon = ICONS[t.type] || Info;
        return (
          <div className={`toast ${t.type || 'info'}`} key={t.id}>
            <Icon size={17} className="toast-icon" />
            <span className="toast-msg">{t.message}</span>
            <button type="button" className="toast-x" onClick={() => onDismiss(t.id)} aria-label="关闭提示"><X size={14} /></button>
          </div>
        );
      })}
    </div>
  );
}

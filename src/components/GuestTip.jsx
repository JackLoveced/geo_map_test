import React from 'react';
import { LockKeyhole, ArrowRight, X, MapPin, PenTool, Mountain } from 'lucide-react';

export default function GuestTip({ onLogin, onDismiss }) {
  return (
    <div className="guest-tip" role="status">
      <span className="gt-lock"><LockKeyhole size={15} /></span>
      <div className="gt-text">
        <strong>当前为预览模式</strong>
        <span>登录后解锁点线面绘制、矢量空间分析与栅格分析</span>
      </div>
      <div className="gt-chips">
        <span><PenTool size={12} /> 绘制</span>
        <span><MapPin size={12} /> 空间分析</span>
        <span><Mountain size={12} /> 栅格分析</span>
      </div>
      <button type="button" className="gt-btn" onClick={onLogin}>立即登录 <ArrowRight size={14} /></button>
      <button type="button" className="gt-close" onClick={onDismiss} aria-label="关闭提示"><X size={14} /></button>
    </div>
  );
}

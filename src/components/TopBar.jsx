import React, { useEffect, useRef, useState } from 'react';
import { LogIn, ChevronDown, CloudUpload, FolderOpen, LogOut, Save, Loader2, UserRound, ShieldCheck } from 'lucide-react';
import Brand from './Brand.jsx';
import SearchBox from './SearchBox.jsx';

export default function TopBar({
  user, places, onSearchSelect, onSearchClear, searchMarker, onLoginClick, onLogout, onSave, onOpenData, saving,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  useEffect(() => { if (!user) setMenuOpen(false); }, [user]);

  const initial = (user?.displayName || user?.username || 'U').slice(0, 1).toUpperCase();

  return (
    <div className="topbar">
      <div className="topbar-left">
        <Brand />
        <SearchBox places={places} onSelect={onSearchSelect} onClear={onSearchClear} hasMarker={!!searchMarker} />
      </div>

      <div className="topbar-right">
        {!user ? (
          <>
            <div className="preview-chip"><span className="pulse-dot" /> 预览模式</div>
            <button type="button" className="login-btn" onClick={onLoginClick}>
              <LogIn size={16} strokeWidth={2.2} /> 登录 / 注册
            </button>
          </>
        ) : (
          <>
            <button type="button" className="save-top-btn" onClick={onSave} disabled={saving} title="保存当前工作区到云端">
              {saving ? <Loader2 size={15} className="spin" /> : <CloudUpload size={16} />}
              <span>{saving ? '保存中…' : '保存工作区'}</span>
            </button>
            <div className="user-menu" ref={menuRef}>
              <button type="button" className="user-chip" onClick={() => setMenuOpen((v) => !v)} aria-expanded={menuOpen}>
                <span className="avatar">{initial}</span>
                <span className="user-meta">
                  <strong>{user.displayName || user.username}</strong>
                  <em>@{user.username}</em>
                </span>
                <ChevronDown size={15} className={menuOpen ? 'rot' : ''} />
              </button>
              {menuOpen && (
                <div className="user-dropdown">
                  <div className="ud-head">
                    <span className="avatar lg">{initial}</span>
                    <div>
                      <strong>{user.displayName || user.username}</strong>
                      <span><ShieldCheck size={12} /> 已登录 · 高级工具已解锁</span>
                    </div>
                  </div>
                  <button type="button" className="ud-item" onClick={() => { setMenuOpen(false); onOpenData(); }}>
                    <FolderOpen size={15} /> 我的工作区
                  </button>
                  <button type="button" className="ud-item" onClick={() => { setMenuOpen(false); onSave(); }}>
                    <Save size={15} /> 保存当前工作区
                  </button>
                  <div className="ud-sep" />
                  <button type="button" className="ud-item danger" onClick={() => { setMenuOpen(false); onLogout(); }}>
                    <LogOut size={15} /> 退出登录
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import {
  X, UserRound, LockKeyhole, Eye, EyeOff, ArrowRight, Loader2, AlertCircle, CheckCircle2,
  Sparkles, ShieldCheck, Layers3, Mountain, PenTool, CloudUpload,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { BrandMark } from './Brand.jsx';

export default function AuthModal({ open, reason, onClose, onSuccess }) {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [showPwd2, setShowPwd2] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const userRef = useRef(null);

  useEffect(() => {
    if (open) {
      setMode('login');
      setError('');
      setPassword('');
      setConfirm('');
      setShowPwd(false);
      setLoading(false);
      setDemoLoading(false);
      const t = setTimeout(() => userRef.current?.focus(), 180);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [open, reason]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !loading) onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, loading, onClose]);

  if (!open) return null;

  function switchMode(next) {
    setMode(next);
    setError('');
    setPassword('');
    setConfirm('');
  }

  async function handleSubmit(e) {
    e?.preventDefault();
    if (loading) return;
    const u = username.trim();
    if (!u) { setError('请输入用户名'); return; }
    if (mode === 'register' && !/^[a-zA-Z0-9_\u4e00-\u9fa5]{3,20}$/.test(u)) {
      setError('用户名需为 3–20 位中文、字母、数字或下划线'); return;
    }
    if (password.length < 6) { setError('密码长度至少为 6 位'); return; }
    if (mode === 'register' && password !== confirm) { setError('两次输入的密码不一致'); return; }
    setError('');
    setLoading(true);
    try {
      const data = mode === 'login'
        ? await api.login(u, password)
        : await api.register({ username: u, password, displayName: displayName.trim() });
      onSuccess?.(data.user, mode);
    } catch (err) {
      setError(err.message || '操作失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }

  async function handleDemo() {
    if (demoLoading || loading) return;
    setError('');
    setDemoLoading(true);
    try {
      const data = await api.login('demo', 'geo123456');
      onSuccess?.(data.user, 'demo');
    } catch (err) {
      setError(err.message || '演示账号登录失败，请确认后端服务已启动');
    } finally {
      setDemoLoading(false);
    }
  }

  const busy = loading || demoLoading;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose?.(); }}>
      <div className="auth-modal" role="dialog" aria-modal="true" aria-label="登录或注册山河智图">
        <button type="button" className="auth-close" onClick={onClose} disabled={busy} aria-label="关闭"><X size={19} /></button>

        <div className="auth-visual">
          <svg className="auth-contours" viewBox="0 0 420 640" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <g fill="none" stroke="white" strokeLinecap="round">
              <path d="M-40 470 C 60 400, 110 440, 170 360 S 260 230, 380 250" strokeOpacity=".16" strokeWidth="1.5" />
              <path d="M-40 505 C 70 435, 130 470, 190 390 S 280 265, 400 285" strokeOpacity=".13" strokeWidth="1.3" />
              <path d="M-40 540 C 80 470, 150 505, 215 420 S 300 305, 430 320" strokeOpacity=".11" strokeWidth="1.2" />
              <path d="M-40 575 C 90 510, 170 540, 240 455 S 320 345, 450 360" strokeOpacity=".09" strokeWidth="1.1" />
              <path d="M-40 610 C 100 550, 190 575, 265 490 S 340 385, 470 400" strokeOpacity=".07" strokeWidth="1" />
              <path d="M20 -30 C 60 60, 130 80, 150 150 S 180 250, 270 270" strokeOpacity=".10" strokeWidth="1.3" />
              <path d="M55 -30 C 90 50, 165 72, 185 140 S 215 230, 300 245" strokeOpacity=".08" strokeWidth="1.1" />
              <path d="M90 -30 C 120 42, 198 64, 220 128 S 250 208, 332 220" strokeOpacity=".06" strokeWidth="1" />
            </g>
            <circle cx="338" cy="96" r="54" fill="white" fillOpacity=".045" />
            <circle cx="338" cy="96" r="30" fill="white" fillOpacity=".05" />
            <circle cx="338" cy="96" r="4.5" fill="#FFD166" />
          </svg>
          <div className="auth-visual-top">
            <BrandMark size={40} />
            <span>山河智图 · WEBGIS 工作台</span>
          </div>
          <div className="auth-visual-main">
            <span className="av-eyebrow">从一张地图，到一套完整分析</span>
            <h2>让地图成为你的<br />空间分析画布</h2>
            <p>登录后立即解锁绘制编辑、矢量叠加、栅格地形分析与云端工作区，所有计算在浏览器本地完成。</p>
            <ul className="av-features">
              <li><span><PenTool size={15} /></span><div><strong>点线面绘制与节点编辑</strong><em>支持折线、多边形、矩形、圆与拖拽式节点修改</em></div></li>
              <li><span><Layers3 size={15} /></span><div><strong>6 类矢量空间分析</strong><em>缓冲区、裁剪、相交、擦除、融合与空间统计</em></div></li>
              <li><span><Mountain size={15} /></span><div><strong>8 项栅格分析工具</strong><em>坡度坡向、栅格计算、等值线、剖面、视域与分区统计</em></div></li>
              <li><span><CloudUpload size={15} /></span><div><strong>云端工作区</strong><em>一键保存手绘要素与分析结果，随时恢复继续工作</em></div></li>
            </ul>
          </div>
          <div className="auth-visual-foot">
            <span><ShieldCheck size={14} /> 本地计算 · 数据不上传</span>
            <span>v1.0</span>
          </div>
        </div>

        <div className="auth-form-pane">
          <div className="auth-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => switchMode('login')}>登录</button>
            <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'active' : ''} onClick={() => switchMode('register')}>注册新账号</button>
          </div>

          <div className="auth-form-head">
            <h3>{mode === 'login' ? '欢迎回来' : '创建你的工作区账号'}</h3>
            <p>{mode === 'login' ? '登录后继续使用高级 GIS 工具与云端工作区' : '只需几步，即可开始完整的 WebGIS 分析体验'}</p>
          </div>

          {reason && (
            <div className="auth-reason">
              <LockKeyhole size={14} /> 登录后即可使用「{reason}」功能
            </div>
          )}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <div className="auth-field">
              <label htmlFor="auth-username">用户名</label>
              <div className="af-input">
                <UserRound size={16} />
                <input id="auth-username" ref={userRef} value={username} onChange={(e) => setUsername(e.target.value)}
                  placeholder={mode === 'login' ? '请输入用户名' : '3–20 位中文、字母、数字或下划线'} autoComplete="username" spellCheck="false" />
              </div>
            </div>

            {mode === 'register' && (
              <div className="auth-field">
                <label htmlFor="auth-display">显示名称 <em>选填</em></label>
                <div className="af-input">
                  <Sparkles size={16} />
                  <input id="auth-display" value={displayName} onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="例如：GIS 研究员（默认使用用户名）" maxLength={24} autoComplete="nickname" />
                </div>
              </div>
            )}

            <div className="auth-field">
              <label htmlFor="auth-password">密码</label>
              <div className="af-input">
                <LockKeyhole size={16} />
                <input id="auth-password" type={showPwd ? 'text' : 'password'} value={password}
                  onChange={(e) => setPassword(e.target.value)} placeholder={mode === 'login' ? '请输入密码' : '至少 6 位字符'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
                <button type="button" className="af-eye" onClick={() => setShowPwd((v) => !v)} aria-label={showPwd ? '隐藏密码' : '显示密码'}>
                  {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {mode === 'register' && (
              <div className="auth-field">
                <label htmlFor="auth-confirm">确认密码</label>
                <div className="af-input">
                  <LockKeyhole size={16} />
                  <input id="auth-confirm" type={showPwd2 ? 'text' : 'password'} value={confirm}
                    onChange={(e) => setConfirm(e.target.value)} placeholder="请再次输入密码" autoComplete="new-password" />
                  <button type="button" className="af-eye" onClick={() => setShowPwd2((v) => !v)} aria-label={showPwd2 ? '隐藏密码' : '显示密码'}>
                    {showPwd2 ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="auth-error" role="alert"><AlertCircle size={15} /><span>{error}</span></div>
            )}

            <button type="submit" className="auth-submit" disabled={busy}>
              {loading ? <Loader2 size={17} className="spin" /> : <CheckCircle2 size={17} />}
              {loading ? '正在验证…' : mode === 'login' ? '登录并解锁工具' : '注册并进入工作台'}
              {!loading && <ArrowRight size={16} />}
            </button>
          </form>

          <div className="auth-divider"><span>或使用演示账号快速体验</span></div>

          <div className="demo-card">
            <div className="dc-icon"><Sparkles size={18} /></div>
            <div className="dc-text">
              <strong>演示账号</strong>
              <span>用户名 <code>demo</code> · 密码 <code>geo123456</code></span>
            </div>
            <button type="button" className="dc-btn" onClick={handleDemo} disabled={busy}>
              {demoLoading ? <Loader2 size={14} className="spin" /> : null}
              {demoLoading ? '登录中…' : '一键登录'}
            </button>
          </div>

          <div className="auth-foot">
            {mode === 'login' ? (
              <span>还没有账号？<button type="button" onClick={() => switchMode('register')}>立即注册</button></span>
            ) : (
              <span>已有账号？<button type="button" onClick={() => switchMode('login')}>返回登录</button></span>
            )}
            <em>登录即表示同意演示环境的服务条款</em>
          </div>
        </div>
      </div>
    </div>
  );
}

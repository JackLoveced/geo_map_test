import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const DIST_DIR = path.join(ROOT, 'dist');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const WS_FILE = path.join(DATA_DIR, 'workspaces.json');
const SECRET_FILE = path.join(DATA_DIR, 'secret.key');

fs.mkdirSync(DATA_DIR, { recursive: true });

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch {
    return fallback;
  }
}
function writeJSON(file, value) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf-8');
  fs.renameSync(tmp, file);
}

function loadSecret() {
  if (fs.existsSync(SECRET_FILE)) return fs.readFileSync(SECRET_FILE, 'utf-8').trim();
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_FILE, secret, { encoding: 'utf-8', mode: 0o600 });
  return secret;
}
const SECRET = loadSecret();

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}
function verifyPassword(password, salt, hash) {
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

let users = readJSON(USERS_FILE, []);
let workspaces = readJSON(WS_FILE, []);

// Seed demo account so visitors can explore advanced tools immediately.
if (!users.some((u) => u.username.toLowerCase() === 'demo')) {
  const { salt, hash } = hashPassword('geo123456');
  users.push({
    id: 'u_demo',
    username: 'demo',
    displayName: '山河演示员',
    salt,
    hash,
    createdAt: new Date().toISOString(),
  });
  writeJSON(USERS_FILE, users);
}

const COOKIE_NAME = 'sh_token';
const TOKEN_TTL = 7 * 24 * 3600 * 1000;

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function verify(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8'));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}
function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie || '';
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > -1) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  });
  return out;
}
function setSession(res, user) {
  const token = sign({ uid: user.id, exp: Date.now() + TOKEN_TTL });
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(TOKEN_TTL / 1000)}`
  );
}
function clearSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}
function currentUser(req) {
  const payload = verify(parseCookies(req)[COOKIE_NAME]);
  if (!payload) return null;
  return users.find((u) => u.id === payload.uid) || null;
}
function publicUser(user) {
  return { id: user.id, username: user.username, displayName: user.displayName, createdAt: user.createdAt };
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));

// ---------- Auth API ----------
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: '山河智图 API', time: new Date().toISOString() });
});

app.get('/api/auth/me', (req, res) => {
  const user = currentUser(req);
  res.json({ user: user ? publicUser(user) : null });
});

app.post('/api/auth/register', (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const displayName = String(req.body?.displayName || '').trim() || username;
  if (!/^[a-zA-Z0-9_\u4e00-\u9fa5]{3,20}$/.test(username)) {
    return res.status(400).json({ error: '用户名需为 3–20 位中文、字母、数字或下划线' });
  }
  if (password.length < 6 || password.length > 64) {
    return res.status(400).json({ error: '密码长度需为 6–64 位' });
  }
  if (displayName.length > 24) {
    return res.status(400).json({ error: '显示名称不能超过 24 个字符' });
  }
  if (users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    return res.status(409).json({ error: '该用户名已被注册，请换一个或直接登录' });
  }
  const { salt, hash } = hashPassword(password);
  const user = {
    id: `u_${crypto.randomBytes(6).toString('hex')}`,
    username,
    displayName,
    salt,
    hash,
    createdAt: new Date().toISOString(),
  };
  users.push(user);
  writeJSON(USERS_FILE, users);
  setSession(res, user);
  res.status(201).json({ user: publicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const user = users.find((u) => u.username.toLowerCase() === username.toLowerCase());
  if (!user || !verifyPassword(password, user.salt, user.hash)) {
    return res.status(401).json({ error: '用户名或密码不正确' });
  }
  setSession(res, user);
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/logout', (_req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

// ---------- Workspace API ----------
function requireAuth(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: '登录状态已失效，请重新登录' });
  req.user = user;
  next();
}

function summarize(data) {
  const drawCount = data?.drawLayer?.geojson?.features?.length || 0;
  const results = Array.isArray(data?.resultLayers) ? data.resultLayers.length : 0;
  return { drawCount, resultLayers: results, basemap: data?.basemap || 'amap' };
}

app.get('/api/workspaces', requireAuth, (req, res) => {
  const list = workspaces
    .filter((w) => w.userId === req.user.id)
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    .map((w) => ({ id: w.id, name: w.name, createdAt: w.createdAt, updatedAt: w.updatedAt, summary: w.summary }));
  res.json({ workspaces: list });
});

app.post('/api/workspaces', requireAuth, (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 40);
  const data = req.body?.data;
  if (!data || typeof data !== 'object') return res.status(400).json({ error: '工作区数据格式不正确' });
  const now = new Date().toISOString();
  const ws = {
    id: `ws_${crypto.randomBytes(6).toString('hex')}`,
    userId: req.user.id,
    name: name || `工作区 ${new Date().toLocaleString('zh-CN', { hour12: false })}`,
    data,
    summary: summarize(data),
    createdAt: now,
    updatedAt: now,
  };
  workspaces.push(ws);
  // Keep at most 20 snapshots per user.
  const mine = workspaces.filter((w) => w.userId === req.user.id).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  if (mine.length > 20) {
    const removeIds = new Set(mine.slice(20).map((w) => w.id));
    workspaces = workspaces.filter((w) => !removeIds.has(w.id));
  }
  writeJSON(WS_FILE, workspaces);
  res.status(201).json({ workspace: { id: ws.id, name: ws.name, createdAt: ws.createdAt, updatedAt: ws.updatedAt, summary: ws.summary } });
});

app.get('/api/workspaces/:id', requireAuth, (req, res) => {
  const ws = workspaces.find((w) => w.id === req.params.id && w.userId === req.user.id);
  if (!ws) return res.status(404).json({ error: '未找到该工作区' });
  res.json({ workspace: ws });
});

app.delete('/api/workspaces/:id', requireAuth, (req, res) => {
  const before = workspaces.length;
  workspaces = workspaces.filter((w) => !(w.id === req.params.id && w.userId === req.user.id));
  if (workspaces.length === before) return res.status(404).json({ error: '未找到该工作区' });
  writeJSON(WS_FILE, workspaces);
  res.json({ ok: true });
});

app.use('/api', (_req, res) => res.status(404).json({ error: '接口不存在' }));

// ---------- Static frontend ----------
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR, { maxAge: '1h', index: false }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.status(200).send('<h3 style="font-family:sans-serif;padding:32px">前端尚未构建，请先运行 <code>npm run build</code>，或使用 <code>npm run dev</code> 启动开发环境。</h3>');
  });
}

const PORT = Number(process.env.PORT || 8787);
app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  山河智图 API  →  http://127.0.0.1:${PORT}`);
  if (fs.existsSync(DIST_DIR)) console.log(`  WebGIS 工作台 →  http://127.0.0.1:${PORT}\n`);
  else console.log('  （开发模式：请同时运行 vite，访问 http://127.0.0.1:5173）\n');
});

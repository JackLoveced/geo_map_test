/* eslint-disable no-console */
/**
 * 山河智图 · 端到端冒烟测试
 * 使用本机 Chromium（playwright-core）驱动真实页面，覆盖：
 * 预览模式 → 登录拦截 → 演示账号登录 → 绘制/编辑 → 测量 → 栅格分析 → 矢量分析
 * → 图层管理 → 搜索定位 → 云端工作区 → 底图切换 → 注册 → 退出登录
 *
 * 用法：先 `npm run build`，再 `npm test`（脚本会自动启动后端服务）
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, '_shots');
const BASE = process.env.SMOKE_URL || 'http://127.0.0.1:8787';
const HEALTH = `${BASE}/api/health`;

function findChromium() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const base = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (fs.existsSync(base)) {
    const dirs = fs.readdirSync(base).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const d of dirs) {
      const exe = path.join(base, d, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(exe)) return exe;
    }
  }
  return undefined;
}

async function isUp() {
  try {
    const res = await fetch(HEALTH, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await isUp()) return null;
  const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    if (await isUp()) return child;
  }
  child.kill();
  throw new Error('后端服务启动失败');
}

const results = [];
let page;
let failed = false;

async function shot(name) {
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

async function step(name, fn) {
  const started = Date.now();
  try {
    await fn();
    const ms = Date.now() - started;
    results.push({ name, ok: true, ms });
    console.log(`  ✓ ${name} (${ms}ms)`);
  } catch (err) {
    failed = true;
    results.push({ name, ok: false, error: err.message });
    console.log(`  ✗ ${name}: ${err.message}`);
    try { await page.screenshot({ path: path.join(SHOTS, `FAIL-${name.replace(/[^\w-]+/g, '_')}.png`) }); } catch { /* ignore */ }
    throw err;
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await ensureServer();
  const executablePath = findChromium();
  console.log(`Browser: ${executablePath || 'bundled chromium'}`);
  const browser = await chromium.launch({ headless: true, executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'zh-CN' });
  page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  const rail = (label) => page.locator('.rail-item', { hasText: label });
  const panelTitle = () => page.locator('.panel-head-text h2');
  const smokeUser = `smoke_${Date.now().toString(36)}`;
  const smokePass = 'geo123456';
  const wsName = '冒烟测试工作区';

  try {
    await step('preview: 预览模式加载', async () => {
      await page.goto(BASE, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.app-loading', { state: 'detached', timeout: 40000 });
      await page.waitForSelector('.map-canvas.leaflet-container');
      await page.waitForTimeout(1600);
      assert(await page.locator('.guest-tip').isVisible(), '预览提示条未显示');
      assert((await page.locator('.rail-item.locked').count()) === 5, '未登录时应有 5 个锁定工具');
      assert((await page.locator('.user-chip').count()) === 0, '未登录不应出现用户菜单');
      assert((await page.locator('.leaflet-overlay-pane, .leaflet-pane').count()) > 0, '地图未初始化');
      await shot('01-preview');
    });

    await step('lock-guard: 点击锁定工具弹出登录框', async () => {
      await rail('绘制').click();
      await page.waitForSelector('.auth-modal', { timeout: 5000 });
      const reason = await page.locator('.auth-reason').innerText();
      assert(reason.includes('绘制与编辑'), `登录原因未包含工具名: ${reason}`);
      const titleNow = await page.locator('.panel-head-text h2').innerText();
      assert(titleNow === '图层与底图', `未登录不应切换到受限面板: ${titleNow}`);
      await page.waitForTimeout(350);
      await shot('02-auth-modal');
    });

    await step('login: 演示账号一键登录并自动打开待办工具', async () => {
      await page.locator('.dc-btn').click();
      await page.waitForSelector('.user-chip', { timeout: 15000 });
      await page.waitForFunction(() => document.querySelector('.panel-head-text h2')?.textContent === '绘制与编辑', null, { timeout: 5000 });
      assert((await page.locator('.rail-item.locked').count()) === 0, '登录后仍有锁定工具');
      await page.waitForTimeout(400);
      await shot('03-draw-panel');
    });

    await step('draw-polygon: 绘制多边形', async () => {
      await page.locator('.draw-tool-card', { hasText: '多边形' }).click();
      await page.waitForSelector('.sketch-bar');
      await page.mouse.click(720, 330);
      await page.mouse.click(880, 360);
      await page.mouse.click(840, 520);
      await page.waitForTimeout(120);
      await page.keyboard.press('Enter');
      await page.waitForSelector('.sketch-bar', { state: 'detached', timeout: 5000 });
      await page.waitForSelector('.feature-row');
      assert((await page.locator('.feature-row').count()) === 1, '多边形未加入要素列表');
      assert((await page.locator('.feature-row').first().innerText()).includes('多边形'), '要素名称不正确');
      await page.waitForTimeout(300);
      await shot('04-drawn-polygon');
    });

    await step('draw-point: 绘制点标记', async () => {
      await page.locator('.draw-tool-card', { hasText: '点标记' }).click();
      await page.waitForSelector('.sketch-bar');
      await page.mouse.click(980, 560);
      await page.waitForFunction(() => document.querySelectorAll('.feature-row').length === 2, null, { timeout: 5000 });
      await page.locator('.sketch-bar .sk-btn.ghost').click();
      await page.waitForSelector('.sketch-bar', { state: 'detached', timeout: 5000 });
    });

    await step('draw-line: 绘制折线', async () => {
      await page.locator('.draw-tool-card', { hasText: '折线' }).click();
      await page.waitForSelector('.sketch-bar');
      await page.mouse.click(680, 640);
      await page.mouse.click(800, 690);
      await page.mouse.click(940, 650);
      await page.waitForTimeout(120);
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.querySelectorAll('.feature-row').length === 3, null, { timeout: 5000 });
    });

    await step('edit: 节点编辑并提交', async () => {
      await page.locator('.feature-row').first().click();
      await page.locator('.edit-feature-btn').click();
      await page.waitForSelector('.sketch-bar');
      const title = await page.locator('.sketch-bar-text strong').innerText();
      assert(title.includes('编辑'), `未进入编辑模式: ${title}`);
      assert((await page.locator('.edit-handle').count()) >= 3, '编辑手柄数量不足');
      await page.waitForTimeout(250);
      await shot('05-edit-handles');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.sketch-bar', { state: 'detached', timeout: 5000 });
    });

    await step('measure: 距离测量', async () => {
      await rail('测量').click();
      await page.waitForFunction(() => document.querySelector('.panel-head-text h2')?.textContent === '测量工具');
      await page.locator('.measure-tool-card', { hasText: '距离测量' }).click();
      await page.waitForSelector('.sketch-bar');
      await page.mouse.click(700, 400);
      await page.mouse.click(900, 480);
      await page.waitForTimeout(150);
      await page.keyboard.press('Enter');
      await page.waitForSelector('.measure-result-card', { timeout: 5000 });
      const val = await page.locator('.mr-value').innerText();
      assert(/km|m/.test(val), `测量结果异常: ${val}`);
      await page.waitForTimeout(300);
      await shot('06-measure');
    });

    await step('raster-terrain: 生成坡度栅格', async () => {
      await rail('栅格').click();
      await page.waitForFunction(() => document.querySelector('.panel-head-text h2')?.textContent === '栅格分析');
      await page.locator('.acc-head', { hasText: '地形分析' }).click();
      await page.waitForSelector('.acc-item.open .acc-body');
      await page.locator('.acc-item.open .run-btn').click();
      await page.waitForSelector('.acc-item.open .result-card.success', { timeout: 30000 });
      await page.waitForTimeout(500);
      await shot('07-raster-slope');
    });

    await step('raster-contour: 提取等值线', async () => {
      await page.locator('.acc-head', { hasText: '等值线提取' }).click();
      await page.waitForSelector('.acc-item.open .acc-body');
      await page.locator('.acc-item.open .run-btn').click();
      await page.waitForSelector('.acc-item.open .result-card.success', { timeout: 40000 });
      await page.waitForTimeout(400);
    });

    await step('vector-buffer: 缓冲区分析', async () => {
      await rail('分析').click();
      await page.waitForFunction(() => document.querySelector('.panel-head-text h2')?.textContent === '矢量空间分析');
      await page.locator('.acc-head', { hasText: '缓冲区分析' }).click();
      await page.waitForSelector('.acc-item.open .acc-body');
      await page.locator('.acc-item.open .run-btn').click();
      await page.waitForSelector('.acc-item.open .result-card.success', { timeout: 20000 });
      await page.waitForTimeout(400);
      await shot('08-vector-buffer');
    });

    await step('vector-stats: 空间统计分析', async () => {
      await page.locator('.acc-head', { hasText: '空间统计' }).click();
      await page.waitForSelector('.acc-item.open .acc-body');
      await page.locator('.acc-item.open .run-btn').click();
      await page.waitForSelector('.acc-item.open .result-card.success', { timeout: 20000 });
      const rows = await page.locator('.acc-item.open .stats-table tbody tr').count();
      assert(rows >= 4, `空间统计结果行数不足: ${rows}`);
      await page.waitForTimeout(400);
      await shot('09-vector-stats');
    });

    await step('layers: 图层面板与底图切换', async () => {
      await rail('图层').click();
      await page.waitForFunction(() => document.querySelector('.panel-head-text h2')?.textContent === '图层与底图');
      await page.waitForTimeout(300);
      const items = await page.locator('.layer-item').count();
      assert(items >= 9, `图层数量不足: ${items}`);
      await shot('10-layers');
      await page.locator('.basemap-card', { hasText: '卫星' }).click();
      await page.waitForTimeout(1200);
      assert((await page.locator('.statusbar').innerText()).includes('卫星'), '底图未切换到卫星影像');
      await shot('11-satellite');
      await page.locator('.basemap-card', { hasText: '高德标准' }).click();
      await page.waitForTimeout(900);
    });

    await step('search: 地名搜索与飞行定位', async () => {
      const input = page.locator('.search-box input');
      await input.click();
      await input.fill('洱海');
      await page.waitForSelector('.search-dropdown');
      await page.locator('.sd-item').first().click();
      await page.waitForSelector('.search-pin-wrap', { timeout: 5000 });
      await page.waitForTimeout(1400);
      await shot('12-search');
      await page.locator('.sb-clear').click();
    });

    await step('workspace: 保存 / 加载 / 删除云端工作区', async () => {
      await rail('数据').click();
      await page.waitForFunction(() => document.querySelector('.panel-head-text h2')?.textContent === '数据中心');
      const before = await page.locator('.ws-row').count();
      await page.locator('.save-row .field-input').fill(wsName);
      await page.locator('.save-row .btn-primary').click();
      await page.waitForFunction((n) => document.querySelectorAll('.ws-row').length === n + 1, before, { timeout: 10000 });
      await page.waitForSelector('.form-ok');
      await page.waitForTimeout(400);
      await shot('13-data-panel');
      await page.locator('.ws-row').first().locator('.btn-soft').click();
      await page.waitForSelector('.toast.success', { timeout: 10000 });
      await page.waitForTimeout(500);
      await page.locator('.ws-row').first().locator('.icon-btn.danger').click();
      await page.waitForSelector('.confirm-dialog');
      await page.locator('.confirm-dialog .btn-danger').click();
      await page.waitForFunction((n) => document.querySelectorAll('.ws-row').length === n, before, { timeout: 10000 });
    });

    await step('narrow: 窄屏布局检查', async () => {
      await page.setViewportSize({ width: 1024, height: 720 });
      await page.waitForTimeout(500);
      await shot('14-narrow');
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(300);
    });

    await step('logout: 退出登录恢复预览模式', async () => {
      await page.locator('.user-chip').click();
      await page.waitForSelector('.user-dropdown');
      await page.locator('.ud-item.danger').click();
      await page.waitForSelector('.login-btn', { timeout: 8000 });
      assert((await page.locator('.rail-item.locked').count()) === 5, '退出后工具栏未重新锁定');
      assert(await page.locator('.guest-tip').isVisible(), '退出后未恢复预览提示');
      const afterLogout = await page.locator('.panel-head-text h2').innerText();
      assert(afterLogout === '图层与底图', `退出后应回到图层面板: ${afterLogout}`);
    });

    await step('register: 注册新账号', async () => {
      await page.locator('.login-btn').click();
      await page.waitForSelector('.auth-modal');
      await page.locator('.auth-tabs button', { hasText: '注册新账号' }).click();
      await page.locator('#auth-username').fill(smokeUser);
      await page.locator('#auth-display').fill('冒烟测试员');
      await page.locator('#auth-password').fill(smokePass);
      await page.locator('#auth-confirm').fill(smokePass);
      await page.waitForTimeout(200);
      await shot('15-register');
      await page.locator('.auth-submit').click();
      await page.waitForSelector('.user-chip', { timeout: 15000 });
      const chip = await page.locator('.user-chip').innerText();
      assert(chip.includes('冒烟测试员'), `注册后显示名称异常: ${chip}`);
      await page.waitForTimeout(400);
      await shot('16-logged-in');
    });

    // 输出统计
    const errSummary = {
      pageErrors,
      consoleErrors: consoleErrors.filter((t) => !/Failed to load resource|net::ERR|ERR_/.test(t)),
      networkErrors: consoleErrors.filter((t) => /Failed to load resource|net::ERR|ERR_/.test(t)),
    };
    console.log('\n=== 冒烟测试结果 ===');
    console.log(`通过: ${results.filter((r) => r.ok).length}/${results.length}`);
    console.log(`页面异常: ${errSummary.pageErrors.length}, 控制台错误: ${errSummary.consoleErrors.length}, 网络资源失败: ${errSummary.networkErrors.length}`);
    if (errSummary.pageErrors.length) console.log('PAGE ERRORS:\n' + errSummary.pageErrors.join('\n'));
    if (errSummary.consoleErrors.length) console.log('CONSOLE ERRORS:\n' + [...new Set(errSummary.consoleErrors)].slice(0, 12).join('\n'));
    if (errSummary.networkErrors.length) console.log('NETWORK FAILS (sample):\n' + [...new Set(errSummary.networkErrors)].slice(0, 6).join('\n'));
    console.log(`Smoke user: ${smokeUser}`);
    fs.writeFileSync(path.join(SHOTS, 'result.json'), JSON.stringify({ results, errSummary, smokeUser }, null, 2));
    if (errSummary.pageErrors.length) failed = true;
  } catch (err) {
    console.error('\n测试中断:', err.message);
    failed = true;
  } finally {
    await browser.close().catch(() => {});
    if (server) server.kill();
  }
  process.exit(failed ? 1 : 0);
}

main();

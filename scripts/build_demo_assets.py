# -*- coding: utf-8 -*-
"""Build demo raster (NDVI) and vector layers for the WebGIS preview workspace."""
import numpy as np, json, math, os, random
from collections import deque
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'data')
TMP = os.path.join(ROOT, '_tmp_tiles')
os.makedirs(OUT, exist_ok=True)

dem = np.load(os.path.join(TMP, 'dem.npy')).astype(np.float64)
H, W = dem.shape
dem_meta = json.load(open(os.path.join(OUT, 'dem.json'), encoding='utf-8'))
B = dem_meta['bounds']  # [w, s, e, n] in GCJ-02 (display CRS)

def px2ll(col, row):
    w, s, e, n = B
    return [round(w + (col + 0.5) / W * (e - w), 6), round(n - (row + 0.5) / H * (n - s), 6)]

def ll2px(lng, lat):
    w, s, e, n = B
    return ((lng - w) / (e - w) * W - 0.5, (n - lat) / (n - s) * H - 0.5)

# ---------- lake mask (largest connected flat surface at ~1962 m) ----------
flat = (dem > 1960.0) & (dem < 1963.5)
seen = np.zeros_like(flat, dtype=bool)
best = []
for r in range(H):
    for c in range(W):
        if flat[r, c] and not seen[r, c]:
            q = deque([(r, c)]); seen[r, c] = True; comp = []
            while q:
                y, x = q.popleft(); comp.append((y, x))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < H and 0 <= nx < W and flat[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True; q.append((ny, nx))
            if len(comp) > len(best): best = comp
lake = np.zeros_like(flat, dtype=bool)
for y, x in best: lake[y, x] = True

# ---------- synthetic NDVI (clearly labelled as simulated demo data) ----------
rng = np.random.default_rng(42)
def smooth_noise(h, w, cell=10, seed=1):
    r = np.random.default_rng(seed)
    small = r.uniform(-1, 1, (max(2, h // cell), max(2, w // cell)))
    img = Image.fromarray(((small + 1) * 127.5).astype(np.uint8)).resize((w, h), Image.BICUBIC)
    return (np.asarray(img, dtype=np.float64) / 127.5) - 1.0
n1 = smooth_noise(H, W, 12, 7)
n2 = smooth_noise(H, W, 4, 13)
yy, xx = np.mgrid[0:H, 0:W]
xxn = xx / (W - 1); yyn = yy / (H - 1)
ndvi = np.zeros_like(dem)
land = ~lake
e = dem
ndvi[land] = np.where(e[land] < 2100, 0.34 + 0.14 * n1[land],
             np.where(e[land] < 2450, 0.54 + 0.16 * n1[land],
             np.where(e[land] < 3520, 0.74 + 0.09 * n1[land] + 0.04 * n2[land],
                      0.76 - (e[land] - 3520) / 600.0 * 0.55 + 0.05 * n2[land])))
# drier eastern mountains
ndvi[land] -= 0.07 * np.clip((xxn[land] - 0.72) / 0.28, 0, 1)
ndvi[lake] = 0.015 + 0.025 * n2[lake]
ndvi = np.round(np.clip(ndvi, -0.12, 0.93), 3).astype('<f4')
ndvi.astype('<f4').tofile(os.path.join(OUT, 'ndvi.bin'))
ndvi_meta = {
    'id': 'ndvi_dali', 'name': '植被指数 NDVI（模拟）', 'width': W, 'height': H,
    'bounds': B, 'crs': 'GCJ-02', 'unit': 'index',
    'min': float(ndvi.min()), 'max': float(ndvi.max()), 'mean': round(float(ndvi.mean()), 3),
    'source': '基于 DEM 生成的模拟演示数据', 'simulated': True
}
json.dump(ndvi_meta, open(os.path.join(OUT, 'ndvi.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
# preview NDVI
ramp = np.zeros((H, W, 3), dtype=np.uint8)
t = np.clip((ndvi + 0.1) / 1.0, 0, 1)
ramp[..., 0] = (60 + 180 * (1 - t)).astype(np.uint8)
ramp[..., 1] = (110 + 120 * t).astype(np.uint8)
ramp[..., 2] = (60 + 40 * (1 - t)).astype(np.uint8)
Image.fromarray(ramp).resize((W * 2, H * 2)).save(os.path.join(TMP, 'ndvi_preview.png'))

# ---------- lake polygon via matplotlib contour ----------
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
cs = ax.contour(lake.astype(float), levels=[0.5])
plt.close(fig)
paths = cs.allsegs[0]
p = max(paths, key=len)
def rdp(points, eps):
    if len(points) < 3: return points
    start, end = points[0], points[-1]
    def dist(pt):
        if start == end: return math.hypot(pt[0] - start[0], pt[1] - start[1])
        num = abs((end[1] - start[1]) * pt[0] - (end[0] - start[0]) * pt[1] + end[0] * start[1] - end[1] * start[0])
        den = math.hypot(end[1] - start[1], end[0] - start[0])
        return num / den
    idx, dmax = 0, 0
    for i in range(1, len(points) - 1):
        dd = dist(points[i])
        if dd > dmax: idx, dmax = i, dd
    if dmax > eps:
        return rdp(points[:idx + 1], eps)[:-1] + rdp(points[idx:], eps)
    return [start, end]
simp = rdp([(float(x), float(y)) for x, y in p], 1.15)
# contour returns closed ring; convert via px2ll, drop duplicate closing point for GeoJSON (will close automatically)
ring = [px2ll(x, y) for x, y in simp]
if ring[0] != ring[-1]: ring.append(ring[0])
lake_poly = {'type': 'Feature', 'properties': {'name': '洱海', 'code': 'LAKE-01', 'zone': '洱海湖泊保护区', 'type': '水域'}, 'geometry': {'type': 'Polygon', 'coordinates': [ring]}}

# ---------- planning zones ----------
def feat_poly(name, code, zone_type, color, coords, label):
    ring = [list(c) for c in coords]
    if ring[0] != ring[-1]: ring.append(ring[0])
    return {'type': 'Feature', 'properties': {'name': name, 'code': code, 'type': zone_type, 'color': color, 'label': label}, 'geometry': {'type': 'Polygon', 'coordinates': [ring]}}

zones = [
    feat_poly('苍山生态保育区', 'ZN-01', '生态保育', '#2E8B6E', [
        (100.036, 25.842), (100.118, 25.842), (100.124, 25.790), (100.110, 25.735), (100.122, 25.682),
        (100.112, 25.622), (100.036, 25.594)], '苍山生态保育区'),
    feat_poly('山麓缓冲协调区', 'ZN-02', '缓冲协调', '#7C9A52', [
        (100.118, 25.842), (100.126, 25.842), (100.126, 25.810), (100.128, 25.780), (100.132, 25.755),
        (100.148, 25.740), (100.164, 25.722), (100.176, 25.700), (100.182, 25.680), (100.184, 25.655),
        (100.158, 25.628), (100.112, 25.622), (100.122, 25.682), (100.110, 25.735), (100.124, 25.790)], '山麓缓冲协调区'),
    feat_poly('湖滨田园协调区', 'ZN-03', '田园协调', '#D8A63C', [
        (100.126, 25.842), (100.147, 25.842), (100.143, 25.812), (100.142, 25.790), (100.149, 25.770),
        (100.152, 25.750), (100.184, 25.730), (100.196, 25.710), (100.206, 25.690), (100.209, 25.670),
        (100.207, 25.655), (100.184, 25.655), (100.182, 25.680), (100.176, 25.700), (100.164, 25.722),
        (100.148, 25.740), (100.132, 25.755), (100.128, 25.780), (100.126, 25.810)], '湖滨田园协调区'),
    feat_poly('大理城镇发展区', 'ZN-04', '城镇发展', '#E0794A', [
        (100.184, 25.655), (100.207, 25.655), (100.231, 25.610), (100.240, 25.594), (100.112, 25.594),
        (100.112, 25.622), (100.158, 25.628)], '大理城镇发展区'),
]
zones_fc = {'type': 'FeatureCollection', 'features': zones + [lake_poly]}

# ---------- streams (schematic lines from Cangshan to Erhai) ----------
streams = [
    ('桃溪', [(100.092, 25.822), (100.115, 25.816), (100.142, 25.806), (100.168, 25.800), (100.196, 25.803)]),
    ('梅溪', [(100.088, 25.790), (100.112, 25.784), (100.140, 25.777), (100.166, 25.774), (100.197, 25.770)]),
    ('隐仙溪', [(100.094, 25.757), (100.119, 25.752), (100.144, 25.744), (100.171, 25.740), (100.201, 25.736)]),
    ('中和溪', [(100.090, 25.718), (100.114, 25.714), (100.140, 25.707), (100.166, 25.702), (100.196, 25.700)]),
    ('莫残溪', [(100.096, 25.676), (100.118, 25.671), (100.145, 25.664), (100.170, 25.660), (100.199, 25.656)]),
]
stream_feats = [{'type': 'Feature', 'properties': {'name': n, 'type': '溪流', 'length_note': '示意线'}, 'geometry': {'type': 'LineString', 'coordinates': [list(c) for c in cs]}} for n, cs in streams]
streams_fc = {'type': 'FeatureCollection', 'features': stream_feats}

# ---------- sampling points ----------
def bilinear(arr, col, row):
    c0 = int(np.clip(math.floor(col), 0, W - 2)); r0 = int(np.clip(math.floor(row), 0, H - 2))
    fc, fr = min(max(col - c0, 0), 1), min(max(row - r0, 0), 1)
    return (arr[r0, c0] * (1 - fc) * (1 - fr) + arr[r0, c0 + 1] * fc * (1 - fr) + arr[r0 + 1, c0] * (1 - fc) * fr + arr[r0 + 1, c0 + 1] * fc * fr)

def _in_ring(x, y, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]; xj, yj = ring[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside
def zone_of(lng, lat):
    for f in zones:
        if _in_ring(lng, lat, f['geometry']['coordinates'][0]):
            return f['properties']['name']
    return None

candidates = [
    (100.060, 25.792), (100.074, 25.742), (100.066, 25.684), (100.082, 25.648), (100.058, 25.626),
    (100.104, 25.808), (100.110, 25.756), (100.114, 25.702), (100.106, 25.656),
    (100.134, 25.806), (100.134, 25.775), (100.141, 25.761), (100.166, 25.734), (100.187, 25.700),
    (100.196, 25.674), (100.142, 25.768), (100.150, 25.724), (100.146, 25.668), (100.152, 25.642),
    (100.180, 25.664), (100.198, 25.634), (100.212, 25.652), (100.188, 25.616), (100.152, 25.608),
]
random.seed(11)
points = []
idx = 1
for (lng, lat) in candidates:
    col, row = ll2px(lng, lat)
    if lake[int(round(row)), int(round(col))]:
        continue
    elev = float(bilinear(dem, col, row)); nd = float(bilinear(ndvi, col, row))
    zone = zone_of(lng, lat)
    if not zone:
        continue
    if zone == '湖滨田园协调区':
        lu = '农田'
    elif elev > 3350: lu = '草地'
    elif elev > 2250: lu = '林地'
    elif zone == '大理城镇发展区': lu = '建设用地'
    else: lu = '农田'
    base = {'林地': 26.5, '草地': 21.0, '农田': 15.5, '建设用地': 9.5}[lu]
    soc = round(base + (nd - 0.4) * 12 + random.uniform(-2.2, 2.2), 1)
    points.append({'type': 'Feature', 'properties': {
        'id': f'DL-{idx:02d}', 'name': f'采样点 DL-{idx:02d}', 'landuse': lu, 'zone': zone,
        'elevation': round(elev), 'ndvi': round(nd, 3), 'soc': soc, 'depth': '0-20 cm'
    }, 'geometry': {'type': 'Point', 'coordinates': [round(lng, 6), round(lat, 6)]}})
    idx += 1
points_fc = {'type': 'FeatureCollection', 'features': points}

json.dump({'zones': zones_fc, 'streams': streams_fc, 'points': points_fc, 'lake': lake_poly},
          open(os.path.join(OUT, 'demo_layers.json'), 'w', encoding='utf-8'), ensure_ascii=False)

# ---------- gazetteer (WGS84 -> GCJ-02 for Amap alignment) ----------
def _tlat(lng, lat):
    ret = -100.0 + 2.0*lng + 3.0*lat + 0.2*lat*lat + 0.1*lng*lat + 0.2*math.sqrt(abs(lng))
    ret += (20.0*math.sin(6.0*lng*math.pi) + 20.0*math.sin(2.0*lng*math.pi)) * 2.0/3.0
    ret += (20.0*math.sin(lat*math.pi) + 40.0*math.sin(lat/3.0*math.pi)) * 2.0/3.0
    ret += (160.0*math.sin(lat/12.0*math.pi) + 320*math.sin(lat*math.pi/30.0)) * 2.0/3.0
    return ret
def _tlng(lng, lat):
    ret = 300.0 + lng + 2.0*lat + 0.1*lng*lng + 0.1*lng*lat + 0.1*math.sqrt(abs(lng))
    ret += (20.0*math.sin(6.0*lng*math.pi) + 20.0*math.sin(2.0*lng*math.pi)) * 2.0/3.0
    ret += (20.0*math.sin(lng*math.pi) + 40.0*math.sin(lng/3.0*math.pi)) * 2.0/3.0
    ret += (150.0*math.sin(lng/12.0*math.pi) + 300.0*math.sin(lng/30.0*math.pi)) * 2.0/3.0
    return ret
def wgs2gcj(lng, lat):
    a = 6378245.0; ee = 0.00669342162296594323
    dlat = _tlat(lng - 105.0, lat - 35.0); dlng = _tlng(lng - 105.0, lat - 35.0)
    radlat = lat / 180.0 * math.pi; magic = math.sin(radlat); magic = 1 - ee * magic * magic
    sq = math.sqrt(magic)
    dlat = (dlat * 180.0) / ((a * (1 - ee)) / (magic * sq) * math.pi)
    dlng = (dlng * 180.0) / (a / sq * math.cos(radlat) * math.pi)
    return lng + dlng, lat + dlat

places_wgs = [
    ('大理古城', '古城 · 人文地标', 100.1639, 25.6938, '南诏古都，苍山脚下的历史名城，古城内保留大量白族民居与青石板街巷。'),
    ('洱海', '湖泊 · 自然风光', 100.2350, 25.7650, '云南第二大淡水湖，湖岸线曲折，环湖分布着才村、龙龛、双廊等村落。'),
    ('苍山', '山脉 · 地质公园', 100.1050, 25.6950, '苍山十九峰自北向南绵延，海拔最高 4122 米，是洱海重要的生态屏障。'),
    ('崇圣寺三塔', '古迹 · 人文地标', 100.1485, 25.7075, '背靠苍山、面临洱海的大理标志性古塔群，始建于南诏时期。'),
    ('龙龛码头', '码头 · 湖滨湿地', 100.2060, 25.6780, '洱海西岸的生态码头与湿地公园，是观赏日出的热门地点。'),
    ('才村码头', '码头 · 湖滨村落', 100.1860, 25.7130, '紧邻大理古城的湖滨码头，可乘船游览洱海。'),
    ('喜洲古镇', '古镇 · 白族建筑', 100.1370, 25.8550, '保存完整的大理白族民居建筑群，以严家大院和喜洲粑粑闻名。'),
    ('双廊古镇', '古镇 · 临海观景', 100.1950, 25.9120, '位于洱海东北岸，被誉为“苍洱风光第一镇”。'),
    ('周城村', '村落 · 扎染之乡', 100.1080, 25.8990, '白族扎染发源地，可以体验传统扎染工艺。'),
    ('大理站', '交通 · 铁路枢纽', 100.2690, 25.6110, '大理火车站，连接昆明、丽江等方向的动车与普速列车。'),
]
places = []
for name, cat, lng, lat, desc in places_wgs:
    g = wgs2gcj(lng, lat)
    places.append({'name': name, 'category': cat, 'lng': round(g[0], 6), 'lat': round(g[1], 6), 'desc': desc})
json.dump(places, open(os.path.join(OUT, 'places.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)

print('NDVI', ndvi_meta['min'], ndvi_meta['max'], ndvi_meta['mean'])
print('lake ring pts', len(ring), 'zones', len(zones), 'points', len(points), 'places', len(places))

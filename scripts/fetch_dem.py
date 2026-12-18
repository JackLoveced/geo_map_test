# -*- coding: utf-8 -*-
"""Fetch terrarium DEM tiles around Dali (Cangshan / Erhai) and build a compact demo grid."""
import math, os, json, urllib.request, io
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TILE_DIR = os.path.join(ROOT, '_tmp_tiles')
OUT_DIR = os.path.join(ROOT, 'public', 'data')
os.makedirs(TILE_DIR, exist_ok=True)
os.makedirs(OUT_DIR, exist_ok=True)

# WGS84 bbox around Dali (Cangshan + Erhai + Dali old town)
W, S, E, N = 100.03, 25.58, 100.32, 25.84
Z = 12
N_TILES = 2 ** Z

def lon2x(lon): return (lon + 180.0) / 360.0 * N_TILES
def lat2y(lat): return (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * N_TILES
def x2lon(x): return x / N_TILES * 360.0 - 180.0
def y2lat(y):
    n = math.pi - 2.0 * math.pi * y / N_TILES
    return math.degrees(math.atan(math.sinh(n)))

x0, x1 = int(math.floor(lon2x(W))), int(math.floor(lon2x(E)))
y0, y1 = int(math.floor(lat2y(N))), int(math.floor(lat2y(S)))
print('tiles x', x0, x1, 'y', y0, y1)

def fetch(z, x, y):
    fn = os.path.join(TILE_DIR, f'{z}_{x}_{y}.png')
    if not os.path.exists(fn):
        url = f'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png'
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read()
        with open(fn, 'wb') as f: f.write(data)
    return Image.open(fn).convert('RGB')

cols = x1 - x0 + 1
rows = y1 - y0 + 1
mosaic = np.zeros((rows * 256, cols * 256, 3), dtype=np.float64)
for j in range(rows):
    for i in range(cols):
        arr = np.asarray(fetch(Z, x0 + i, y0 + j), dtype=np.float64)
        mosaic[j*256:(j+1)*256, i*256:(i+1)*256, :] = arr
elev = (mosaic[:, :, 0] * 256.0 + mosaic[:, :, 1] + mosaic[:, :, 2] / 256.0) - 32768.0
print('mosaic elev min/max', elev.min(), elev.max())

# pixel lon/lat grid of mosaic edges
def px2lon(px): return x2lon(x0 + px / 256.0)
def py2lat(py): return y2lat(y0 + py / 256.0)

# Crop bbox
px0 = (lon2x(W) - x0) * 256.0
px1 = (lon2x(E) - x0) * 256.0
py0 = (lat2y(N) - y0) * 256.0
py1 = (lat2y(S) - y0) * 256.0
print('crop px', px0, px1, py0, py1)

GW, GH = 320, 300
xs = np.linspace(px0, px1, GW)
ys = np.linspace(py0, py1, GH)
# bilinear sample
def sample_bilinear(img, xs, ys):
    xi = np.clip(np.floor(xs).astype(int), 0, img.shape[1]-2)
    yi = np.clip(np.floor(ys).astype(int), 0, img.shape[0]-2)
    fx = (xs - xi)[None, :]; fy = (ys - yi)[:, None]
    a = img[np.ix_(yi, xi)]; b = img[np.ix_(yi, xi+1)]
    c = img[np.ix_(yi+1, xi)]; d = img[np.ix_(yi+1, xi+1)]
    return (a*(1-fx)*(1-fy) + b*fx*(1-fy) + c*(1-fx)*fy + d*fx*fy)
grid = sample_bilinear(elev, xs, ys)
grid = np.round(grid.astype(np.float32), 1)
print('grid', grid.shape, 'min', grid.min(), 'max', grid.max(), 'mean', grid.mean())

# GCJ-02 offset at center, to align demo overlays with Amap raster tiles
def _transformlat(lng, lat):
    ret = -100.0 + 2.0*lng + 3.0*lat + 0.2*lat*lat + 0.1*lng*lat + 0.2*math.sqrt(abs(lng))
    ret += (20.0*math.sin(6.0*lng*math.pi) + 20.0*math.sin(2.0*lng*math.pi)) * 2.0/3.0
    ret += (20.0*math.sin(lat*math.pi) + 40.0*math.sin(lat/3.0*math.pi)) * 2.0/3.0
    ret += (160.0*math.sin(lat/12.0*math.pi) + 320*math.sin(lat*math.pi/30.0)) * 2.0/3.0
    return ret
def _transformlng(lng, lat):
    ret = 300.0 + lng + 2.0*lat + 0.1*lng*lng + 0.1*lng*lat + 0.1*math.sqrt(abs(lng))
    ret += (20.0*math.sin(6.0*lng*math.pi) + 20.0*math.sin(2.0*lng*math.pi)) * 2.0/3.0
    ret += (20.0*math.sin(lng*math.pi) + 40.0*math.sin(lng/3.0*math.pi)) * 2.0/3.0
    ret += (150.0*math.sin(lng/12.0*math.pi) + 300.0*math.sin(lng/30.0*math.pi)) * 2.0/3.0
    return ret
def wgs2gcj(lng, lat):
    a = 6378245.0; ee = 0.00669342162296594323
    dlat = _transformlat(lng-105.0, lat-35.0); dlng = _transformlng(lng-105.0, lat-35.0)
    radlat = lat / 180.0 * math.pi; magic = math.sin(radlat); magic = 1 - ee*magic*magic
    sqrtmagic = math.sqrt(magic)
    dlat = (dlat*180.0) / ((a*(1-ee)) / (magic*sqrtmagic) * math.pi)
    dlng = (dlng*180.0) / (a / sqrtmagic * math.cos(radlat) * math.pi)
    return lng + dlng, lat + dlat
c_lng, c_lat = wgs2gcj((W+E)/2, (S+N)/2)
dlng, dlat = c_lng - (W+E)/2, c_lat - (S+N)/2
print('gcj offset', dlng, dlat)
bounds_gcj = [round(W+dlng, 6), round(S+dlat, 6), round(E+dlng, 6), round(N+dlat, 6)]

# save raw float32 little endian
grid.astype('<f4').tofile(os.path.join(OUT_DIR, 'dem.bin'))
meta = {
    'id': 'dem_dali', 'name': '苍山洱海 DEM', 'width': GW, 'height': GH,
    'bounds': bounds_gcj, 'bounds_wgs84': [W, S, E, N],
    'crs': 'GCJ-02', 'unit': 'm', 'min': float(grid.min()), 'max': float(grid.max()),
    'mean': round(float(grid.mean()), 1), 'source': 'SRTM / Copernicus DEM (Terrain Tiles)',
    'resolution_m': round((E-W)*111320*math.cos(math.radians((S+N)/2))/GW, 1)
}
json.dump(meta, open(os.path.join(OUT_DIR, 'dem.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)

# quick preview image
mn, mx = float(grid.min()), float(grid.max())
norm = (grid - mn) / (mx - mn)
Image.fromarray((norm * 255).astype(np.uint8)).resize((GW*2, GH*2)).save(os.path.join(ROOT, '_tmp_tiles', 'dem_preview.png'))
np.save(os.path.join(ROOT, '_tmp_tiles', 'dem.npy'), grid)
print('saved', meta)

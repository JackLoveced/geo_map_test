// GeoTIFF import: reads the first band with geotiff.js, normalises common CRSs
// to WGS84 bounds and downsamples very large rasters for interactive use.

import { fromArrayBuffer } from 'geotiff';
import proj4 from 'proj4';
import { resampleGrid } from './raster.js';

const WGS84 = '+proj=longlat +datum=WGS84 +no_defs';

function utmDef(epsg) {
  if (epsg >= 32601 && epsg <= 32660) return `+proj=utm +zone=${epsg - 32600} +datum=WGS84 +units=m +no_defs`;
  if (epsg >= 32701 && epsg <= 32760) return `+proj=utm +zone=${epsg - 32700} +south +datum=WGS84 +units=m +no_defs`;
  return null;
}

async function resolveProjDef(epsg) {
  if (!epsg) return null;
  if (epsg === 4326 || epsg === 4490 || epsg === 4214) return WGS84;
  if (epsg === 3857 || epsg === 900913 || epsg === 102100) return '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs';
  const utm = utmDef(epsg);
  if (utm) return utm;
  // A few common CGCS2000 / Web Mercator aliases
  const known = {
    4547: '+proj=tmerc +lat_0=0 +lon_0=114 +k=1 +x_0=500000 +y_0=0 +ellps=GRS80 +units=m +no_defs',
    4548: '+proj=tmerc +lat_0=0 +lon_0=117 +k=1 +x_0=500000 +y_0=0 +ellps=GRS80 +units=m +no_defs',
    4549: '+proj=tmerc +lat_0=0 +lon_0=120 +k=1 +x_0=500000 +y_0=0 +ellps=GRS80 +units=m +no_defs',
  };
  if (known[epsg]) return known[epsg];
  // Try epsg.io for uncommon projections (best effort, 4s timeout).
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(`https://epsg.io/${epsg}.proj4`, { signal: ctrl.signal });
    clearTimeout(t);
    if (res.ok) {
      const text = (await res.text()).trim();
      if (text.startsWith('+proj=')) return text;
    }
  } catch { /* ignore */ }
  return null;
}

export async function parseGeoTIFFFile(file) {
  const buf = await file.arrayBuffer();
  let tiff;
  try {
    tiff = await fromArrayBuffer(buf);
  } catch (e) {
    throw new Error('无法解析该 GeoTIFF 文件，请确认文件格式正确');
  }
  const image = await tiff.getImage();
  const width = image.getWidth();
  const height = image.getHeight();
  if (width * height > 36e6) throw new Error('栅格尺寸过大（超过 3600 万像元），请先重采样后再上传');
  const geoKeys = image.getGeoKeys?.() || {};
  const epsg = geoKeys.ProjectedCSTypeGeoKey || geoKeys.GeographicTypeGeoKey || 4326;
  let bboxNative;
  try { bboxNative = image.getBoundingBox(); } catch { bboxNative = null; }
  if (!bboxNative || bboxNative.length < 4) throw new Error('该 TIFF 缺少地理参考信息（GeoKeys / ModelTiepoint）');
  const [minX, minY, maxX, maxY] = bboxNative;
  let bounds;
  if (epsg === 4326 || epsg === 4490 || epsg === 4214 || (Math.abs(minX) <= 180 && Math.abs(maxX) <= 180 && Math.abs(minY) <= 90 && Math.abs(maxY) <= 90 && epsg === 4326)) {
    bounds = [minX, minY, maxX, maxY];
  } else {
    const def = await resolveProjDef(epsg);
    if (!def) throw new Error(`暂不支持 EPSG:${epsg} 投影，请转换为 EPSG:4326 或 EPSG:3857 后再导入`);
    const conv = proj4(def, WGS84);
    const corners = [
      conv.forward([minX, minY]), conv.forward([maxX, minY]),
      conv.forward([minX, maxY]), conv.forward([maxX, maxY]),
    ];
    bounds = [
      Math.min(...corners.map((c) => c[0])), Math.min(...corners.map((c) => c[1])),
      Math.max(...corners.map((c) => c[0])), Math.max(...corners.map((c) => c[1])),
    ];
    if (!bounds.every(Number.isFinite)) throw new Error(`EPSG:${epsg} 坐标转换失败`);
  }
  if (!(bounds[2] > bounds[0] && bounds[3] > bounds[1])) throw new Error('GeoTIFF 地理范围无效');

  let rasters;
  try {
    rasters = await image.readRasters({ interleave: false });
  } catch (e) {
    throw new Error('读取 GeoTIFF 波段数据失败，可能使用了暂不支持的压缩方式');
  }
  const bands = Array.isArray(rasters) ? rasters : [rasters];
  if (!bands.length) throw new Error('GeoTIFF 中没有可读取的波段');
  const band = bands[0];
  const noDataRaw = image.getGDALNoData?.();
  const noData = noDataRaw == null || noDataRaw === '' ? null : Number(noDataRaw);
  const data = new Float32Array(width * height);
  let validCount = 0;
  for (let i = 0; i < data.length; i++) {
    let v = Number(band[i]);
    if (!Number.isFinite(v)) { data[i] = NaN; continue; }
    if (noData != null && v === noData) { data[i] = NaN; continue; }
    if (noData == null && v <= -9999) { data[i] = NaN; continue; }
    data[i] = v;
    validCount++;
  }
  if (!validCount) throw new Error('GeoTIFF 第一波段没有有效像元');
  let grid = { width, height, bounds, data };
  grid = resampleGrid(grid, 512);
  return {
    grid,
    bandCount: bands.length,
    epsg,
    originalWidth: width,
    originalHeight: height,
    resampled: grid.width !== width || grid.height !== height,
  };
}

export function parseGeoJSONText(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error('GeoJSON 文件不是有效的 JSON 文本'); }
  let features = [];
  if (obj?.type === 'FeatureCollection') features = obj.features || [];
  else if (obj?.type === 'Feature') features = [obj];
  else if (obj?.type && obj?.coordinates) features = [{ type: 'Feature', properties: {}, geometry: obj }];
  else throw new Error('不是有效的 GeoJSON 对象（需为 FeatureCollection / Feature / Geometry）');
  features = features.filter((f) => f && f.geometry && f.geometry.type);
  if (!features.length) throw new Error('GeoJSON 中没有可显示的要素');
  if (features.length > 5000) throw new Error('要素数量超过 5000，请先抽样或简化后再导入');
  features = features.map((f, i) => ({
    type: 'Feature',
    id: f.id ?? i + 1,
    properties: { ...(f.properties || {}), name: f.properties?.name || f.properties?.NAME || f.properties?.Name || `要素 ${i + 1}` },
    geometry: f.geometry,
  }));
  return { type: 'FeatureCollection', features };
}

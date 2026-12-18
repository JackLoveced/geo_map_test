// Basemap definitions. Amap tiles are GCJ-02 (demo overlays are pre-shifted to match);
// Esri basemaps are WGS84. Esri Light Gray labels come from the reference layer.

export const BASEMAPS = {
  amap: {
    id: 'amap',
    name: '高德标准',
    desc: '中文路网 · 标准配色',
    thumb: '/thumbs/amap.png',
    crs: 'GCJ-02',
    attribution: '© 高德地图',
    layers: [
      {
        url: 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
        subdomains: ['1', '2', '3', '4'],
        maxZoom: 18,
      },
    ],
  },
  satellite: {
    id: 'satellite',
    name: '高德卫星',
    desc: '卫星影像 · 叠加路网标注',
    thumb: '/thumbs/satellite.png',
    crs: 'GCJ-02',
    attribution: '© 高德地图',
    layers: [
      {
        url: 'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
        subdomains: ['1', '2', '3', '4'],
        maxZoom: 18,
      },
      {
        url: 'https://webst0{s}.is.autonavi.com/appmaptile?style=8&x={x}&y={y}&z={z}',
        subdomains: ['1', '2', '3', '4'],
        maxZoom: 18,
      },
    ],
  },
  topo: {
    id: 'topo',
    name: '地形图',
    desc: 'Esri 地形晕渲 · 等高线',
    thumb: '/thumbs/topo.jpg',
    crs: 'WGS84',
    attribution: '© Esri · World Topo Map',
    layers: [
      {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
        maxZoom: 18,
      },
    ],
  },
  light: {
    id: 'light',
    name: '浅色极简',
    desc: 'Esri 浅灰底图 · 突出数据',
    thumb: '/thumbs/light.jpg',
    crs: 'WGS84',
    attribution: '© Esri · Light Gray Canvas',
    layers: [
      {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        maxZoom: 16,
      },
      {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        maxZoom: 16,
      },
    ],
  },
};

export const BASEMAP_LIST = Object.values(BASEMAPS);

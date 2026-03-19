/* ============================================================
   Ollama GPU Hosts Globe — CesiumJS Application
   ============================================================ */

// ---- Configuration ----
const VRAM_COLORS = {
  lt8:     Cesium.Color.fromCssColorString('#00ff88'),
  '8to16': Cesium.Color.fromCssColorString('#ffaa00'),
  '16to24':Cesium.Color.fromCssColorString('#ff6600'),
  gte24:   Cesium.Color.fromCssColorString('#ff0044'),
  unknown: Cesium.Color.fromCssColorString('#4488ff')
};

const VRAM_LABELS = {
  lt8:     '< 8 GB',
  '8to16': '8–16 GB',
  '16to24':'16–24 GB',
  gte24:   '≥ 24 GB',
  unknown: 'Unknown'
};

let allHosts = [];
let visibleHosts = [];
let isRotating = false;
let pointPrimitives = null;
let billboardCollection = null;
let viewer = null;
let hoveredIndex = -1;

// ---- Initialize Cesium ----
Cesium.Ion.defaultAccessToken = null;

viewer = new Cesium.Viewer('cesiumContainer', {
  imageryProvider: new Cesium.UrlTemplateImageryProvider({
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/dark_nolabels/{z}/{x}/{y}.png',
    credit: 'Map tiles by Carto, under CC BY 3.0. Data by OpenStreetMap, under ODbL.',
    subdomains: 'abcd',
    minimumLevel: 0,
    maximumLevel: 18
  }),
  baseLayerPicker: false,
  animation: false,
  timeline: false,
  fullscreenButton: false,
  vrButton: false,
  homeButton: false,
  infoBox: false,
  selectionIndicator: false,
  navigationHelpButton: false,
  geocoder: false,
  sceneModePicker: false,
  projectionPicker: false,
  requestRenderMode: false,
  maximumRenderTimeChange: Infinity
});

// Dark sky & atmosphere
viewer.scene.backgroundColor = Cesium.Color.BLACK;
viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#050510');
viewer.scene.globe.showGroundAtmosphere = true;
viewer.scene.globe.enableLighting = true;
viewer.scene.globe.atmosphereLightIntensity = 8.0;
viewer.scene.globe.atmosphereRayleighCoefficient = new Cesium.Cartesian3(
  1.5e-6, 8.0e-6, 2.0e-5
);
viewer.scene.globe.atmosphereMieCoefficient = new Cesium.Cartesian3(
  2.0e-6, 2.0e-6, 2.0e-6
);

// Atmosphere ring (vivid green tint)
viewer.scene.skyAtmosphere.show = true;
viewer.scene.skyAtmosphere.atmosphereLightIntensity = 20.0;
viewer.scene.skyAtmosphere.atmosphereRayleighCoefficient = new Cesium.Cartesian3(
  1e-6, 3e-5, 8e-6
);
viewer.scene.skyAtmosphere.atmosphereMieCoefficient = new Cesium.Cartesian3(
  5e-6, 5e-6, 5e-6
);
viewer.scene.skyAtmosphere.atmosphereRayleighScaleHeight = 12000;
viewer.scene.skyAtmosphere.atmosphereMieScaleHeight = 4000;

// Star background
viewer.scene.skyBox.show = true;
viewer.scene.sun.show = true;
viewer.scene.moon.show = false;

// Remove fog
viewer.scene.fog.enabled = false;

// Set initial camera — view from space showing Europe/Asia
viewer.camera.setView({
  destination: Cesium.Cartesian3.fromDegrees(45, 25, 18000000),
  orientation: {
    heading: 0,
    pitch: Cesium.Math.toRadians(-90),
    roll: 0
  }
});

// ---- Load Host Data ----
async function loadHosts() {
  try {
    const resp = await fetch('./hosts.json');
    allHosts = await resp.json();
    visibleHosts = [...allHosts];
    updateStats();
    renderPoints();
  } catch (e) {
    console.error('Failed to load hosts:', e);
  }
}

// ---- Render Points ----
function renderPoints() {
  // Remove existing
  if (pointPrimitives) {
    viewer.scene.primitives.remove(pointPrimitives);
  }
  
  pointPrimitives = viewer.scene.primitives.add(new Cesium.PointPrimitiveCollection());
  
  for (let i = 0; i < visibleHosts.length; i++) {
    const h = visibleHosts[i];
    const color = VRAM_COLORS[h.vc] || VRAM_COLORS.unknown;
    
    pointPrimitives.add({
      position: Cesium.Cartesian3.fromDegrees(h.lo, h.la, 0),
      pixelSize: getPointSize(h),
      color: color.withAlpha(0.85),
      outlineColor: color.withAlpha(0.3),
      outlineWidth: 1,
      id: i,
      disableDepthTestDistance: Number.POSITIVE_INFINITY
    });
  }
}

function getPointSize(h) {
  // Larger points for higher VRAM
  if (h.vc === 'gte24') return 7;
  if (h.vc === '16to24') return 6;
  if (h.vc === '8to16') return 5;
  if (h.vc === 'lt8') return 4;
  return 3; // unknown
}

// ---- Stats ----
function updateStats() {
  const countries = new Set(allHosts.map(h => h.co));
  const withVram = allHosts.filter(h => h.v > 0).length;
  
  document.getElementById('stat-total').textContent = formatNum(allHosts.length);
  document.getElementById('stat-countries').textContent = formatNum(countries.size);
  document.getElementById('stat-vram').textContent = formatNum(withVram);
  document.getElementById('stat-visible').textContent = formatNum(visibleHosts.length);
}

function formatNum(n) {
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

// ---- Search ----
const searchInput = document.getElementById('search-input');
let searchTimeout = null;

searchInput.addEventListener('input', () => {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) {
      visibleHosts = [...allHosts];
    } else {
      visibleHosts = allHosts.filter(h => {
        return h.ip.toLowerCase().includes(q) ||
          (h.ci && h.ci.toLowerCase().includes(q)) ||
          (h.o && h.o.toLowerCase().includes(q)) ||
          (h.co && h.co.toLowerCase().includes(q)) ||
          (h.am && h.am.toLowerCase().includes(q)) ||
          (h.rm && h.rm.toLowerCase().includes(q)) ||
          (h.g && h.g.toLowerCase().includes(q));
      });
    }
    document.getElementById('stat-visible').textContent = formatNum(visibleHosts.length);
    renderPoints();
  }, 300);
});

// ---- Hover / Tooltip ----
const infoPopup = document.getElementById('info-popup');
const infoContent = document.getElementById('info-content');
const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);

handler.setInputAction(function(movement) {
  const picked = viewer.scene.pick(movement.endPosition);
  
  if (Cesium.defined(picked) && Cesium.defined(picked.primitive) && picked.primitive instanceof Cesium.PointPrimitive) {
    const idx = picked.primitive.id;
    if (idx !== undefined && idx >= 0 && idx < visibleHosts.length) {
      const h = visibleHosts[idx];
      showTooltip(movement.endPosition, h);
      
      // Highlight point
      if (hoveredIndex !== idx) {
        if (hoveredIndex >= 0 && hoveredIndex < pointPrimitives.length) {
          const prev = pointPrimitives.get(hoveredIndex);
          if (prev) prev.pixelSize = getPointSize(visibleHosts[hoveredIndex]);
        }
        picked.primitive.pixelSize = picked.primitive.pixelSize + 4;
        hoveredIndex = idx;
      }
      return;
    }
  }
  
  // Reset hover
  if (hoveredIndex >= 0 && hoveredIndex < pointPrimitives.length) {
    const prev = pointPrimitives.get(hoveredIndex);
    if (prev) prev.pixelSize = getPointSize(visibleHosts[hoveredIndex]);
  }
  hoveredIndex = -1;
  infoPopup.classList.add('hidden');
}, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

function showTooltip(screenPos, h) {
  const vramText = h.v > 0 ? `${h.v} GB` : 'Unknown';
  const vramLabel = VRAM_LABELS[h.vc] || 'Unknown';
  const models = h.am ? h.am.split(',').map(m => m.trim()).filter(m => m) : [];
  const running = h.rm ? h.rm.split(',').map(m => m.trim()).filter(m => m) : [];
  
  let html = `
    <div><span class="info-label">IP</span> <span class="info-val">${h.ip}:${h.p}</span></div>
    <div><span class="info-label">Location</span> <span class="info-val">${h.ci || '—'}, ${h.co || '—'}</span></div>
    <div><span class="info-label">Org</span> <span class="info-val">${h.o || '—'}</span></div>
    <div><span class="info-label">GPU</span> <span class="info-val">${h.g || '—'}</span></div>
    <div><span class="info-label">VRAM</span> <span class="info-val">${vramText} (${vramLabel})</span></div>
  `;
  
  if (running.length > 0) {
    html += `<div><span class="info-label">Running</span> <span class="info-val">${running.join(', ')}</span></div>`;
  }
  
  if (models.length > 0) {
    html += `<div class="info-models"><span class="info-label">Available models (${models.length})</span><br>${models.join(', ')}</div>`;
  }
  
  infoContent.innerHTML = html;
  infoPopup.classList.remove('hidden');
  
  // Position tooltip
  const x = screenPos.x + 20;
  const y = screenPos.y - 20;
  const rect = infoPopup.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  
  infoPopup.style.left = (x + 420 > vw ? x - 440 : x) + 'px';
  infoPopup.style.top = (y + rect.height > vh ? vh - rect.height - 10 : y) + 'px';
}

// ---- Rotation ----
const rotationBtn = document.getElementById('rotation-btn');

function toggleRotation() {
  isRotating = !isRotating;
  rotationBtn.textContent = isRotating ? '● Rotation ON' : '◉ Rotation OFF';
  rotationBtn.classList.toggle('active', isRotating);
}

rotationBtn.addEventListener('click', toggleRotation);

document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && document.activeElement !== searchInput) {
    e.preventDefault();
    toggleRotation();
  }
});

// Rotation animation
viewer.clock.onTick.addEventListener(() => {
  if (isRotating) {
    viewer.camera.rotate(Cesium.Cartesian3.UNIT_Z, Cesium.Math.toRadians(0.05));
  }
});

// ---- Initialize ----
loadHosts();

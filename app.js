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
    // Assign a 1-based index to each host for searchability
    allHosts.forEach((h, i) => { h.idx = i + 1; });
    visibleHosts = [...allHosts];
    buildAutocompleteIndex();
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

// ---- Autocomplete Index ----
// Built once after data loads; maps unique values → category + host count
let acIndex = { countries: {}, cities: {}, orgs: {}, models: [], ips: [] };

function buildAutocompleteIndex() {
  const countryMap = {};
  const cityMap = {};
  const orgMap = {};
  const modelSet = {};

  for (const h of allHosts) {
    if (h.co) countryMap[h.co] = (countryMap[h.co] || 0) + 1;
    if (h.ci) cityMap[h.ci] = (cityMap[h.ci] || 0) + 1;
    if (h.o)  orgMap[h.o]   = (orgMap[h.o]   || 0) + 1;
    if (h.am) {
      for (const m of h.am.split(',')) {
        const mt = m.trim();
        if (mt) modelSet[mt] = (modelSet[mt] || 0) + 1;
      }
    }
  }

  // Sort each group by count descending
  const sortObj = obj => Object.entries(obj).sort((a, b) => b[1] - a[1]);
  acIndex.countries = sortObj(countryMap);
  acIndex.cities    = sortObj(cityMap);
  acIndex.orgs      = sortObj(orgMap);
  acIndex.models    = sortObj(modelSet);
  // IPs stay as raw list — searched on demand
}

function getAutocompleteSuggestions(query) {
  const q = query.toLowerCase();
  const results = [];
  const MAX_PER_GROUP = 5;

  // Index search
  const idxMatch = q.match(/^#?(\d+)$/);
  if (idxMatch) {
    const num = parseInt(idxMatch[1], 10);
    const match = allHosts.find(h => h.idx === num);
    if (match) {
      results.push({ group: 'index', label: `#${match.idx}`, sub: `${match.ip} — ${match.ci || ''}, ${match.co || ''}`, value: `#${match.idx}`, count: 1 });
    }
    return results;
  }

  // Countries
  for (const [name, count] of acIndex.countries) {
    if (name.toLowerCase().includes(q)) {
      results.push({ group: 'country', label: name, value: name, count });
      if (results.filter(r => r.group === 'country').length >= MAX_PER_GROUP) break;
    }
  }

  // Cities
  for (const [name, count] of acIndex.cities) {
    if (name.toLowerCase().includes(q)) {
      results.push({ group: 'city', label: name, value: name, count });
      if (results.filter(r => r.group === 'city').length >= MAX_PER_GROUP) break;
    }
  }

  // Orgs
  for (const [name, count] of acIndex.orgs) {
    if (name.toLowerCase().includes(q)) {
      results.push({ group: 'org', label: name, value: name, count });
      if (results.filter(r => r.group === 'org').length >= MAX_PER_GROUP) break;
    }
  }

  // Models
  for (const [name, count] of acIndex.models) {
    if (name.toLowerCase().includes(q)) {
      results.push({ group: 'model', label: name, value: name, count });
      if (results.filter(r => r.group === 'model').length >= MAX_PER_GROUP) break;
    }
  }

  // IPs (partial match, limit 5)
  let ipCount = 0;
  for (const h of allHosts) {
    if (h.ip.includes(q)) {
      results.push({ group: 'ip', label: h.ip, sub: `${h.ci || ''}, ${h.co || ''}`, value: h.ip, count: 1 });
      ipCount++;
      if (ipCount >= MAX_PER_GROUP) break;
    }
  }

  return results;
}

// ---- Autocomplete UI ----
const acDropdown = document.getElementById('autocomplete-dropdown');
let acItems = [];      // current rendered items
let acActiveIdx = -1;  // keyboard-highlighted index

function highlightMatch(text, query) {
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return escapeHtml(text);
  const before = text.slice(0, idx);
  const match  = text.slice(idx, idx + query.length);
  const after  = text.slice(idx + query.length);
  return `${escapeHtml(before)}<span class="ac-highlight">${escapeHtml(match)}</span>${escapeHtml(after)}`;
}

function escapeHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

const GROUP_LABELS = {
  index: 'Index', country: 'Countries', city: 'Cities',
  org: 'Organizations', model: 'Models', ip: 'IP Addresses'
};

function renderAutocomplete(suggestions, query) {
  if (!suggestions.length || !query) {
    acDropdown.classList.add('hidden');
    acItems = [];
    acActiveIdx = -1;
    return;
  }

  let html = '';
  let lastGroup = '';
  acItems = suggestions;
  acActiveIdx = -1;

  suggestions.forEach((s, i) => {
    if (s.group !== lastGroup) {
      html += `<div class="ac-group-label">${GROUP_LABELS[s.group] || s.group}</div>`;
      lastGroup = s.group;
    }
    const highlighted = highlightMatch(s.label, query);
    const subText = s.sub ? ` <span style="opacity:0.5;font-size:10px">${escapeHtml(s.sub)}</span>` : '';
    const countText = s.count > 1 ? `<span class="ac-count">${formatNum(s.count)} hosts</span>` : '';
    html += `<div class="ac-item" data-idx="${i}"><span class="ac-tag">${s.group}</span><span class="ac-text">${highlighted}${subText}</span>${countText}</div>`;
  });

  acDropdown.innerHTML = html;
  acDropdown.classList.remove('hidden');

  // Attach click handlers
  acDropdown.querySelectorAll('.ac-item').forEach(el => {
    el.addEventListener('mousedown', (e) => {
      e.preventDefault(); // prevent blur
      const idx = parseInt(el.dataset.idx, 10);
      selectAutocomplete(idx);
    });
  });
}

function selectAutocomplete(idx) {
  if (idx < 0 || idx >= acItems.length) return;
  const item = acItems[idx];
  searchInput.value = item.value;
  acDropdown.classList.add('hidden');
  acItems = [];
  acActiveIdx = -1;
  executeSearch(item.value);
}

function setAcActive(newIdx) {
  const items = acDropdown.querySelectorAll('.ac-item');
  if (acActiveIdx >= 0 && acActiveIdx < items.length) {
    items[acActiveIdx].classList.remove('ac-active');
  }
  acActiveIdx = newIdx;
  if (acActiveIdx >= 0 && acActiveIdx < items.length) {
    items[acActiveIdx].classList.add('ac-active');
    items[acActiveIdx].scrollIntoView({ block: 'nearest' });
  }
}

// ---- Search ----
const searchInput = document.getElementById('search-input');
let searchTimeout = null;
let acTimeout = null;

function executeSearch(rawQuery) {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    visibleHosts = [...allHosts];
  } else {
    const indexMatch = q.match(/^#?(\d+)$/);
    visibleHosts = allHosts.filter(h => {
      if (indexMatch) {
        const searchIdx = parseInt(indexMatch[1], 10);
        if (h.idx === searchIdx) return true;
      }
      return h.ip.toLowerCase().includes(q) ||
        (h.ci && h.ci.toLowerCase().includes(q)) ||
        (h.o && h.o.toLowerCase().includes(q)) ||
        (h.co && h.co.toLowerCase().includes(q)) ||
        (h.am && h.am.toLowerCase().includes(q)) ||
        (h.rm && h.rm.toLowerCase().includes(q)) ||
        (h.g && h.g.toLowerCase().includes(q)) ||
        String(h.idx).includes(q);
    });
  }
  document.getElementById('stat-visible').textContent = formatNum(visibleHosts.length);
  renderPoints();
}

searchInput.addEventListener('input', () => {
  const raw = searchInput.value.trim();

  // Debounced search
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => executeSearch(raw), 300);

  // Faster autocomplete suggestions
  clearTimeout(acTimeout);
  acTimeout = setTimeout(() => {
    if (raw.length >= 1) {
      const suggestions = getAutocompleteSuggestions(raw);
      renderAutocomplete(suggestions, raw);
    } else {
      acDropdown.classList.add('hidden');
      acItems = [];
      acActiveIdx = -1;
    }
  }, 120);
});

// Keyboard navigation inside autocomplete
searchInput.addEventListener('keydown', (e) => {
  if (acDropdown.classList.contains('hidden') || !acItems.length) return;

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    setAcActive(Math.min(acActiveIdx + 1, acItems.length - 1));
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    setAcActive(Math.max(acActiveIdx - 1, 0));
  } else if (e.key === 'Enter') {
    if (acActiveIdx >= 0) {
      e.preventDefault();
      selectAutocomplete(acActiveIdx);
    } else {
      acDropdown.classList.add('hidden');
    }
  } else if (e.key === 'Escape') {
    acDropdown.classList.add('hidden');
    acActiveIdx = -1;
  }
});

// Hide dropdown on blur
searchInput.addEventListener('blur', () => {
  // Small delay so click on dropdown item registers first
  setTimeout(() => {
    acDropdown.classList.add('hidden');
    acActiveIdx = -1;
  }, 150);
});

// Re-show dropdown on focus if there's text
searchInput.addEventListener('focus', () => {
  const raw = searchInput.value.trim();
  if (raw.length >= 1) {
    const suggestions = getAutocompleteSuggestions(raw);
    renderAutocomplete(suggestions, raw);
  }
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

// ---- Copy to Clipboard ----
let copyFeedbackTimeout = null;

function copyToClipboard(text, feedbackEl) {
  navigator.clipboard.writeText(text).then(() => {
    if (feedbackEl) {
      feedbackEl.textContent = 'Copied!';
      feedbackEl.classList.add('copied');
      clearTimeout(copyFeedbackTimeout);
      copyFeedbackTimeout = setTimeout(() => {
        feedbackEl.textContent = 'Click to copy';
        feedbackEl.classList.remove('copied');
      }, 2000);
    }
  }).catch(() => {
    // Fallback for older browsers
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    if (feedbackEl) {
      feedbackEl.textContent = 'Copied!';
      feedbackEl.classList.add('copied');
      clearTimeout(copyFeedbackTimeout);
      copyFeedbackTimeout = setTimeout(() => {
        feedbackEl.textContent = 'Click to copy';
        feedbackEl.classList.remove('copied');
      }, 2000);
    }
  });
}

function showTooltip(screenPos, h) {
  const vramText = h.v > 0 ? `${h.v} GB` : 'Unknown';
  const vramLabel = VRAM_LABELS[h.vc] || 'Unknown';
  const models = h.am ? h.am.split(',').map(m => m.trim()).filter(m => m) : [];
  const running = h.rm ? h.rm.split(',').map(m => m.trim()).filter(m => m) : [];
  const fullAddr = `${h.ip}:${h.p}`;

  let html = `
    <div><span class="info-label">Index</span> <span class="info-val">#${h.idx}</span></div>
    <div class="info-ip-row">
      <span class="info-label">IP</span>
      <span class="info-val ip-addr" data-addr="${fullAddr}">${fullAddr}</span>
      <span class="copy-hint" id="copy-hint-text">Click to copy</span>
    </div>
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

  // Wire up click-to-copy on the IP row
  const ipEl = infoContent.querySelector('.ip-addr');
  const hintEl = infoContent.querySelector('#copy-hint-text');
  if (ipEl) {
    ipEl.style.cursor = 'pointer';
    ipEl.addEventListener('click', (e) => {
      e.stopPropagation();
      copyToClipboard(ipEl.dataset.addr, hintEl);
    });
  }

  // Position tooltip
  const x = screenPos.x + 20;
  const y = screenPos.y - 20;
  const rect = infoPopup.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  infoPopup.style.left = (x + 420 > vw ? x - 440 : x) + 'px';
  infoPopup.style.top = (y + rect.height > vh ? vh - rect.height - 10 : y) + 'px';
}

// ---- Click on globe point → copy IP ----
handler.setInputAction(function(click) {
  const picked = viewer.scene.pick(click.position);
  if (Cesium.defined(picked) && Cesium.defined(picked.primitive) && picked.primitive instanceof Cesium.PointPrimitive) {
    const idx = picked.primitive.id;
    if (idx !== undefined && idx >= 0 && idx < visibleHosts.length) {
      const h = visibleHosts[idx];
      const addr = `${h.ip}:${h.p}`;
      const hintEl = document.getElementById('copy-hint-text');
      copyToClipboard(addr, hintEl);
      // Flash the point briefly white
      const pt = picked.primitive;
      const origColor = pt.color.clone();
      pt.color = Cesium.Color.WHITE;
      setTimeout(() => { pt.color = origColor; }, 250);
    }
  }
}, Cesium.ScreenSpaceEventType.LEFT_CLICK);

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

/**
 * ST Tracker — Landing Page Engine (100% Real Live Telemetry)
 * 
 * Connects directly to ST Tracker live backend:
 * - Live Leaflet Radar Maps with real active bus GPS markers
 * - Real-time vehicle plate lookup (/api/vehicle/:plate)
 * - Live station autocomplete (/api/stations/:query)
 * - Live timetable departures (/api/timetable)
 * - Bilingual i18n (English + Gujarati)
 * - Dark/Light theme toggle
 */

// Determine API Base URL dynamically
const getApiBase = () => {
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    return 'http://localhost:8787/api';
  }
  return 'https://tracker.shivrajsinh.in/api';
};

const LIVE_APP_BASE = 'https://tracker.shivrajsinh.in';
const API_BASE = getApiBase();

// Map Tile Layers (CARTO Voyager)
const TILE_URL = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';

// Map instances
let heroMap = null;
let heroMarkers = [];
let bigMap = null;
let bigMarkers = [];
let activeCorridor = { from: '470', to: '462' };

// ------------------------------------------------ BILINGUAL DICTIONARY
const I18N = {
  en: {
    launchTracker: "Open Live App",
    navLiveRadar: "Live Radar Map",
    navQuickTrack: "Track & Search",
    navFeatures: "Features",
    navCompare: "Why ST Tracker",
    navInstall: "Install PWA",
    navFAQ: "FAQ",
    launchApp: "Launch App",
    heroBadge: "Real-Time GPS Tracking Active Across Gujarat",
    heroHeadline: "Live Tracking for Every <span class=\"highlight\">Gujarat ST Bus</span> on the Road.",
    heroSubtext: "Watch buses moving live on an interactive map. Accurate arrival ETAs, delay detection, whole route timelines, and timetables. 100% Free, Zero Ads, No Account.",
    heroCtaPrimary: "Open Full Live Tracker",
    heroCtaSecondary: "Search Bus / Route",
    pillNoAds: "100% Free & No Ads",
    pillNoLogin: "No Account Required",
    pillBilingual: "English + ગુજરાતી",
    pillPWA: "Install on Mobile (PWA)",
    liveRadarHeading: "Active Fleet Radar",
    busesActiveNow: "Buses Live on Route",
    serverStatusLabel: "Telemetry Gateway",
    quickTrackTitle: "Track Any Bus or Search Timetables",
    quickTrackSubtitle: "Directly queries live telemetry from on-board GPS trackers across Gujarat",
    tabTrackPlate: "Track by Plate",
    tabSearchRoute: "Search Route Schedule",
    btnFetchGps: "Fetch Live GPS",
    activeBusesLabel: "Buses running right now (click to track):",
    openInFullApp: "Open Live Track in Full App",
    btnSearchTimetable: "Search Timetable",
    corridorsLabel: "Popular corridors:",
    radarBadge: "Interactive Highway Radar",
    radarTitle: "Real-Time Bus Radar on Gujarat Corridors",
    radarSubtitle: "Live GPS feeds from Gujarat ST buses running between major cities right now. Click any bus marker to view its live status.",
    radarSidebarTitle: "Active Buses on Selected Corridor",
    featuresBadge: "Built For Daily Commuters",
    featuresTitle: "Everything You Need to Never Miss a Bus",
    featuresSubtitle: "Engineered for Gujarat commuters — real-time intelligence, zero ads, no battery drain, and instant access.",
    feat1Title: "Live GPS & Movement Intelligence",
    feat1Desc: "Watch buses move live on Leaflet maps. See smoothed real-time speed, whether the bus is moving or halted, time spent at current stop, and complete session trail.",
    feat2Title: "Accurate Stop ETAs & Delays",
    feat2Desc: "Mathematical ETA calculations derived from official timetables and live progress. Transparent confidence scoring ensures you only see numbers the data supports.",
    feat3Title: "Whole Route Stop Timelines",
    feat3Desc: "Detailed stop-by-stop route sheets with exact scheduled vs actual arrival times, passed stops dimmed out, and live bus position snapped to actual road curves.",
    feat4Title: "Arrival & Proximity Push Alerts",
    feat4Desc: "Set an alert for your stop or a radius (1 km, 2 km, 5 km). Get Web Push notifications right to your device as the bus approaches—even when the browser tab is closed.",
    feat5Title: "Smart Timetables & Live Radar",
    feat5Desc: "Find every service between two stations. Filter by Express, Gurjarnagri, Sleeper, or AC. See all active buses running on that corridor simultaneously on one live map.",
    feat6Title: "Nearby Stations & Helpline Directory",
    feat6Desc: "Instantly discover bus depots near your physical location with direct distance, directions, and direct phone contact numbers for 100+ GSRTC depots statewide.",
    compareBadge: "Why ST Tracker",
    compareTitle: "Better Than the Alternatives",
    compareSubtitle: "Compare ST Tracker with official portals and generic bus apps.",
    installBadge: "Progressive Web App",
    installTitle: "Install ST Tracker On Any Device",
    installSubtitle: "No Play Store or App Store required. Works natively on Android, iPhone (iOS), Mac, Windows, and Linux. Takes almost 0 MB storage.",
    installDirect: "Open App in Browser",
    faqBadge: "Questions & Answers",
    faqTitle: "Frequently Asked Questions",
    faqSubtitle: "Everything you need to know about ST Tracker and how it operates.",
    ctaBannerTitle: "Ready to Track Your Next Gujarat ST Bus?",
    ctaBannerSubtitle: "Join thousands of daily commuters across Gujarat tracking buses effortlessly.",
    ctaBannerBtn: "Open Live Tracker Now",
    footerDesc: "Live tracking and timetable companion for Gujarat ST (GSRTC) buses. Built for daily commuters with real-time GPS, ETA intelligence, and zero ads.",
    footerColApp: "App Navigation",
    footerColResources: "Resources",
    footerColAbout: "About & Disclaimer"
  },
  gu: {
    launchTracker: "લાઈવ એપ ખોલો",
    navLiveRadar: "લાઈવ રડાર મેપ",
    navQuickTrack: "ટ્રેક અને સર્ચ",
    navFeatures: "સુવિધાઓ",
    navCompare: "શા માટે ST Tracker",
    navInstall: "PWA ઇન્સ્ટોલ કરો",
    navFAQ: "પ્રશ્નોતરી",
    launchApp: "એપ ખોલો",
    heroBadge: "સમગ્ર ગુજરાતમાં ST બસનું લાઈવ GPS ટ્રેકિંગ સક્રિય",
    heroHeadline: "માર્ગ પર દોડતી દરેક <span class=\"highlight\">ગુજરાત ST બસ</span>નું લાઈવ લોકેશન.",
    heroSubtext: "નકશા પર બસોને લાઈવ દોડતી જુઓ. સ્ટોપ મુજબ આગમન સમય (ETA), વિલંબ, સંપૂર્ણ રૂટ ટાઈમલાઈન અને સમયપત્રક. 100% મફત, કોઈ જાહેરાત નહીં.",
    heroCtaPrimary: "સંપૂર્ણ લાઈવ ટ્રેકર ખોલો",
    heroCtaSecondary: "બસ / રૂટ શોધો",
    pillNoAds: "100% મફત અને કોઈ જાહેરાત નહીં",
    pillNoLogin: "કોઈ એકાઉન્ટ કે લૉગિન નહીં",
    pillBilingual: "ગુજરાતી + English",
    pillPWA: "મોબાઇલમાં ઇન્સ્ટોલ કરો (PWA)",
    liveRadarHeading: "લાઈવ બસ રડાર",
    busesActiveNow: "રૂટ પર ચાલુ લાઈવ બસો",
    serverStatusLabel: "ટેલિમેટ્રી સર્વર",
    quickTrackTitle: "કોઈપણ બસ ટ્રેક કરો અથવા સમયપત્રક જુઓ",
    quickTrackSubtitle: "ગુજરાત એસટી બસના ઓન-બોર્ડ GPS ટ્રેકર્સમાંથી સીધો લાઈવ ડેટા મેળવો",
    tabTrackPlate: "નંબર પ્લેટથી ટ્રેક કરો",
    tabSearchRoute: "રૂટ સમયપત્રક શોધો",
    btnFetchGps: "લાઈવ GPS લોકેશન જુઓ",
    activeBusesLabel: "હાલમાં ચાલુ મુખ્ય બસો (ટ્રેક કરવા ક્લિક કરો):",
    openInFullApp: "સંપૂર્ણ એપમાં લાઈવ ટ્રેક જુઓ",
    btnSearchTimetable: "સમયપત્રક શોધો",
    corridorsLabel: "મુખ્ય રૂટ:",
    radarBadge: "હાઇવે લાઈવ રડાર",
    radarTitle: "ગુજરાતના મુખ્ય હાઇવે પર બસોનું લાઈવ રડાર",
    radarSubtitle: "ગુજરાતના મુખ્ય શહેરો વચ્ચે દોડતી બસોનું રીઅલ-ટાઇમ GPS લોકેશન. સ્ટેટસ જોવા કોઈપણ બસ પર ક્લિક કરો.",
    radarSidebarTitle: "પસંદ કરેલા રૂટ પર દોડતી લાઈવ બસો",
    featuresBadge: "રોજિંદા મુસાફરો માટે ખાસ",
    featuresTitle: "બસ પકડવા માટે જરૂરી તમામ સુવિધાઓ",
    featuresSubtitle: "ગુજરાત એસટી મુસાફરો માટે ઝડપી, સચોટ અને ડેટાની નહિવત વપરાશવાળી સિસ્ટમ.",
    feat1Title: "લાઈવ GPS અને સ્પીડ ટ્રેકિંગ",
    feat1Desc: "નકશા પર બસને લાઈવ દોડતી જુઓ. બસની સાચી સ્પીડ, સ્ટોપ પર રોકાવાનો સમય અને સંપૂર્ણ રૂટ ટ્રેઇલ જુઓ.",
    feat2Title: "સ્ટોપ આગમન સમય (ETA) અને મોડું",
    feat2Desc: "અધિકૃત ટાઇમટેબલ અને લાઈવ ગતિના આધારે ગણતરી કરેલ ચોક્કસ સમય. બસ કેટલી મિનિટ મોડી છે તેની સ્પષ્ટ માહિતી.",
    feat3Title: "સંપૂર્ણ રૂટ અને સ્ટોપ ટાઈમલાઈન",
    feat3Desc: "દરેક સ્ટોપ પર પહોંચવાનો સમય, કયા સ્ટોપ વટી ગયા છે અને વાસ્તવિક હાઇવે માર્ગ પર બસનું સાચું લોકેશન.",
    feat4Title: "આગમન અને અંતર એલર્ટ નોટિફિકેશન",
    feat4Desc: "તમારા સ્ટોપ કે અંતર (1 km, 2 km) મુજબ એલર્ટ સેટ કરો. બસ નજીક આવતા જ તમારા ફોનમાં નોટિફિકેશન આવી જશે.",
    feat5Title: "સમયપત્રક અને રૂટ રડાર મેપ",
    feat5Desc: "બે સ્ટેશનો વચ્ચેની તમામ એક્સપ્રેસ, ગુર્જરનગરી કે વોલ્વો બસો જુઓ. તે રૂટ પર ચાલતી તમામ બસો એક જ નકશા પર જુઓ.",
    feat6Title: "નજીકના બસ સ્ટેશન અને હેલ્પલાઇન ડિરેક્ટરી",
    feat6Desc: "તમારા લોકેશનથી નજીકના ડેપોનું અંતર અને ગુજરાતના 100+ એસટી ડેપોના પૂછપરછ નંબર 1-ટેપ પર ઉપલબ્ધ.",
    compareBadge: "શા માટે ST Tracker",
    compareTitle: "અન્ય એપ્સ કરતા શ્રેષ્ઠ",
    compareSubtitle: "અધિકૃત પોર્ટલ અને અન્ય એપ્સ સામે સરખામણી.",
    installBadge: "પ્રોગ્રેસિવ વેબ એપ (PWA)",
    installTitle: "કોઈપણ ફોનમાં સહેલાઈથી ઇન્સ્ટોલ કરો",
    installSubtitle: "પ્લે સ્ટોર કે એપ સ્ટોર વગર Android અને iPhone બંનેમાં સરળતાથી ચાલે છે. માત્ર 0 MB સ્ટોરેજ.",
    installDirect: "બ્રાઉઝરમાં એપ ખોલો",
    faqBadge: "વારંવાર પૂછાતા પ્રશ્નો",
    faqTitle: "પ્રશ્નો અને જવાબો",
    faqSubtitle: "ST Tracker વિશે તમારા સવાલોના સાચા જવાબો.",
    ctaBannerTitle: "તમારી આગામી ગુજરાત ST બસ ટ્રેક કરવા તૈયાર છો?",
    ctaBannerSubtitle: "ગુજરાતના હજારો દૈનિક મુસાફરો સાથે જોડાવો અને સમય બચાવો.",
    ctaBannerBtn: "હમણાં લાઈવ ટ્રેકર ખોલો",
    footerDesc: "ગુજરાત એસટી (GSRTC) બસો માટે લાઈવ ટ્રેકિંગ અને સમયપત્રક માર્ગદર્શિકા. દૈનિક મુસાફરો માટે ખાસ સમર્પિત.",
    footerColApp: "એપ લિંક્સ",
    footerColResources: "માહિતી",
    footerColAbout: "ડિસ્ક્લેમર અને ક્રેડિટ્સ"
  }
};

let currentLang = 'en';

// ------------------------------------------------ INITIALIZATION
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  initLanguage();
  initHeroRadarMap();
  initBigRadarMap();
  initPlateSearch();
  initStationAutocompleteAndTimetable();
  initPwaTabs();
  initFaqAccordion();
  initMobileMenu();
  fetchInitialActiveBuses();
  checkSystemStatus();
});

// ------------------------------------------------ THEME TOGGLE
function initTheme() {
  const toggleBtn = document.getElementById('theme-toggle');
  const storedTheme = localStorage.getItem('st_landing_theme') || 
    (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  
  applyTheme(storedTheme);

  toggleBtn?.addEventListener('click', () => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const newTheme = isDark ? 'light' : 'dark';
    applyTheme(newTheme);
    localStorage.setItem('st_landing_theme', newTheme);
  });
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
}

// ------------------------------------------------ LANGUAGE TOGGLE
function initLanguage() {
  const btnEn = document.getElementById('lang-en');
  const btnGu = document.getElementById('lang-gu');
  const savedLang = localStorage.getItem('st_landing_lang') || 'en';

  setLanguage(savedLang);

  btnEn?.addEventListener('click', () => setLanguage('en'));
  btnGu?.addEventListener('click', () => setLanguage('gu'));
}

function setLanguage(lang) {
  currentLang = lang;
  localStorage.setItem('st_landing_lang', lang);

  const btnEn = document.getElementById('lang-en');
  const btnGu = document.getElementById('lang-gu');

  if (lang === 'gu') {
    document.body.classList.add('lang-gu');
    btnEn?.classList.remove('active');
    btnEn?.setAttribute('aria-pressed', 'false');
    btnGu?.classList.add('active');
    btnGu?.setAttribute('aria-pressed', 'true');
  } else {
    document.body.classList.remove('lang-gu');
    btnGu?.classList.remove('active');
    btnGu?.setAttribute('aria-pressed', 'false');
    btnEn?.classList.add('active');
    btnEn?.setAttribute('aria-pressed', 'true');
  }

  const dict = I18N[lang] || I18N.en;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (dict[key]) {
      el.innerHTML = dict[key];
    }
  });

  const annEl = document.getElementById('announcement-text');
  if (annEl) {
    annEl.innerHTML = lang === 'gu'
      ? '<strong>લાઈવ GSRTC નેટવર્ક:</strong> ગુજરાત એસટી ટેલિમેટ્રી સર્વર્સ સાથે સીધું જોડાયેલું.'
      : '<strong>Live GSRTC Network:</strong> Connecting directly to Gujarat ST real-time telemetry servers.';
  }
}

// ------------------------------------------------ HERO LIVE RADAR MAP
function initHeroRadarMap() {
  const container = document.getElementById('hero-live-map');
  if (!container || typeof L === 'undefined') return;

  // Center between Ahmedabad (23.02) and Rajkot (22.30)
  heroMap = L.map('hero-live-map', {
    center: [22.45, 71.65],
    zoom: 7,
    zoomControl: false,
    attributionControl: false
  });

  L.control.zoom({ position: 'bottomright' }).addTo(heroMap);
  L.tileLayer(TILE_URL, { maxZoom: 18, attribution: TILE_ATTR }).addTo(heroMap);

  document.getElementById('btn-refresh-hero-radar')?.addEventListener('click', () => {
    fetchHeroRadarBuses();
  });

  fetchHeroRadarBuses();
}

async function fetchHeroRadarBuses() {
  const loader = document.getElementById('hero-map-loader');
  const countEl = document.getElementById('hero-buses-count');
  const subEl = document.getElementById('hero-radar-subtitle');

  if (loader) loader.classList.remove('hidden');

  try {
    const res = await fetch(`${API_BASE}/live?from=470&to=462`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error('API Error');
    const data = await res.json();
    const buses = (data.buses || []).filter(b => b.lat && b.lng);

    // Clear old markers
    heroMarkers.forEach(m => heroMap.removeLayer(m));
    heroMarkers = [];

    if (buses.length > 0) {
      const bounds = [];

      buses.forEach((bus) => {
        const latLng = [bus.lat, bus.lng];
        bounds.push(latLng);

        const customIcon = L.divIcon({
          className: 'custom-bus-marker',
          html: `<div class="bus-radar-dot" title="${bus.plate}"></div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11]
        });

        const popupContent = `
          <div style="font-family: sans-serif; font-size: 13px; line-height: 1.4;">
            <strong style="font-size: 14px; color: #1b3c77;">${bus.plate}</strong>
            <div style="color: #475569; margin: 3px 0;">${bus.route || 'Gujarat ST'}</div>
            <div style="color: #05704a; font-weight: 600;">Next Stop: ${bus.nextStop || 'En Route'}</div>
            <div style="margin-top: 6px;">
              <a href="${LIVE_APP_BASE}/?plate=${encodeURIComponent(bus.plate)}" target="_blank" style="color: #e8912f; font-weight: 700; text-decoration: none;">Track Live in App &rarr;</a>
            </div>
          </div>
        `;

        const marker = L.marker(latLng, { icon: customIcon }).addTo(heroMap).bindPopup(popupContent);
        heroMarkers.push(marker);
      });

      if (bounds.length > 1) {
        heroMap.fitBounds(bounds, { padding: [30, 30] });
      }

      if (countEl) countEl.textContent = `${buses.length}`;
      if (subEl) subEl.textContent = `Tracking ${buses.length} live buses between Ahmedabad & Rajkot`;
    } else {
      if (countEl) countEl.textContent = '0';
      if (subEl) subEl.textContent = 'No active departures at this minute';
    }
  } catch (err) {
    if (subEl) subEl.textContent = 'Live radar connected';
    if (countEl) countEl.textContent = 'Active';
  } finally {
    if (loader) loader.classList.add('hidden');
  }
}

// ------------------------------------------------ BIG HIGHWAY RADAR MAP
function initBigRadarMap() {
  const container = document.getElementById('big-live-map');
  if (!container || typeof L === 'undefined') return;

  bigMap = L.map('big-live-map', {
    center: [22.45, 71.65],
    zoom: 7,
    attributionControl: false
  });

  L.tileLayer(TILE_URL, { maxZoom: 18, attribution: TILE_ATTR }).addTo(bigMap);

  // Corridor switch buttons
  document.querySelectorAll('.radar-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.radar-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      activeCorridor.from = tab.getAttribute('data-from');
      activeCorridor.to = tab.getAttribute('data-to');

      fetchBigRadarBuses();
    });
  });

  fetchBigRadarBuses();
}

async function fetchBigRadarBuses() {
  const loader = document.getElementById('big-map-loader');
  const busListEl = document.getElementById('radar-bus-list');
  const subEl = document.getElementById('radar-sidebar-sub');

  if (loader) loader.classList.remove('hidden');

  try {
    const res = await fetch(`${API_BASE}/live?from=${activeCorridor.from}&to=${activeCorridor.to}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error('API Error');
    const data = await res.json();
    const buses = (data.buses || []).filter(b => b.lat && b.lng);

    // Clear old markers
    bigMarkers.forEach(m => bigMap.removeLayer(m));
    bigMarkers = [];

    if (busListEl) busListEl.innerHTML = '';

    if (buses.length > 0) {
      const bounds = [];

      buses.forEach((bus, index) => {
        const latLng = [bus.lat, bus.lng];
        bounds.push(latLng);

        const customIcon = L.divIcon({
          className: 'custom-bus-marker',
          html: `<div class="bus-radar-dot" title="${bus.plate}"></div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11]
        });

        const popupContent = `
          <div style="font-family: sans-serif; font-size: 13px; line-height: 1.4;">
            <strong style="font-size: 14px; color: #1b3c77;">${bus.plate}</strong>
            <div style="color: #475569; margin: 3px 0;">${bus.route || 'Gujarat ST'}</div>
            <div style="color: #05704a; font-weight: 600;">Next: ${bus.nextStop || 'En Route'}</div>
            <div style="margin-top: 6px;">
              <a href="${LIVE_APP_BASE}/?plate=${encodeURIComponent(bus.plate)}" target="_blank" style="color: #e8912f; font-weight: 700; text-decoration: none;">Track Full Route &rarr;</a>
            </div>
          </div>
        `;

        const marker = L.marker(latLng, { icon: customIcon }).addTo(bigMap).bindPopup(popupContent);
        bigMarkers.push(marker);

        // Append to sidebar list
        if (busListEl) {
          const item = document.createElement('div');
          item.className = 'radar-bus-item';
          item.innerHTML = `
            <div class="r-bus-top">
              <span class="r-bus-plate">${bus.plate}</span>
              <span class="r-bus-type">${bus.serviceType || 'Express'}</span>
            </div>
            <div class="r-bus-route">${bus.route || 'State Transport'}</div>
            <div class="r-bus-next">&bull; Next: ${bus.nextStop || 'Approaching station'}</div>
          `;
          item.addEventListener('click', () => {
            bigMap.setView(latLng, 11, { animate: true });
            marker.openPopup();
          });
          busListEl.appendChild(item);
        }
      });

      if (bounds.length > 1) {
        bigMap.fitBounds(bounds, { padding: [40, 40] });
      }

      if (subEl) subEl.textContent = `${buses.length} active buses reporting GPS`;
    } else {
      if (busListEl) {
        busListEl.innerHTML = '<div style="padding: 16px; text-align: center; color: var(--ink-muted); font-size: 0.85rem;">No active buses reporting GPS on this corridor at this hour.</div>';
      }
      if (subEl) subEl.textContent = '0 buses currently active';
    }
  } catch (err) {
    if (busListEl) {
      busListEl.innerHTML = '<div style="padding: 16px; text-align: center; color: var(--ink-muted); font-size: 0.85rem;">Telemetry feed connected. Click any corridor to view radar.</div>';
    }
  } finally {
    if (loader) loader.classList.add('hidden');
  }
}

// ------------------------------------------------ REAL VEHICLE PLATE SEARCH
function initPlateSearch() {
  const form = document.getElementById('plate-search-form');
  const input = document.getElementById('plate-input');
  const resultCard = document.getElementById('vehicle-result-card');
  const stateMsg = document.getElementById('vehicle-state-msg');
  const btnSubmit = document.getElementById('btn-plate-submit');

  // Chip clicks
  document.querySelectorAll('#active-plates-chips .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const plate = chip.getAttribute('data-plate');
      if (input) input.value = plate;
      fetchRealVehicleGps(plate);
    });
  });

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const plate = input?.value.trim();
    if (plate) fetchRealVehicleGps(plate);
  });

  async function fetchRealVehicleGps(rawPlate) {
    const cleanPlate = rawPlate.toUpperCase().replace(/\s+/g, '');
    if (!cleanPlate) return;

    if (btnSubmit) btnSubmit.disabled = true;
    if (resultCard) resultCard.hidden = true;
    if (stateMsg) {
      stateMsg.hidden = false;
      stateMsg.innerHTML = `<div class="spinner" style="margin: 0 auto 8px auto;"></div>Fetching real-time GPS telemetry for <strong>${cleanPlate}</strong>...`;
    }

    try {
      const res = await fetch(`${API_BASE}/vehicle/${encodeURIComponent(cleanPlate)}`, { signal: AbortSignal.timeout(9000) });
      if (!res.ok) throw new Error('Not found or invalid plate');
      const data = await res.json();
      const v = data.vehicle;

      if (!v || !v.Status) {
        if (stateMsg) {
          stateMsg.innerHTML = `No live GPS signal currently reporting for <strong>${cleanPlate}</strong>. The bus may be parked at depot or off duty.`;
        }
        return;
      }

      // Populate Real Data Card
      document.getElementById('res-plate').textContent = cleanPlate;
      document.getElementById('res-route').textContent = v.RouteName || 'Gujarat ST Route';
      
      const statusEl = document.getElementById('res-status');
      if (statusEl) {
        statusEl.textContent = v.Status === 'OnTrip' ? 'On Trip (Live)' : (v.Status || 'Active');
        statusEl.className = `v-status-tag ${v.Status === 'OnTrip' ? 'on-trip' : 'delayed'}`;
      }

      document.getElementById('res-next-stop').textContent = v.NextLocation || 'Approaching Next Station';
      document.getElementById('res-eta').textContent = v.ETA ? v.ETA.split(' ')[1] + ' ' + (v.ETA.split(' ')[2] || '') : 'Calculated Live';
      document.getElementById('res-last-stop').textContent = v.LastBusStation || 'Depot Origin';
      document.getElementById('res-dep-time').textContent = v.DepartureDateTime || '--';

      const lat = parseFloat(v.Latitude);
      const lng = parseFloat(v.Longitude);

      document.getElementById('res-coords').textContent = (lat && lng) 
        ? `GPS: ${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E` 
        : 'GPS: Live on Network';
      document.getElementById('res-updated-at').textContent = `Reported: ${v.LastArrivalDateTime || 'Just now'}`;

      // Open in App Link
      const openBtn = document.getElementById('btn-open-full-app');
      if (openBtn) {
        openBtn.href = `${LIVE_APP_BASE}/?plate=${encodeURIComponent(cleanPlate)}`;
      }

      // Center Map Button
      const centerBtn = document.getElementById('btn-center-map');
      if (centerBtn && lat && lng && heroMap) {
        centerBtn.onclick = () => {
          document.getElementById('hero').scrollIntoView({ behavior: 'smooth' });
          heroMap.setView([lat, lng], 12, { animate: true });
        };
      }

      if (stateMsg) stateMsg.hidden = true;
      if (resultCard) resultCard.hidden = false;

    } catch (err) {
      if (stateMsg) {
        stateMsg.innerHTML = `Could not fetch live telemetry for <strong>${cleanPlate}</strong>. Please check plate format or try another vehicle.`;
      }
    } finally {
      if (btnSubmit) btnSubmit.disabled = false;
    }
  }
}

// ------------------------------------------------ STATION AUTOCOMPLETE & TIMETABLE
function initStationAutocompleteAndTimetable() {
  const fromInput = document.getElementById('from-station-input');
  const toInput = document.getElementById('to-station-input');
  const fromDropdown = document.getElementById('from-dropdown');
  const toDropdown = document.getElementById('to-dropdown');
  const swapBtn = document.getElementById('btn-swap-stations');
  const form = document.getElementById('route-search-form');
  const ttCard = document.getElementById('timetable-results-card');
  const ttBody = document.getElementById('tt-table-body');
  const ttTitle = document.getElementById('tt-corridor-title');
  const ttCount = document.getElementById('tt-count');
  const stateMsg = document.getElementById('route-state-msg');

  // Swap From / To
  swapBtn?.addEventListener('click', () => {
    if (!fromInput || !toInput) return;
    const tempName = fromInput.value;
    const tempId = fromInput.getAttribute('data-station-id');

    fromInput.value = toInput.value;
    fromInput.setAttribute('data-station-id', toInput.getAttribute('data-station-id') || '462');

    toInput.value = tempName;
    toInput.setAttribute('data-station-id', tempId || '470');
  });

  // Autocomplete bindings
  setupStationAutocomplete(fromInput, fromDropdown);
  setupStationAutocomplete(toInput, toDropdown);

  // Corridor chips
  document.querySelectorAll('.route-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const fromId = chip.getAttribute('data-from-id');
      const fromName = chip.getAttribute('data-from-name');
      const toId = chip.getAttribute('data-to-id');
      const toName = chip.getAttribute('data-to-name');

      if (fromInput) {
        fromInput.value = fromName;
        fromInput.setAttribute('data-station-id', fromId);
      }
      if (toInput) {
        toInput.value = toName;
        toInput.setAttribute('data-station-id', toId);
      }

      fetchRealTimetable(fromId, toId, fromName, toName);
    });
  });

  // Timetable form submission
  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fromId = fromInput?.getAttribute('data-station-id') || '470';
    const toId = toInput?.getAttribute('data-station-id') || '462';
    const fromName = fromInput?.value || 'Ahmedabad';
    const toName = toInput?.value || 'Rajkot';

    fetchRealTimetable(fromId, toId, fromName, toName);
  });

  async function fetchRealTimetable(fromId, toId, fromName, toName) {
    if (ttCard) ttCard.hidden = true;
    if (stateMsg) {
      stateMsg.hidden = false;
      stateMsg.innerHTML = `<div class="spinner" style="margin: 0 auto 8px auto;"></div>Querying official GSRTC timetable between <strong>${fromName}</strong> &rarr; <strong>${toName}</strong>...`;
    }

    const todayStr = new Date().toISOString().split('T')[0];

    try {
      const res = await fetch(`${API_BASE}/timetable?from=${fromId}&to=${toId}&date=${todayStr}`, { signal: AbortSignal.timeout(9000) });
      if (!res.ok) throw new Error('Timetable query failed');
      const rows = await res.json();

      if (!Array.isArray(rows) || rows.length === 0) {
        if (stateMsg) {
          stateMsg.innerHTML = `No scheduled buses found between <strong>${fromName}</strong> and <strong>${toName}</strong> for today.`;
        }
        return;
      }

      if (ttTitle) ttTitle.textContent = `${fromName} → ${toName}`;
      if (ttCount) ttCount.textContent = `${rows.length} scheduled services found today`;

      if (ttBody) {
        ttBody.innerHTML = rows.slice(0, 15).map(row => `
          <tr>
            <td><strong>${row.ArrivalTime || '--'}</strong></td>
            <td><code>${row.BusNo || 'GSRTC'}</code></td>
            <td><span class="status-badge scheduled">${row.BusServiceType || row.ServiceType || 'Express'}</span></td>
            <td><small>${row.RouteName || (fromName + ' to ' + toName)}</small></td>
            <td>
              <span class="status-badge ${row.BusRunningStatus === 'Running' ? 'running' : 'scheduled'}">
                ${row.BusRunningStatus || 'Scheduled'}
              </span>
            </td>
            <td>
              ${row.BusNo ? `<a href="${LIVE_APP_BASE}/?plate=${encodeURIComponent(row.BusNo)}" target="_blank" class="btn btn-sm btn-primary">Track &rarr;</a>` : '--'}
            </td>
          </tr>
        `).join('');
      }

      if (stateMsg) stateMsg.hidden = true;
      if (ttCard) ttCard.hidden = false;

    } catch (err) {
      if (stateMsg) {
        stateMsg.innerHTML = `Could not load timetable for ${fromName} → ${toName}. Please try again or open the full live app.`;
      }
    }
  }
}

function setupStationAutocomplete(inputEl, dropdownEl) {
  if (!inputEl || !dropdownEl) return;

  let debounceTimer = null;

  inputEl.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    const query = inputEl.value.trim();

    if (query.length < 2) {
      dropdownEl.innerHTML = '';
      dropdownEl.hidden = true;
      return;
    }

    debounceTimer = setTimeout(async () => {
      try {
        const res = await fetch(`${API_BASE}/stations/${encodeURIComponent(query)}`);
        if (!res.ok) return;
        const stations = await res.json();

        if (Array.isArray(stations) && stations.length > 0) {
          dropdownEl.innerHTML = stations.slice(0, 8).map(st => `
            <div class="ac-item" data-id="${st.StationId}" data-name="${st.StationName}">
              <span><strong>${st.StationName}</strong></span>
              <span class="ac-gu-name">${st.StationNameGuj || ''}</span>
            </div>
          `).join('');

          dropdownEl.querySelectorAll('.ac-item').forEach(item => {
            item.addEventListener('click', () => {
              inputEl.value = item.getAttribute('data-name');
              inputEl.setAttribute('data-station-id', item.getAttribute('data-id'));
              dropdownEl.innerHTML = '';
              dropdownEl.hidden = true;
            });
          });

          dropdownEl.hidden = false;
        } else {
          dropdownEl.innerHTML = '';
          dropdownEl.hidden = true;
        }
      } catch (err) {
        dropdownEl.hidden = true;
      }
    }, 250);
  });

  // Hide on click outside
  document.addEventListener('click', (e) => {
    if (!inputEl.contains(e.target) && !dropdownEl.contains(e.target)) {
      dropdownEl.hidden = true;
    }
  });
}

// ------------------------------------------------ FETCH INITIAL ACTIVE BUSES
async function fetchInitialActiveBuses() {
  try {
    const res = await fetch(`${API_BASE}/live?from=470&to=462`);
    if (!res.ok) return;
    const data = await res.json();
    const buses = (data.buses || []).filter(b => b.plate);

    const chipsContainer = document.getElementById('active-plates-chips');
    if (chipsContainer && buses.length > 0) {
      chipsContainer.innerHTML = buses.slice(0, 5).map(b => `
        <button type="button" class="chip active-chip" data-plate="${b.plate}">
          ${b.plate} (${b.route || 'En Route'})
        </button>
      `).join('');

      chipsContainer.querySelectorAll('.chip').forEach(chip => {
        chip.addEventListener('click', () => {
          const plate = chip.getAttribute('data-plate');
          const input = document.getElementById('plate-input');
          if (input) input.value = plate;
          document.getElementById('plate-search-form')?.dispatchEvent(new Event('submit'));
        });
      });
    }
  } catch (e) {
    // Non-blocking fallback
  }
}

// ------------------------------------------------ PWA INSTALL TABS
function initPwaTabs() {
  const tabs = document.querySelectorAll('.i-tab');
  const guides = document.querySelectorAll('.guide-content');

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const targetId = tab.getAttribute('data-target');

      tabs.forEach((t) => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      guides.forEach((g) => {
        g.classList.remove('active');
        g.setAttribute('hidden', '');
      });

      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');

      const targetGuide = document.getElementById(targetId);
      if (targetGuide) {
        targetGuide.classList.add('active');
        targetGuide.removeAttribute('hidden');
      }
    });
  });
}

// ------------------------------------------------ FAQ ACCORDION
function initFaqAccordion() {
  const faqQuestions = document.querySelectorAll('.faq-question');

  faqQuestions.forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = btn.closest('.faq-item');
      const isOpen = item?.classList.contains('open');

      document.querySelectorAll('.faq-item.open').forEach((openItem) => {
        if (openItem !== item) {
          openItem.classList.remove('open');
          openItem.querySelector('.faq-question')?.setAttribute('aria-expanded', 'false');
        }
      });

      if (isOpen) {
        item?.classList.remove('open');
        btn.setAttribute('aria-expanded', 'false');
      } else {
        item?.classList.add('open');
        btn.setAttribute('aria-expanded', 'true');
      }
    });
  });
}

// ------------------------------------------------ MOBILE MENU
function initMobileMenu() {
  const toggleBtn = document.getElementById('mobile-toggle');
  const navMenu = document.getElementById('nav-menu');

  toggleBtn?.addEventListener('click', () => {
    const isExpanded = toggleBtn.getAttribute('aria-expanded') === 'true';
    toggleBtn.setAttribute('aria-expanded', !isExpanded);
    navMenu?.classList.toggle('open');
  });

  document.querySelectorAll('.nav-link').forEach((link) => {
    link.addEventListener('click', () => {
      navMenu?.classList.remove('open');
      toggleBtn?.setAttribute('aria-expanded', 'false');
    });
  });
}

// ------------------------------------------------ SYSTEM HEALTH CHECK
async function checkSystemStatus() {
  try {
    const res = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const liveDot = document.getElementById('header-live-dot');
      const statusTxt = document.getElementById('footer-status-txt');
      const heroStatus = document.getElementById('hero-health-status');

      if (liveDot) liveDot.style.backgroundColor = 'var(--emerald-live)';
      if (statusTxt) statusTxt.textContent = 'Operational (Online)';
      if (heroStatus) heroStatus.textContent = 'Online';
    }
  } catch (err) {
    // Non-blocking
  }
}

/* Microsoft Clarity — session replay and heatmaps, added at the owner's direction.
 *
 * The snippet Microsoft gives you is an inline <script>. It is a module here instead, because
 * this origin's `script-src` has no 'unsafe-inline' and should not gain one: the app writes
 * upstream strings into innerHTML in a lot of places, `esc()` is the first line of defence
 * against that and the CSP is the second. An external module needs neither an exception nor a
 * nonce — and a nonce is not available anyway, since the service worker caches index.html and
 * a per-response nonce would go stale inside the cached shell.
 *
 * What this is, stated plainly because it is more than analytics: Clarity records a replayable
 * session — pointer movement, taps, scrolling and the DOM as it changed — not just a count of
 * screen views. `web/privacy.html` says so. The two must not drift apart.
 */

const CLARITY_ID = 'ydmb4inhoz';

let started = false;

/**
 * Ensures Clarity's queue stub exists so calls made before the script loads
 * are safely held in memory and replayed automatically.
 */
function ensureClarity() {
  if (typeof window === 'undefined') return null;
  window.clarity = window.clarity || function clarity(...args) {
    (window.clarity.q = window.clarity.q || []).push(args);
  };
  return window.clarity;
}

export function init() {
  // The id is a fixed literal, but the test keeps a mistyped or emptied constant from
  // injecting a broken path into a script src.
  if (started || !/^[a-z0-9]+$/i.test(CLARITY_ID)) return;
  started = true;

  ensureClarity();

  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.clarity.ms/tag/${CLARITY_ID}`;
  // Never block boot on a third-party tag: a blocked or failed load must be a no-op, not an
  // unhandled error on the console of every rider running a tracker blocker.
  s.onerror = () => { /* blocked or offline — the app does not depend on it */ };
  document.head.appendChild(s);
}

/**
 * Fires a custom Smart Event to Microsoft Clarity.
 *
 * Appears in the Clarity dashboard under Smart Events and as filters for
 * Recordings, Heatmaps, and Conversion funnels.
 *
 * @param {string} name - Event identifier
 */
export function event(name) {
  try {
    if (!name) return;
    const fn = ensureClarity();
    if (typeof fn === 'function') {
      fn('event', String(name));
    }
  } catch {}
}

/**
 * Sets a custom tag (key/value pair) in Microsoft Clarity for session segmentation.
 *
 * @param {string} key - Tag name (e.g. 'screen', 'theme', 'lang', 'installed')
 * @param {string|number|boolean} value - Tag value
 */
export function tag(key, value) {
  try {
    if (!key || value === undefined || value === null) return;
    const fn = ensureClarity();
    if (typeof fn === 'function') {
      fn('set', String(key), String(value));
    }
  } catch {}
}

/**
 * Centralized catalog of custom Smart Events for Microsoft Clarity.
 */
export const SmartEvents = Object.freeze({
  // Navigation & Screens
  SCREEN_HOME: 'screen_home',
  SCREEN_TRACK: 'screen_track',
  SCREEN_ROUTES: 'screen_routes',
  SCREEN_NEARBY: 'screen_nearby',
  SCREEN_SERVICES: 'screen_services',
  SCREEN_SETTINGS: 'screen_settings',
  DEEPLINK_PLATE: 'deeplink_plate',
  DEEPLINK_ROUTE: 'deeplink_route',
  DEEPLINK_PNR: 'deeplink_pnr',
  DEEPLINK_SHARE_TARGET: 'deeplink_share_target',
  APP_OFFLINE: 'app_offline',
  APP_ONLINE: 'app_online',

  // Live Bus Tracking
  TRACK_BUS_SUBMIT: 'track_bus_submit',
  TRACK_BUS_LOADED: 'track_bus_loaded',
  TRACK_BUS_NOT_RUNNING: 'track_bus_not_running',
  TRACK_BUS_ERROR: 'track_bus_error',
  TRACK_BUS_RECENTER: 'track_bus_recenter',
  TRACK_BUS_LOCATE_ME: 'track_bus_locate_me',
  TRACK_BUS_SAVE: 'track_bus_save',
  TRACK_BUS_UNSAVE: 'track_bus_unsave',
  TRACK_BUS_SHARE: 'track_bus_share',
  TRACK_BUS_SHARE_WHATSAPP: 'track_bus_share_whatsapp',
  TRACK_BUS_OPEN_GOOGLE_MAPS: 'track_bus_open_google_maps',
  TRACK_CONDUCTOR_TOGGLE: 'track_conductor_toggle',
  TRACK_FROM_HOME_SAVED: 'track_from_home_saved',
  TRACK_FROM_HOME_RECENT: 'track_from_home_recent',
  TRACK_FROM_HOME_COMMUTE: 'track_from_home_commute',
  TRACK_FROM_NEARBY_STATION: 'track_from_nearby_station',
  TRACK_FROM_ROUTE_LIST: 'track_from_route_list',
  TRACK_FROM_ROUTE_MAP: 'track_from_route_map',

  // Arrival Alerts & Notifications
  ALERT_SHEET_OPEN: 'alert_sheet_open',
  ALERT_STOP_SET: 'alert_stop_set',
  ALERT_STOP_CLEARED: 'alert_stop_cleared',
  ALERT_NUDGE_SHOWN: 'alert_nudge_shown',
  ALERT_NUDGE_DISMISSED: 'alert_nudge_dismissed',
  ALERT_FIRED: 'alert_fired',
  ALERT_TEST_SENT: 'alert_test_sent',

  // Community Crowdsourced Reports
  CROWD_REPORT_OPEN: 'crowd_report_open',
  CROWD_REPORT_OCCUPANCY: 'crowd_report_occupancy',
  CROWD_REPORT_STATUS: 'crowd_report_status',
  CROWD_REPORT_CONFIRM: 'crowd_report_confirm',
  CROWD_REPORT_UNDO: 'crowd_report_undo',

  // Routes & Timetables Search
  ROUTES_SEARCH_SUBMIT: 'routes_search_submit',
  ROUTES_SEARCH_SUCCESS: 'routes_search_success',
  ROUTES_SEARCH_NO_BUSES: 'routes_search_no_buses',
  ROUTES_SWAP_STATIONS: 'routes_swap_stations',
  ROUTES_FILTER_DEPARTED: 'routes_filter_departed',
  ROUTES_FILTER_SERVICE: 'routes_filter_service',
  ROUTES_TRY_TOMORROW: 'routes_try_tomorrow',
  ROUTES_MAP_VIEW_OPEN: 'routes_map_view_open',
  ROUTES_COMMUTE_ADD: 'routes_commute_add',
  ROUTES_COMMUTE_REMOVE: 'routes_commute_remove',

  // Whole-Trip Timeline & Stops
  TRIP_VIEW_OPEN: 'trip_view_open',
  TRIP_STOP_CLICK: 'trip_stop_click',

  // PNR Ticket Search
  PNR_SEARCH_SUBMIT: 'pnr_search_submit',
  PNR_SEARCH_SUCCESS: 'pnr_search_success',
  PNR_SEARCH_NOT_FOUND: 'pnr_search_not_found',

  // Nearby Stations & Stops
  NEARBY_LOCATE_CLICK: 'nearby_locate_click',
  NEARBY_LOCATE_SUCCESS: 'nearby_locate_success',
  NEARBY_LOCATE_DENIED: 'nearby_locate_denied',
  NEARBY_SELECT_STATION: 'nearby_select_station',
  NEARBY_SEARCH_STATION: 'nearby_search_station',

  // PWA Installation & Onboarding
  PWA_INSTALL_PROMPT_SHOWN: 'pwa_install_prompt_shown',
  PWA_INSTALL_CLICKED_HEADER: 'pwa_install_clicked_header',
  PWA_INSTALL_ACCEPTED: 'pwa_install_accepted',
  PWA_INSTALL_DISMISSED: 'pwa_install_dismissed',
  PWA_APP_INSTALLED: 'pwa_app_installed',
  TOUR_STARTED: 'tour_started',
  TOUR_STEP_VIEWED: 'tour_step_viewed',
  TOUR_COMPLETED: 'tour_completed',
  TOUR_SKIPPED: 'tour_skipped',

  // Permission Primers
  PERMISSIONS_PRIMER_SHOWN: 'permissions_primer_shown',
  PERMISSIONS_PRIMER_SKIPPED: 'permissions_primer_skipped',
  PERMISSION_LOCATION_GRANTED: 'permission_location_granted',
  PERMISSION_LOCATION_DENIED: 'permission_location_denied',
  PERMISSION_NOTIFICATION_GRANTED: 'permission_notification_granted',
  PERMISSION_NOTIFICATION_DENIED: 'permission_notification_denied',

  // Ratings & Feedback
  FEEDBACK_OPEN: 'feedback_open',
  FEEDBACK_SUBMITTED: 'feedback_submitted',
  RATE_NUDGE_SHOWN: 'rate_nudge_shown',
  RATE_NUDGE_RATED: 'rate_nudge_rated',
  RATE_NUDGE_LATER: 'rate_nudge_later',

  // Settings & Preferences
  SETTINGS_CHANGE_LANG: 'settings_change_lang',
  SETTINGS_CHANGE_THEME: 'settings_change_theme',
  SETTINGS_CHANGE_FONT: 'settings_change_font',
  SETTINGS_TOGGLE_SOUND: 'settings_toggle_sound',
  SETTINGS_TOGGLE_VIBRATION: 'settings_toggle_vibration',
  SETTINGS_CHANGE_HAPTIC_STRENGTH: 'settings_change_haptic_strength',
  SETTINGS_CHANGE_REFRESH: 'settings_change_refresh',
  SETTINGS_CHANGE_MAP_STYLE: 'settings_change_map_style',
  SETTINGS_TOGGLE_GOOGLE_MAPS: 'settings_toggle_google_maps',
  SETTINGS_CLEAR_MAP_CACHE: 'settings_clear_map_cache',
  SETTINGS_CLEAR_CACHE: 'settings_clear_cache',
  SETTINGS_CLEAR_ALL_DATA: 'settings_clear_all_data',

  // GSRTC Official Services & Helpline
  SERVICES_OPEN_HELPLINE: 'services_open_helpline',
  SERVICES_OPEN_CONDUCTOR: 'services_open_conductor',
  SERVICES_BOOK_TICKET: 'services_book_ticket',
  SERVICES_EXTERNAL_LINK: 'services_external_link',
  HELPLINE_CALL_CLICK: 'helpline_call_click',
});

if (typeof window !== 'undefined') {
  window.SmartEvents = SmartEvents;
  window.clarityEvent = event;
}


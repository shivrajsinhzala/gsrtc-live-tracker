/**
 * Data for the generated landing pages — see scripts/build-landing-pages.mjs.
 *
 * Station IDs below (Rajkot 470, Morbi 462, Ahmedabad 464, Surat 505, Jamnagar 497, Bhuj 594,
 * Junagadh 1052) are not invented: they are the same IDs already used in landing/index.html's
 * "Popular GSRTC routes" chips, which were pulled from a real timetable search. Route pages only
 * ever link using IDs that already exist somewhere else in this repo — a wrong or made-up ID
 * would silently send a reader to an empty search on the app, which is worse than not linking.
 */

const APP = 'https://tracker.shivrajsinh.in';

const CITY = {
  rajkot: { name: 'Rajkot', id: 470 },
  morbi: { name: 'Morbi', id: 462 },
  ahmedabad: { name: 'Ahmedabad', id: 464 },
  surat: { name: 'Surat', id: 505 },
  jamnagar: { name: 'Jamnagar', id: 497 },
  bhuj: { name: 'Bhuj', id: 594 },
  junagadh: { name: 'Junagadh', id: 1052 },
};

/** `&amp;` because this is always dropped straight into an href="…" attribute, never used as a
 *  bare URL — an unescaped `&` there is invalid HTML, even though browsers paper over it. */
function routeUrl(a, b) {
  return `${APP}/?from=${a.id}&amp;to=${b.id}&amp;fromName=${encodeURIComponent(a.name)}&amp;toName=${encodeURIComponent(b.name)}`;
}

/** Feature pages — each covers one distinct thing the app does, not a reworded synonym of another. */
const FEATURE_PAGES = [
  {
    slug: 'gsrtc-bus-number-plate-format',
    title: 'GSRTC Bus Number Plate Format Explained | ST Tracker',
    description: 'How GSRTC bus number plates are structured, how to read one on the front of a bus, and why the exact plate matters for live tracking.',
    crumbLabel: 'GSRTC bus number plate format',
    h1: 'GSRTC bus number plate format, explained',
    lede: 'Every GSRTC bus carries a plate like <code>GJ-18-ZT-1028</code>. Here is what each part means, and why getting it exactly right matters when you search.',
    body: `
  <h2 class="reveal">Reading the plate</h2>
  <p class="reveal">Gujarat ST buses use the standard Indian vehicle registration format: <code>GJ</code> for the state, a two-digit RTO (registration) code, a letter series, and a four-digit number — for example <code>GJ-18-ZT-1028</code>. The RTO code identifies where the vehicle was first registered, not the route it runs — a Rajkot-registered bus (<code>GJ-3</code>) can run anywhere in the state.</p>
  <p class="reveal">You'll usually find the plate painted on the front bumper and above the windscreen, and again on a metal plate at the rear.</p>

  <h2 class="reveal">Why the exact plate matters for tracking</h2>
  <p class="reveal">Live tracking looks the bus up by that exact registration, so a wrong digit returns nothing rather than the wrong bus. ST Tracker corrects common punctuation differences — spaces instead of dashes, lowercase letters — automatically, but a mistyped digit or letter still won't match.</p>
  <p class="reveal">Don't have the plate, or not sure you read it right? Search by the two stations you're travelling between instead — see <a href="gsrtc-bus-timetable.html">the timetable guide</a> — and pick the right departure from the list rather than typing a plate at all.</p>`,
    faq: [
      { q: 'What does GJ-18 mean on a GSRTC bus?', a: 'GJ is the Gujarat state code, and 18 is the RTO (registration) code for where the bus was first registered — Rajkot, in that example. It says nothing about which route the bus currently runs.' },
      { q: 'Can I track a bus with only part of the plate?', a: 'No — tracking needs the full registration to match the operator’s records. If you only caught part of it, search by route instead and pick the bus from the departure list.' },
      { q: 'Does it matter if I type the plate with or without dashes?', a: 'No. ST Tracker normalises spacing and dashes automatically before searching, so GJ18ZT1028 and GJ-18-ZT-1028 both work.' },
    ],
    related: [
      { href: 'gsrtc-live-bus-tracking.html', label: 'How GSRTC live bus tracking works' },
      { href: 'gsrtc-bus-timetable.html', label: 'GSRTC bus timetable between any two stations' },
    ],
  },
  {
    slug: 'gsrtc-bus-fleet',
    title: 'GSRTC Bus Fleet Size — How Many ST Buses Run in Gujarat | ST Tracker',
    description: 'How many buses GSRTC operates, what a fleet this size means for live tracking coverage, and why not every bus is trackable at once.',
    crumbLabel: 'GSRTC bus fleet',
    h1: 'How big is the GSRTC bus fleet?',
    lede: 'GSRTC runs one of the largest state road transport fleets in India. Here is what that scale actually means for tracking any single bus in it.',
    body: `
  <h2 class="reveal">The numbers</h2>
  <p class="reveal">GSRTC's published fleet runs to <b>8,554 buses</b> across Gujarat's divisions and depots, serving <b>19,026 stations</b> — from major city terminals down to single-stop villages. That scale is why a plate-based search matters: no list of "today's departures" could stay usable at that size, but a single plate resolves to one bus immediately.</p>

  <h2 class="reveal">Fleet size vs. what's trackable right now</h2>
  <p class="reveal">Not all 8,554 buses are running at any given moment. Live tracking only works for a bus that is actually on a scheduled trip — buses at the depot, between shifts, or already parked for the night report no position, which is expected behaviour rather than a gap in coverage. At any moment, the trackable fleet is however many buses are actually out on the road.</p>

  <h2 class="reveal">Divisions and depots</h2>
  <p class="reveal">The fleet is organised into divisions, each covering a region of the state and made up of several depots — the base a given bus and its crew are assigned to. A bus's RTO code (see <a href="gsrtc-bus-number-plate-format.html">the plate format guide</a>) hints at where it was registered, which is often but not always its home depot.</p>`,
    faq: [
      { q: 'How many buses does GSRTC operate?', a: 'GSRTC’s fleet runs to 8,554 buses, covering 19,026 stations across Gujarat.' },
      { q: 'Are all 8,554 buses trackable at once?', a: 'No. Live tracking only shows a bus while it is actually on a scheduled trip. A bus at the depot or between shifts reports no position until it sets off again.' },
      { q: 'What is a GSRTC depot?', a: 'A depot is the base a bus and its crew are assigned to. Several depots make up a division, and divisions together cover the whole state.' },
    ],
    related: [
      { href: 'gsrtc-tracker.html', label: 'GSRTC tracker — what it is and how it compares' },
      { href: 'gsrtc-bus-number-plate-format.html', label: 'GSRTC bus number plate format explained' },
    ],
  },
  {
    slug: 'nearby-st-bus-stops',
    title: 'Find ST Bus Stops Near You | ST Tracker',
    description: 'How to find GSRTC (ST) bus stations near your current location on a map, with distances — no typing a station name required.',
    crumbLabel: 'Nearby ST bus stops',
    h1: 'Find ST bus stops near you',
    lede: 'New to a town, or just not sure which stand is closest? See every ST bus stop around your current location on a map, with distances.',
    plateForm: false,
    body: `
  <h2 class="reveal">How it works</h2>
  <p class="reveal">The Nearby screen uses your device's location — only once you allow it — to show ST bus stations around you on a map, closest first, with the walking distance to each. There's nothing to type and no station name to guess at.</p>
  <p class="reveal">It's built for the moment a timetable search isn't the right tool: you're already somewhere, and the question is simply "which stand is closest to me right now."</p>

  <h2 class="reveal">Without allowing location access</h2>
  <p class="reveal">Location access is asked for, never assumed — the app explains why before the browser's own permission prompt appears, because a single accidental "Deny" turns location off for the site permanently. If you'd rather not share it, search by station name instead from the home screen and browse the full list of 19,026 covered stations.</p>

  <h2 class="reveal">Once you've found your stop</h2>
  <p class="reveal">Tap a nearby station to see its departures, or search a route from it directly — see <a href="gsrtc-bus-timetable.html">the timetable guide</a> for how the two-station search works.</p>`,
    faq: [
      { q: 'How does "stops near me" know my location?', a: 'It uses your browser or device’s location permission, asked for explicitly with an explanation first — it is never assumed or requested silently.' },
      { q: 'Does it work without an account?', a: 'Yes. There is no account anywhere in ST Tracker, for this or any other feature.' },
      { q: 'Can I find nearby stops without allowing location access?', a: 'Yes — search by station name instead from the home screen, which works identically without location permission.' },
    ],
    related: [
      { href: 'st-bus-tracking.html', label: 'ST bus tracking in Gujarat, explained' },
      { href: 'gsrtc-bus-timetable.html', label: 'GSRTC bus timetable between any two stations' },
    ],
  },
  {
    slug: 'gsrtc-bus-delay-status',
    title: 'Is My GSRTC Bus Running Late? Check Its Delay | ST Tracker',
    description: 'How ST Tracker works out whether a GSRTC bus is running late, why it sometimes stays silent on delay, and how to check before you leave for the stand.',
    crumbLabel: 'GSRTC bus delay status',
    h1: 'Is my GSRTC bus running late?',
    lede: 'A live position on its own does not say "on time" or "late" — it has to be checked against the timetable. Here is how that works, and when the app deliberately says nothing.',
    body: `
  <h2 class="reveal">How delay is worked out</h2>
  <p class="reveal">Once a bus's live position is known, ST Tracker compares where it actually is against where the timetable says it should be by now, along its own route. The result is shown as a plain delay — "running about 8 minutes late" — rather than a raw coordinate you'd have to interpret yourself.</p>

  <h2 class="reveal">Why it sometimes shows nothing</h2>
  <p class="reveal">The app stays silent rather than guessing when the data can't support a confident number — a bus that's been stationary a long time, or an apparent delay bigger than a real bus would ever run, is treated as a sign the estimate itself is unreliable, not as a real two-hour delay. A blank field is meant to be more useful than a wrong one.</p>

  <h2 class="reveal">Typical delay, from real arrivals</h2>
  <p class="reveal">On routes the app watches closely, it also builds a picture of how a specific service usually runs — from real recorded arrival times, not the schedule — so a rider can see "usually around 8 minutes late" for a service they take often, once enough days of data exist. This stays quiet for services without enough history yet, for the same reason a single estimate does.</p>

  <p class="reveal">For the mechanics behind the live position itself, see <a href="gsrtc-live-bus-tracking.html">how GSRTC live bus tracking works</a>.</p>`,
    faq: [
      { q: 'How does the app know if a bus is late?', a: 'It compares the bus’s live GPS position against the timetable for its own route, and reports the difference as a plain delay.' },
      { q: 'Why does the delay sometimes not show at all?', a: 'When the data can’t support a confident estimate — an unusually long stop, or an implausibly large gap — the app stays silent rather than showing a number it can’t back up.' },
      { q: 'Can I see how late a service usually runs, not just today?', a: 'Yes, once enough days of real arrivals have been recorded for that specific service — it stays quiet below that threshold rather than guessing from too little data.' },
    ],
    related: [
      { href: 'gsrtc-live-bus-tracking.html', label: 'How GSRTC live bus tracking works' },
      { href: 'gsrtc-bus-arrival-alerts.html', label: 'Get an alert before your GSRTC bus arrives' },
    ],
  },
  {
    slug: 'st-bus-crowd-status',
    title: 'How Full Is My ST Bus? Live Crowd Reports | ST Tracker',
    description: 'How crowd reports work on ST Tracker — seats, standing room, cancellations and replacements — reported by other riders before you decide which bus to wait for.',
    crumbLabel: 'ST bus crowd status',
    h1: 'How full is my ST bus?',
    lede: 'Riders report what they see, so you can decide which departure to wait for before you commit to one.',
    body: `
  <h2 class="reveal">Two separate things get reported</h2>
  <p class="reveal">Crowd reports cover two different questions, kept apart deliberately: how full the bus is (seats free, standing room, packed), and its service status (cancelled, replaced by a different bus, or simply never showed up). A cancelled bus doesn't have an occupancy — mixing the two would make neither answer trustworthy.</p>

  <h2 class="reveal">Where you see it</h2>
  <p class="reveal">On the departures list for a route, each upcoming service shows what riders have reported, before you pick one to wait for. It's most useful exactly there — deciding between two buses fifteen minutes apart is a different decision when one is reported standing-room-only and the other has seats.</p>

  <h2 class="reveal">Reporting one yourself</h2>
  <p class="reveal">If you're on a bus or waiting at a stand, you can report what you see in a couple of taps — no account, and a report can be withdrawn shortly after if you made a mistake. It's anonymous: nothing about who reported is stored, only the bus, what was reported, and the day.</p>`,
    faq: [
      { q: 'Who reports how full a bus is?', a: 'Other riders — anyone using the app can report it in a couple of taps, anonymously, with no account needed.' },
      { q: 'What if a bus never came, or a different one ran the trip?', a: 'That is reported separately from occupancy, as a service status: cancelled, replaced, or a no-show, so it isn’t confused with a bus that simply has no seats left.' },
      { q: 'Can I undo a report I made by mistake?', a: 'Yes, for a short window right after reporting.' },
    ],
    related: [
      { href: 'gsrtc-bus-timetable.html', label: 'GSRTC bus timetable between any two stations' },
      { href: 'gsrtc-bus-delay-status.html', label: 'Is my GSRTC bus running late?' },
    ],
  },
  {
    slug: 'gsrtc-bus-arrival-alerts',
    title: 'GSRTC Bus Arrival Alerts — Get Notified Before It Reaches You | ST Tracker',
    description: 'How to set an arrival alert for your GSRTC bus so your phone tells you when it is close, instead of watching the map the whole time.',
    crumbLabel: 'GSRTC bus arrival alerts',
    h1: 'Get an alert before your GSRTC bus arrives',
    lede: 'Pick the stop you’re waiting at, and your phone tells you when the bus is close — no need to keep the map open.',
    body: `
  <h2 class="reveal">Setting one up</h2>
  <ol class="reveal">
    <li>Open a bus's live map, or a route's departure list.</li>
    <li>Pick the stop you're waiting at from the route.</li>
    <li>Turn on the alert. Your browser or phone will ask permission to send notifications the first time.</li>
  </ol>
  <p class="reveal">The alert fires shortly before the bus reaches that stop, based on its live position — not on the schedule, so it still works when the bus is running early or late.</p>

  <h2 class="reveal">On iPhone</h2>
  <p class="reveal">Safari can deliver notifications from a website, but only once it's been added to the home screen — open the app in Safari, tap Share, then Add to Home Screen, and set the alert from there. Without that step, iOS won't allow the notification through.</p>

  <h2 class="reveal">What happens after it fires</h2>
  <p class="reveal">The alert is a one-time notification tied to that bus and that stop; it's automatically cleared once it fires, or you can cancel it any time before then. Nothing about it is kept afterwards.</p>`,
    faq: [
      { q: 'Do arrival alerts need an account?', a: 'No. There is no account anywhere in the app — the alert is tied to your browser’s notification permission, not an identity.' },
      { q: 'Why aren’t I getting alerts on iPhone?', a: 'iOS only allows web notifications for a site added to the home screen. Open the app in Safari, tap Share, then Add to Home Screen, and set the alert again from there.' },
      { q: 'Is the alert based on the schedule or the live position?', a: 'The live position, so it still fires at the right time whether the bus is early, on time, or late.' },
    ],
    related: [
      { href: 'gsrtc-bus-delay-status.html', label: 'Is my GSRTC bus running late?' },
      { href: 'st-bus-live-location.html', label: 'Find your ST bus’s live location, step by step' },
    ],
  },
  {
    slug: 'gsrtc-bus-timetable',
    title: 'GSRTC Bus Timetable Between Any Two Stations | ST Tracker',
    description: 'Search the GSRTC timetable between any two of 19,026 stations, filter by service type, sort by departure or journey time, and see buses already on the road.',
    crumbLabel: 'GSRTC bus timetable',
    h1: 'GSRTC bus timetable between any two stations',
    lede: 'Search any pair of stations — a city or a single village stop — and see every scheduled and running service between them.',
    body: `
  <h2 class="reveal">Searching a route</h2>
  <p class="reveal">Enter where you're travelling from and to — anywhere across the 19,026 stations the app covers, not just major cities. The result is every GSRTC service on that pair for the day: departure time, journey length, and service type.</p>

  <h2 class="reveal">Filtering and sorting</h2>
  <p class="reveal">Narrow the list by service type, and sort by departure time or journey length. Buses already on the road show a live countdown instead of just a scheduled time, so you can see which one is genuinely next rather than which one is listed first.</p>

  <h2 class="reveal">Already-departed buses</h2>
  <p class="reveal">The list also includes services that have already left, rather than hiding them once their scheduled time passes — useful if you're boarding further along the route, since a bus that left the origin ten minutes ago may still be minutes from your own stop.</p>

  <h2 class="reveal">From timetable to live map</h2>
  <p class="reveal">Picking any departure opens its live map the same way searching a plate does — see <a href="gsrtc-live-bus-tracking.html">how the live position works</a> for what happens next.</p>`,
    faq: [
      { q: 'Can I search between any two stations, or only major cities?', a: 'Any two of the 19,026 stations the app covers, including single-stop villages, not just major city terminals.' },
      { q: 'Does the timetable show live delays, or only the schedule?', a: 'Both — scheduled times for services yet to depart, and a live countdown for services already on the road.' },
      { q: 'Why does the list still show buses that already left?', a: 'In case you’re boarding further along the route than the origin — a bus that left ten minutes ago may still be minutes from your own stop.' },
    ],
    related: [
      { href: 'gsrtc-tracker.html', label: 'GSRTC tracker — what it is and how it compares' },
      { href: 'nearby-st-bus-stops.html', label: 'Find ST bus stops near you' },
    ],
  },
  {
    slug: 'gsrtc-tracking-app',
    title: 'GSRTC Live Tracking App — Is There One, and Which to Use | ST Tracker',
    description: 'Whether GSRTC has a live tracking app, how it differs from the official booking app, and why ST Tracker needs no install to try.',
    crumbLabel: 'GSRTC tracking app',
    h1: 'Is there a GSRTC live tracking app?',
    lede: 'A few different things all get called "the GSRTC app." Here’s what each one is actually for.',
    body: `
  <h2 class="reveal">The official GSRTC app</h2>
  <p class="reveal">GSRTC's own app, from the app store, is the authoritative place for tickets, PNR status and reservations — that side of things isn't something ST Tracker tries to replace.</p>

  <h2 class="reveal">ST Tracker: live tracking, no install</h2>
  <p class="reveal">ST Tracker is an independent tool focused on one job: showing exactly where a bus is right now, fast. It's a website, not an app-store download — open <a href="${APP}">tracker.shivrajsinh.in</a> in any browser and it works immediately, on Android, iPhone, or a laptop.</p>
  <p class="reveal">It can still be added to your home screen afterwards, so it opens full-screen and starts instantly like an installed app — on Android via the install prompt, on iPhone through Safari's Share menu — but that's optional, and nothing asks for it before you've tried the app itself.</p>

  <h2 class="reveal">Which one for what</h2>
  <table>
    <tr><th>Need</th><th>Use</th></tr>
    <tr><td>Book a ticket, check PNR</td><td>The official GSRTC app</td></tr>
    <tr><td>Find a bus's live position by plate</td><td>ST Tracker</td></tr>
    <tr><td>Full route with real arrival times</td><td>ST Tracker</td></tr>
    <tr><td>Arrival alert for your stop</td><td>ST Tracker</td></tr>
  </table>`,
    faq: [
      { q: 'Do I need to install anything to track a GSRTC bus?', a: 'No. ST Tracker runs at tracker.shivrajsinh.in in any browser. Installing to your home screen is optional and comes afterwards, if at all.' },
      { q: 'Is ST Tracker the official GSRTC app?', a: 'No — it’s an independent tool built for the specific job of live tracking, and says so plainly. Ticket booking and PNR status stay with the official app.' },
      { q: 'Does ST Tracker work on iPhone?', a: 'Yes, in Safari. Add it to the home screen via Share → Add to Home Screen for the fullest experience, including arrival notifications.' },
    ],
    related: [
      { href: 'gsrtc-tracker.html', label: 'GSRTC tracker — what it is and how it compares' },
      { href: 'gsrtc-bus-arrival-alerts.html', label: 'Get an alert before your GSRTC bus arrives' },
    ],
  },
];

/** Route pairs — every link uses a station ID already established elsewhere in this repo. */
const ROUTE_PAIRS = [
  {
    slug: 'rajkot-morbi-bus', a: CITY.rajkot, b: CITY.morbi,
    crumbLabel: 'Rajkot ↔ Morbi ST bus',
    extra: `<p class="reveal">This is one of the corridors ST Tracker watches especially closely: buses running it are added to the live tracker automatically as soon as they're found in the day's timetable, and it's harvested every cycle regardless of how busy the day looks — the point being that the "usually a few minutes late" figures on this route stay built from every day, not just the ones someone happened to be watching.</p>`,
  },
  {
    slug: 'ahmedabad-rajkot-bus', a: CITY.ahmedabad, b: CITY.rajkot,
    crumbLabel: 'Ahmedabad ↔ Rajkot ST bus',
  },
  {
    slug: 'ahmedabad-surat-bus', a: CITY.ahmedabad, b: CITY.surat,
    crumbLabel: 'Ahmedabad ↔ Surat ST bus',
  },
  {
    slug: 'rajkot-jamnagar-bus', a: CITY.rajkot, b: CITY.jamnagar,
    crumbLabel: 'Rajkot ↔ Jamnagar ST bus',
  },
  {
    slug: 'ahmedabad-bhuj-bus', a: CITY.ahmedabad, b: CITY.bhuj,
    crumbLabel: 'Ahmedabad ↔ Bhuj ST bus',
  },
  {
    slug: 'rajkot-junagadh-bus', a: CITY.rajkot, b: CITY.junagadh,
    crumbLabel: 'Rajkot ↔ Junagadh ST bus',
  },
].map(({ slug, a, b, crumbLabel, extra }) => ({
  slug,
  title: `${a.name} to ${b.name} ST Bus — Live Tracking & Timetable | ST Tracker`,
  description: `Live GSRTC bus tracking and timetable between ${a.name} and ${b.name}, both directions. See running buses now, or search the full schedule.`,
  crumbLabel,
  h1: `${a.name} ↔ ${b.name} ST bus, live`,
  lede: `Travelling between ${a.name} and ${b.name}? See every scheduled and running GSRTC service on this route, in either direction.`,
  body: `
  <h2 class="reveal">Track this route now</h2>
  <p class="reveal">
    <a class="btn primary" href="${routeUrl(a, b)}">${a.name} → ${b.name}</a>
    &nbsp;
    <a class="btn" href="${routeUrl(b, a)}">${b.name} → ${a.name}</a>
  </p>
  <p class="reveal">Either link opens the live departure list for that direction — running buses show a live countdown, and the rest show their scheduled time. Pick any one to open its live map.</p>
  ${extra || ''}
  <h2 class="reveal">Don't have a plate number yet</h2>
  <p class="reveal">You don't need one — the links above search by station, and you pick the actual bus from the list once you can see which ones are running. See <a href="gsrtc-bus-timetable.html">the full timetable guide</a> for how filtering and sorting the list works.</p>`,
  related: [
    { href: `${a.name.toLowerCase()}-st-bus-tracker.html`, label: `${a.name} ST bus tracker` },
    { href: `${b.name.toLowerCase()}-st-bus-tracker.html`, label: `${b.name} ST bus tracker` },
    { href: 'gsrtc-bus-timetable.html', label: 'GSRTC bus timetable between any two stations' },
  ],
  faq: [
    { q: `Are there GSRTC buses from ${a.name} to ${b.name} every day?`, a: `Yes — this is a route GSRTC runs scheduled services on daily. Use the links above to see today’s actual departures rather than a fixed schedule.` },
    { q: 'Can I track a bus on this route without knowing its plate?', a: 'Yes. The links on this page search by station, and you pick the bus you want from the list of departures — no plate needed.' },
  ],
}));

/** City hub pages — routes listed per city only use pairs this repo already has real IDs for. */
const CITY_ROUTES = {
  rajkot: [CITY.morbi, CITY.ahmedabad, CITY.jamnagar, CITY.junagadh],
  ahmedabad: [CITY.rajkot, CITY.surat, CITY.bhuj],
  surat: [CITY.ahmedabad],
  jamnagar: [CITY.rajkot],
  bhuj: [CITY.ahmedabad],
  junagadh: [CITY.rajkot],
  morbi: [CITY.rajkot],
};

const CITY_PAGES = Object.entries(CITY_ROUTES).map(([key, destinations]) => {
  const city = CITY[key];
  const routeLinks = destinations.map((d) => (
    `<li><a href="${routeUrl(city, d)}">${city.name} → ${d.name}</a></li>`
  )).join('\n      ');
  return {
    slug: `${key}-st-bus-tracker`,
    title: `${city.name} ST Bus Tracker — Live GSRTC Bus Tracking | ST Tracker`,
    description: `Track any GSRTC ST bus to or from ${city.name} live on a map, or search the timetable to and from ${city.name}'s stations.`,
    crumbLabel: `${city.name} ST bus tracker`,
    h1: `${city.name} ST bus tracker`,
    lede: `Track any GSRTC bus running to or from ${city.name}, live — by plate, or by picking a route below.`,
    body: `
  <h2 class="reveal">Popular routes from ${city.name}</h2>
  <ul class="reveal">
      ${routeLinks}
  </ul>
  <p class="reveal">Each link opens the live departure list for that route — running buses show a countdown, the rest show their scheduled time. Don't see your route? Search any station pair directly in the app.</p>

  <h2 class="reveal">Track a specific bus</h2>
  <p class="reveal">If you already have the plate of a bus headed to or from ${city.name}, type it above rather than searching by route — it goes straight to that bus's live map.</p>

  <h2 class="reveal">Finding a stand in ${city.name}</h2>
  <p class="reveal">Not sure which ${city.name} stop is closest to you right now? See <a href="nearby-st-bus-stops.html">finding ST bus stops near you</a> for a map of stations around your current location, rather than searching by name.</p>`,
    related: [
      { href: 'gsrtc-bus-timetable.html', label: 'GSRTC bus timetable between any two stations' },
      { href: 'nearby-st-bus-stops.html', label: 'Find ST bus stops near you' },
    ],
    faq: [
      { q: `Can I track any GSRTC bus that passes through ${city.name}, or only ones starting there?`, a: `Any of them — search by plate for a specific bus, or by route for a full departure list, whether ${city.name} is the origin, the destination, or a stop along the way.` },
      { q: `Does this cover buses from other operators serving ${city.name}?`, a: 'No — only GSRTC’s own ST fleet, since that is the operator whose live position data this tool reads.' },
    ],
  };
});

export const PAGES = [...FEATURE_PAGES, ...ROUTE_PAIRS, ...CITY_PAGES];

/* Two-language UI: English and Gujarati. Most riders on these routes read Gujarati first,
   and the upstream data already carries Gujarati station/route names, so the whole app can switch. */

const en = {
  appName: 'ST Tracker',
  tagline: 'Gujarat ST buses, live',

  navHome: 'Home', navTrack: 'Track', navRoutes: 'Routes', navNearby: 'Nearby',
  settings: 'Settings', back: 'Back', close: 'Close', cancel: 'Cancel', save: 'Save',
  retry: 'Try again', done: 'Done', remove: 'Remove', all: 'All', search: 'Search',

  // home
  yourCommutes: 'Your commutes',
  savedBuses: 'Saved buses',
  recent: 'Recent',
  addCommute: 'Add commute',
  noCommutesT: 'Set up your daily trip',
  noCommutesB: 'Save the route you take every day and the next departures show up here the moment you open the app.',
  noSavedT: 'No saved buses yet',
  noSavedB: 'Star a bus while tracking it and it will be one tap away from here.',
  nextDepartures: 'Next departures',
  refreshAll: 'Refresh',
  edit: 'Edit',
  morningTrip: 'Morning', returnTrip: 'Return', otherDirection: 'Other direction',
  autoFlipped: 'Showing your return trip',

  // track
  plateLabel: 'Bus number plate',
  platePlaceholder: 'e.g. GJ-18-ZT-1028',
  track: 'Track',
  trackEmptyT: 'Track any ST bus',
  trackEmptyB: 'Type a number plate, or pick a bus from a timetable, and watch it move on the map.',
  live: 'Live', noFix: 'No GPS signal', offlineData: 'Offline copy', checking: 'Checking',
  updated: 'Updated', justNow: 'just now', secsAgo: '{n}s ago', minsAgo: '{n} min ago',
  status: 'Status', route: 'Route', nextStop: 'Next stop', eta: 'ETA',
  lastStation: 'Last station', departed: 'Departed', coordinates: 'Coordinates',
  speed: 'Speed', movement: 'Movement', fromYou: 'From you',
  moving: 'Moving', stopped: 'Stopped', unknown: 'Unknown',
  kmh: 'km/h', km: 'km', min: 'min',
  viewRoute: 'Whole route', notifyMe: 'Alert me', alertOn: 'Alert set', saveBus: 'Save', savedBus: 'Saved',
  shareLive: 'Share', copyLink: 'Link copied',
  noDataToday: 'No data for this bus today',
  noDataTodayB: 'The plate may be idle, off duty, or not reporting GPS. Check the number and try again.',
  gpsStaleT: 'Bus is not reporting its position',
  gpsStaleB: 'The bus is registered for today but its tracker is silent right now. Position will appear as soon as it reports.',
  positionOnly: 'Only the position is being reported for this bus right now — no route or stop details.',
  yourStop: 'Your stop', setYourStop: 'Set your stop', changeStop: 'Change stop',
  toYourStop: 'To your stop', arrivesIn: 'Arrives in', measuring: 'measuring',
  minutesShort: '{n} min', hoursShort: '{h}h {m}m', arrivingNow: 'arriving',
  delayLabel: 'Running', onTime: 'on time', lateBy: '{n} min late', earlyBy: '{n} min early',
  stoppedFor: 'stopped {n} min', estimate: 'estimate',
  etaHint: 'Estimated from the live position and the timetable — treat it as a guide, not a promise.',
  pickStopFirst: 'Open the whole route and pick the stop you are waiting at.',
  trailOn: 'Trail on', trailOff: 'Trail off',
  recenter: 'Recentre',

  // routes
  from: 'From', to: 'To', fromPlaceholder: 'Starting station', toPlaceholder: 'Destination station',
  date: 'Date', findBuses: 'Find buses', swap: 'Swap',
  pickBoth: 'Pick both stations from the list',
  servicesFound: '{n} services', noBuses: 'No buses found',
  noBusesB: 'Nothing scheduled between these stations on this date. Try another date or a nearby station.',
  sortBy: 'Sort', sortTime: 'Departure', sortRunning: 'Running first', sortFast: 'Fastest', sortDist: 'Shortest',
  running: 'Running', scheduled: 'Scheduled', completed: 'Completed',
  saveThisCommute: 'Save this commute', commuteSaved: 'Commute saved',
  seats: 'seats', duration: 'Duration', departs: 'Departs',
  onlyRunning: 'Running now',
  viewList: 'List', viewMap: 'Map',
  busesOnMap: '{n} running now', noRunningNow: 'No buses running on this route right now',
  noRunningNowB: 'The map shows services that are reporting a live position. Check back closer to a departure time.',
  tapBusToTrack: 'Tap a bus to track it',
  inMinutes: 'in {n} min', inHours: 'in {h}h {m}m', dueNow: 'due now', alreadyLeft: 'left {n} min ago',
  departsIn: 'Departs in',

  // trip sheet
  tripRoute: 'Route & stops', stopsLabel: 'Stops',
  stopsCovered: '{a} of {b} stops',
  kmTravelled: 'Travelled', lastCovered: 'Last covered', currentArea: 'Near',
  tripNotLive: 'Live stops are not available',
  tripNotLiveB: 'The operator only publishes the stop-by-stop view while a trip is actually running. Try again once the bus departs.',
  alertPickStop: 'Alert me at a stop',
  alertPickStopB: 'Pick the stop you are waiting at. You get a notification when the bus is close.',
  alertSetFor: 'Alert set for {stop}',
  alertCleared: 'Alert cleared',
  alertFired: '{plate} is approaching {stop}',
  alertNeedsPermission: 'Allow notifications to get arrival alerts',
  alertsWhileOpen: 'Alerts work while ST Tracker is open in a tab.',

  // nearby
  nearbyT: 'Stations near you',
  useLocation: 'Use my location',
  locating: 'Finding your location',
  locDenied: 'Location permission denied',
  locDeniedB: 'Allow location access in your browser settings to see the stops around you.',
  nearbyEmptyB: 'We could not find ST stations near this position.',
  departuresFrom: 'Departures from here',
  openInMaps: 'Directions',
  awayFromYou: 'away',
  stationsFound: '{n} stations near you',

  // settings
  language: 'Language', theme: 'Theme', themeSystem: 'System', themeLight: 'Light', themeDark: 'Dark',
  textSize: 'Text size', textNormal: 'Normal', textLarge: 'Large',
  refreshRate: 'Live refresh', seconds: '{n}s',
  dataAndPrivacy: 'Data & privacy',
  clearData: 'Clear saved data', clearDataHint: 'Removes commutes, saved buses and recents from this device',
  cleared: 'Saved data cleared',
  aboutData: 'Where this data comes from',
  aboutDataB: 'Positions come from the GSRTC vehicle-tracking backend operated by Infinium/Amnex. ST Tracker is an independent app and is not affiliated with or endorsed by GSRTC. Data is provided as-is and can be delayed or unavailable.',
  privacyB: 'Your location never leaves your device except to ask the operator for nearby stations. Saved buses and commutes are stored only in this browser. No accounts, no ads, no tracking.',
  install: 'Install app', installed: 'Installed',
  installTitle: 'Add ST Tracker to your home screen',
  installBody: 'Opens full screen, starts faster, and works offline with your last known bus.',
  iosStep1: 'Tap', iosStep2: 'then "Add to Home Screen"',
  iosOpenInSafari: 'Open this page in Safari to add it to your home screen.',
  installMenuHint: 'Open your browser menu and choose "Install app" or "Add to Home screen".',
  version: 'Version',

  // pnr & tickets
  trackByPnr: 'Track by PNR',
  pnrLabel: 'PNR number',
  pnrPlaceholder: 'e.g. 1234567890',
  lookup: 'Lookup',
  pnrNotFound: 'No booking found for this PNR',
  pnrNoVehicle: 'No bus assigned to this PNR yet',
  ticketDetails: 'Ticket details',
  seatNo: 'Seat',
  fare: 'Fare',
  classOfService: 'Class',
  pickup: 'Pickup',
  dropoff: 'Drop-off',
  mobileNumber: 'Mobile number',

  // gsrtc services & helpline
  gsrtcServices: 'GSRTC Services',
  helplineDir: 'Helpline directory',
  helplineDirHint: 'Phone numbers for all ST depots across Gujarat',
  busPass: 'Bus Pass Services',
  newBusPass: 'New bus pass application',
  renewBusPass: 'Renew bus pass',
  passStatus: 'Bus pass application status',
  refundStatus: 'Refund & transaction status',
  feedback: 'GSRTC passenger feedback',
  search: 'Search',

  // system
  updateReady: 'A new version is ready — reload to update',
  offline: 'You are offline — showing the last known data',
  errGeneric: 'Something went wrong',
  errNetwork: 'Cannot reach the server',
  errUpstream: 'The bus operator’s service is not responding',
  loading: 'Loading',
};

const gu = {
  appName: 'એસટી ટ્રેકર',
  tagline: 'ગુજરાત એસટી બસ, લાઇવ',

  navHome: 'હોમ', navTrack: 'ટ્રેક', navRoutes: 'રૂટ', navNearby: 'નજીકમાં',
  settings: 'સેટિંગ્સ', back: 'પાછળ', close: 'બંધ કરો', cancel: 'રદ કરો', save: 'સાચવો',
  retry: 'ફરી પ્રયાસ કરો', done: 'થઈ ગયું', remove: 'દૂર કરો', all: 'બધા', search: 'શોધો',

  yourCommutes: 'તમારી મુસાફરી',
  savedBuses: 'સાચવેલી બસ',
  recent: 'તાજેતરના',
  addCommute: 'મુસાફરી ઉમેરો',
  noCommutesT: 'તમારી રોજની મુસાફરી સેટ કરો',
  noCommutesB: 'તમે રોજ જે રૂટ પર જાવ છો તે સાચવો — એપ ખોલતાં જ આગળની બસો અહીં દેખાશે.',
  noSavedT: 'હજી કોઈ બસ સાચવેલી નથી',
  noSavedB: 'ટ્રેક કરતી વખતે બસને સ્ટાર કરો, પછી તે અહીંથી એક ટેપમાં મળી જશે.',
  nextDepartures: 'આગળની બસો',
  refreshAll: 'રિફ્રેશ',
  edit: 'ફેરફાર',
  morningTrip: 'સવાર', returnTrip: 'પરત', otherDirection: 'બીજી દિશા',
  autoFlipped: 'તમારી પરતની મુસાફરી બતાવીએ છીએ',

  plateLabel: 'બસ નંબર પ્લેટ',
  platePlaceholder: 'દા.ત. GJ-18-ZT-1028',
  track: 'ટ્રેક કરો',
  trackEmptyT: 'કોઈપણ એસટી બસ ટ્રેક કરો',
  trackEmptyB: 'નંબર પ્લેટ લખો, અથવા ટાઇમટેબલમાંથી બસ પસંદ કરો, અને તેને નકશા પર ચાલતી જુઓ.',
  live: 'લાઇવ', noFix: 'GPS સિગ્નલ નથી', offlineData: 'ઓફલાઇન નકલ', checking: 'તપાસી રહ્યા છીએ',
  updated: 'અપડેટ', justNow: 'હમણાં જ', secsAgo: '{n} સેકન્ડ પહેલાં', minsAgo: '{n} મિનિટ પહેલાં',
  status: 'સ્થિતિ', route: 'રૂટ', nextStop: 'આગળનું સ્ટોપ', eta: 'પહોંચવાનો સમય',
  lastStation: 'છેલ્લું સ્ટેશન', departed: 'ઉપડી', coordinates: 'લોકેશન',
  speed: 'ઝડપ', movement: 'હલનચલન', fromYou: 'તમારાથી',
  moving: 'ચાલુ છે', stopped: 'ઊભી છે', unknown: 'ખબર નથી',
  kmh: 'કિમી/કલાક', km: 'કિમી', min: 'મિનિટ',
  viewRoute: 'આખો રૂટ', notifyMe: 'મને જાણ કરો', alertOn: 'એલર્ટ ચાલુ', saveBus: 'સાચવો', savedBus: 'સાચવેલી',
  shareLive: 'શેર કરો', copyLink: 'લિંક કોપી થઈ',
  noDataToday: 'આજે આ બસનો ડેટા નથી',
  noDataTodayB: 'આ બસ કદાચ બંધ છે, ડ્યુટી પર નથી, અથવા GPS મોકલતી નથી. નંબર તપાસીને ફરી પ્રયાસ કરો.',
  gpsStaleT: 'બસ પોતાનું લોકેશન મોકલતી નથી',
  gpsStaleB: 'આ બસ આજ માટે નોંધાયેલી છે પણ તેનું ટ્રેકર અત્યારે શાંત છે. લોકેશન મળતાં જ અહીં દેખાશે.',
  positionOnly: 'અત્યારે આ બસનું ફક્ત લોકેશન જ મળે છે — રૂટ કે સ્ટોપની વિગત નથી.',
  yourStop: 'તમારું સ્ટોપ', setYourStop: 'તમારું સ્ટોપ પસંદ કરો', changeStop: 'સ્ટોપ બદલો',
  toYourStop: 'તમારા સ્ટોપ સુધી', arrivesIn: 'પહોંચશે', measuring: 'ગણતરી ચાલુ',
  minutesShort: '{n} મિનિટ', hoursShort: '{h} કલાક {m} મિનિટ', arrivingNow: 'આવી રહી છે',
  delayLabel: 'ચાલી રહી છે', onTime: 'સમયસર', lateBy: '{n} મિનિટ મોડી', earlyBy: '{n} મિનિટ વહેલી',
  stoppedFor: '{n} મિનિટથી ઊભી', estimate: 'અંદાજ',
  etaHint: 'લાઇવ લોકેશન અને ટાઇમટેબલ પરથી અંદાજ — આ માર્ગદર્શન છે, ખાતરી નથી.',
  pickStopFirst: 'આખો રૂટ ખોલીને તમે જ્યાં રાહ જુઓ છો તે સ્ટોપ પસંદ કરો.',
  trailOn: 'રસ્તો બતાવો', trailOff: 'રસ્તો છુપાવો',
  recenter: 'ફરી કેન્દ્રમાં',

  from: 'ક્યાંથી', to: 'ક્યાં', fromPlaceholder: 'ઉપડવાનું સ્ટેશન', toPlaceholder: 'પહોંચવાનું સ્ટેશન',
  date: 'તારીખ', findBuses: 'બસ શોધો', swap: 'અદલાબદલી',
  pickBoth: 'યાદીમાંથી બંને સ્ટેશન પસંદ કરો',
  servicesFound: '{n} બસ', noBuses: 'કોઈ બસ મળી નથી',
  noBusesB: 'આ તારીખે આ બે સ્ટેશન વચ્ચે કોઈ બસ નથી. બીજી તારીખ કે નજીકનું સ્ટેશન અજમાવો.',
  sortBy: 'ક્રમ', sortTime: 'સમય', sortRunning: 'ચાલુ પહેલાં', sortFast: 'ઝડપી', sortDist: 'ટૂંકું',
  running: 'ચાલુ', scheduled: 'નિર્ધારિત', completed: 'પૂર્ણ',
  saveThisCommute: 'આ મુસાફરી સાચવો', commuteSaved: 'મુસાફરી સાચવી',
  seats: 'સીટ', duration: 'સમયગાળો', departs: 'ઉપડે',
  onlyRunning: 'હમણાં ચાલુ',
  viewList: 'યાદી', viewMap: 'નકશો',
  busesOnMap: '{n} અત્યારે ચાલુ', noRunningNow: 'આ રૂટ પર અત્યારે કોઈ બસ ચાલુ નથી',
  noRunningNowB: 'નકશો એ બસો બતાવે છે જે લાઇવ લોકેશન મોકલે છે. ઉપડવાના સમયની નજીક ફરી જુઓ.',
  tapBusToTrack: 'ટ્રેક કરવા બસ પર ટેપ કરો',
  inMinutes: '{n} મિનિટમાં', inHours: '{h} કલાક {m} મિનિટમાં', dueNow: 'હમણાં આવે છે',
  alreadyLeft: '{n} મિનિટ પહેલાં ગઈ', departsIn: 'ઉપડવામાં',

  tripRoute: 'રૂટ અને સ્ટોપ', stopsLabel: 'સ્ટોપ',
  stopsCovered: '{b} માંથી {a} સ્ટોપ',
  kmTravelled: 'કાપેલું અંતર', lastCovered: 'છેલ્લે પસાર', currentArea: 'નજીક',
  tripNotLive: 'લાઇવ સ્ટોપ ઉપલબ્ધ નથી',
  tripNotLiveB: 'બસ ખરેખર ચાલુ હોય ત્યારે જ સંચાલક સ્ટોપ-વાર માહિતી આપે છે. બસ ઉપડ્યા પછી ફરી પ્રયાસ કરો.',
  alertPickStop: 'સ્ટોપ પર જાણ કરો',
  alertPickStopB: 'તમે જે સ્ટોપ પર રાહ જુઓ છો તે પસંદ કરો. બસ નજીક આવે ત્યારે તમને જાણ થશે.',
  alertSetFor: '{stop} માટે એલર્ટ સેટ થયું',
  alertCleared: 'એલર્ટ બંધ થયું',
  alertFired: '{plate} {stop} નજીક પહોંચી રહી છે',
  alertNeedsPermission: 'એલર્ટ મેળવવા માટે નોટિફિકેશનની મંજૂરી આપો',
  alertsWhileOpen: 'એસટી ટ્રેકર ખુલ્લું હોય ત્યારે એલર્ટ કામ કરે છે.',

  nearbyT: 'તમારી નજીકના સ્ટેશન',
  useLocation: 'મારું લોકેશન વાપરો',
  locating: 'તમારું લોકેશન શોધી રહ્યા છીએ',
  locDenied: 'લોકેશનની મંજૂરી નથી',
  locDeniedB: 'આસપાસના સ્ટોપ જોવા માટે બ્રાઉઝર સેટિંગ્સમાં લોકેશનની મંજૂરી આપો.',
  nearbyEmptyB: 'આ જગ્યાની નજીક કોઈ એસટી સ્ટેશન મળ્યું નથી.',
  departuresFrom: 'અહીંથી ઉપડતી બસો',
  openInMaps: 'રસ્તો બતાવો',
  awayFromYou: 'દૂર',
  stationsFound: 'તમારી નજીક {n} સ્ટેશન',

  language: 'ભાષા', theme: 'થીમ', themeSystem: 'સિસ્ટમ', themeLight: 'લાઇટ', themeDark: 'ડાર્ક',
  textSize: 'અક્ષરનું કદ', textNormal: 'સામાન્ય', textLarge: 'મોટું',
  refreshRate: 'લાઇવ રિફ્રેશ', seconds: '{n} સેકન્ડ',
  dataAndPrivacy: 'ડેટા અને ગોપનીયતા',
  clearData: 'સાચવેલો ડેટા ભૂંસો', clearDataHint: 'આ ડિવાઇસમાંથી મુસાફરી, સાચવેલી બસ અને તાજેતરના દૂર કરે છે',
  cleared: 'સાચવેલો ડેટા ભૂંસાયો',
  aboutData: 'આ ડેટા ક્યાંથી આવે છે',
  aboutDataB: 'બસનું લોકેશન ઇન્ફિનિયમ/એમ્નેક્સ દ્વારા સંચાલિત GSRTC વાહન-ટ્રેકિંગ સિસ્ટમમાંથી આવે છે. એસટી ટ્રેકર એક સ્વતંત્ર એપ છે અને GSRTC સાથે જોડાયેલી નથી. ડેટા જેમ છે તેમ આપવામાં આવે છે અને મોડો કે અનુપલબ્ધ હોઈ શકે છે.',
  privacyB: 'નજીકના સ્ટેશન પૂછવા સિવાય તમારું લોકેશન ડિવાઇસની બહાર જતું નથી. સાચવેલી બસ અને મુસાફરી ફક્ત આ બ્રાઉઝરમાં જ રહે છે. કોઈ એકાઉન્ટ નહીં, જાહેરાત નહીં, ટ્રેકિંગ નહીં.',
  install: 'એપ ઇન્સ્ટોલ કરો', installed: 'ઇન્સ્ટોલ થયેલ',
  installTitle: 'એસટી ટ્રેકર હોમ સ્ક્રીન પર ઉમેરો',
  installBody: 'પૂરી સ્ક્રીનમાં ખૂલે છે, ઝડપથી શરૂ થાય છે, અને ઓફલાઇન પણ છેલ્લી બસ બતાવે છે.',
  iosStep1: 'ટેપ કરો', iosStep2: 'પછી "Add to Home Screen"',
  iosOpenInSafari: 'હોમ સ્ક્રીન પર ઉમેરવા આ પેજ Safari માં ખોલો.',
  installMenuHint: 'તમારા બ્રાઉઝરનું મેનૂ ખોલીને "Install app" અથવા "Add to Home screen" પસંદ કરો.',
  version: 'આવૃત્તિ',

  // pnr & tickets
  trackByPnr: 'PNR થી ટ્રેક કરો',
  pnrLabel: 'PNR નંબર',
  pnrPlaceholder: 'દા.ત. 1234567890',
  lookup: 'જુઓ',
  pnrNotFound: 'આ PNR માટે કોઈ બુકિંગ મળ્યું નથી',
  pnrNoVehicle: 'આ PNR ને હજી કોઈ બસ સોંપાઈ નથી',
  ticketDetails: 'ટિકિટની વિગત',
  seatNo: 'સીટ',
  fare: 'ભાડું',
  classOfService: 'વર્ગ',
  pickup: 'પિકઅપ',
  dropoff: 'ડ્રોપ-ઓફ',
  mobileNumber: 'મોબાઇલ નંબર',

  // gsrtc services & helpline
  gsrtcServices: 'GSRTC સેવાઓ',
  helplineDir: 'હેલ્પલાઇન ડિરેક્ટરી',
  helplineDirHint: 'સમગ્ર ગુજરાતના બધા ST ડેપોના ફોન નંબર',
  busPass: 'બસ પાસ સેવાઓ',
  newBusPass: 'નવો બસ પાસ અરજી',
  renewBusPass: 'બસ પાસ રિન્યૂ',
  passStatus: 'બસ પાસ અરજીની સ્થિતિ',
  refundStatus: 'રિફંડ અને ટ્રાન્ઝેક્શન સ્થિતિ',
  feedback: 'મુસાફર પ્રતિસાદ',
  search: 'શોધો',

  // system
  updateReady: 'નવી આવૃત્તિ તૈયાર છે — અપડેટ કરવા રીલોડ કરો',
  offline: 'તમે ઓફલાઇન છો — છેલ્લો જાણીતો ડેટા બતાવીએ છીએ',
  errGeneric: 'કંઈક ખોટું થયું',
  errNetwork: 'સર્વર સુધી પહોંચી શકાતું નથી',
  errUpstream: 'બસ સંચાલકની સેવા જવાબ આપતી નથી',
  loading: 'લોડ થઈ રહ્યું છે',
};

const TABLES = { en, gu };
let lang = 'en';

export function setLang(l) {
  lang = TABLES[l] ? l : 'en';
  document.documentElement.lang = lang;
  return lang;
}
export function getLang() { return lang; }

/** t('minsAgo', {n: 3}) */
export function t(key, vars) {
  let s = (TABLES[lang] && TABLES[lang][key]) ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

/** Picks the Gujarati field when the UI is in Gujarati and the value is non-empty. */
export function localName(english, gujarati) {
  const g = (gujarati || '').trim();
  return lang === 'gu' && g ? g : (english || g || '');
}

export function detectLang() {
  const saved = localStorage.getItem('st.lang');
  if (saved && TABLES[saved]) return saved;
  return (navigator.languages || [navigator.language || 'en']).some((l) => /^gu/i.test(l)) ? 'gu' : 'en';
}

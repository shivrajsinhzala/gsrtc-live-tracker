/* In-app Changelog: curated, rider-facing release notes.
   Internal architecture, admin views, and telemetry are deliberately omitted or framed as
   bug fixes and performance improvements. */

import { icon } from './icons.js';
import { t, getLang } from './i18n.js';
import { $, esc, openSheet } from './ui.js';

export const RELEASES = [
  {
    version: '3.2.47',
    date: { en: 'December 2026', gu: 'ડિસેમ્બર 2026' },
    badge: 'latest',
    items: [
      {
        en: 'Behind the scenes: search engines now get the correct web address for the app.',
        gu: 'આંતરિક સુધારો: સર્ચ એન્જિનને હવે એપનું સાચું વેબ સરનામું મળે છે.',
      },
    ],
  },
  {
    version: '3.2.46',
    date: { en: 'December 2026', gu: 'ડિસેમ્બર 2026' },
    items: [
      {
        en: 'Bug fix: anonymous usage statistics now record correctly, so we can see which screens riders use most and improve them.',
        gu: 'બગ સુધારો: અનામી વપરાશના આંકડા હવે બરાબર નોંધાય છે, જેથી કઈ સ્ક્રીન સૌથી વધુ વપરાય છે તે જોઈને સુધારી શકીએ.',
      },
    ],
  },
  {
    version: '3.2.45',
    date: { en: 'December 2026', gu: 'ડિસેમ્બર 2026' },
    items: [
      {
        en: 'Behind the scenes: ads now load only on the live app, never on test copies, so the app you use is the only one that counts.',
        gu: 'અંદરનો સુધારો: જાહેરાતો હવે ફક્ત લાઇવ એપ પર જ લોડ થાય છે, ટેસ્ટ કોપી પર નહીં.',
      },
    ],
  },
  {
    version: '3.2.44',
    date: { en: 'December 2026', gu: 'ડિસેમ્બર 2026' },
    items: [
      {
        en: 'Enhanced crew privacy: conductor phone numbers are no longer shown directly on bus screens and now require explicit verification before reveal.',
        gu: 'કંડક્ટર ગોપનીયતા સુધારી: બસ સ્ક્રીન પર ફોન નંબર સીધો દેખાતો બંધ કર્યો છે અને નંબર જોવા માટે ચકાસણી જરૂરી બનાવી છે.',
      },
    ],
  },
  {
    version: '3.2.43',
    date: { en: 'December 2026', gu: 'ડિસેમ્બર 2026' },
    items: [
      {
        en: 'Improved service status accuracy so unavailable live GPS lookups are clearly reflected while timetables and crew contacts keep working.',
        gu: 'સર્વિસ સ્ટેટસ વધુ સચોટ બનાવ્યું: લાઈવ GPS ઉપલબ્ધ ન હોય ત્યારે સમયપત્રક અને કંડક્ટર સંપર્ક સાથે સ્પષ્ટ માહિતી દેખાશે.',
      },
    ],
  },
  {
    version: '3.2.42',
    date: { en: 'December 2026', gu: 'ડિસેમ્બર 2026' },
    items: [
      {
        en: 'Eliminated periodic server database pauses by making background maintenance asynchronous and non-blocking.',
        gu: 'બેકગ્રાઉન્ડ ડેટાબેઝ જાળવણીને વધુ ઝડપી અને નોન-બ્લોકિંગ બનાવીને સમયાંતરે આવતો સર્વર વિલંબ દૂર કર્યો.',
      },
    ],
  },
  {
    version: '3.2.41',
    date: { en: 'December 2026', gu: 'ડિસેમ્બર 2026' },
    items: [
      {
        en: 'Added quick access to Gujarat bus guides and electricity bill calculator tools under Services.',
        gu: 'સેવાઓ ટેબમાં ગુજરાત બસ માર્ગદર્શિકા અને વીજળી બિલ કેલ્ક્યુલેટર સાધનોની ઝડપી લિંક ઉમેરી.',
      },
      {
        en: 'Smoother mobile layout transitions and improved timetable & route screen responsiveness.',
        gu: 'વધુ સ્મૂધ મોબાઇલ લેઆઉટ અને સમયપત્રક તેમજ રૂટ સ્ક્રીનની બહેતર ઝડપ.',
      },
    ],
  },
  {
    version: '3.2.40',
    date: { en: 'November 2026', gu: 'નવેમ્બર 2026' },
    items: [
      {
        en: 'Honest live tracking: eliminated inaccurate estimated GPS dots when satellite transponders are silent, clearly showing confirmed timetable route progress.',
        gu: 'સચોટ અને પ્રમાણિક ટ્રેકિંગ: સેટેલાઇટ જીપીએસ સિગ્નલ ન હોય ત્યારે અંદાજિત ખોટા લોકેશન ડોટ્સ દૂર કર્યા અને કન્ફર્મ થયેલ સમયપત્રક પ્રગતિ સ્પષ્ટ દર્શાવી.',
      },
      {
        en: 'Instant Conductor Contact: direct one-tap calling and copying for active bus crew phone numbers when GPS is offline.',
        gu: 'ત્વરિત કંડક્ટર સંપર્ક: જીપીએસ ઑફલાઇન હોય ત્યારે સક્રિય બસ ક્રૂ સાથે એક ટૅપથી સીધો કૉલ અને નંબર કૉપિ કરવાની સુવિધા.',
      },
    ],
  },
  {
    version: '3.2.39',
    date: { en: 'November 2026', gu: 'નવેમ્બર 2026' },
    items: [
      {
        en: 'Instant map tile loading with non-blocking streaming renders and high-performance multi-level tile caching.',
        gu: 'નોન-બ્લોકીંગ સ્ટ્રીમિંગ અને હાઇ-પર્ફોર્મન્સ મલ્ટી-લેવલ ટાઇલ કેશિંગ સાથે ત્વરિત નકશા ટાઇલ લોડિંગ.',
      },
      {
        en: 'Silky smooth map panning with scroll containment: dragging inside the map no longer pulls down or bounces the screen.',
        gu: 'સ્ક્રોલ નિયંત્રણ સાથે સ્મૂધ નકશા પેનિંગ: નકશામાં ખેંચવાથી હવે સ્ક્રીન નીચે ખેંચાતી કે કૂદતી નથી.',
      },
      {
        en: 'iOS viewport zoom and magnifying glass lockdown: prevented accidental page zooming and text loupe popups during drags.',
        gu: 'iOS વ્યુપોર્ટ ઝૂમ અને મેગ્નિફાઇંગ ગ્લાસ લોકડાઉન: સ્વાઇપ દરમિયાન આકસ્મિક પેજ ઝૂમિંગ અને ટેક્સ્ટ લૂપ પોપઅપ અટકાવ્યા.',
      },
    ],
  },
  {
    version: '3.2.36',
    date: { en: 'October 2026', gu: 'ઓક્ટોબર 2026' },
    items: [
      {
        en: 'Enhanced official live tracking bridge reliability with automatic Google Play Integrity session exchange and instant upstream routing.',
        gu: 'ઓટોમેટિક ગૂગલ પ્લે ઇન્ટેગ્રિટી સેશન એક્સચેન્જ અને ત્વરિત અપસ્ટ્રીમ રાઉટીંગ સાથે સત્તાવાર લાઈવ ટ્રેકિંગ બ્રિજની વિશ્વસનીયતામાં મોટો સુધારો.',
      },
      {
        en: 'Refined search input hints and improved layout spacing above the bottom navigation bar.',
        gu: 'શોધ ઇનપુટ સંકેતો સુધાર્યા અને નીચેના નેવિગેશન બાર ઉપર યોગ્ય જગ્યા ગોઠવી.',
      },
    ],
  },
  {
    version: '3.2.35',
    date: { en: 'October 2026', gu: 'ઓક્ટોબર 2026' },
    items: [
      {
        en: 'Live bus positions are now shared fairly: the buses you are actively watching are refreshed first, and idle buses no longer use up the limited number of live lookups available each minute.',
        gu: 'લાઇવ બસ સ્થિતિ હવે વધુ યોગ્ય રીતે વહેંચાય છે: તમે જે બસ જોઈ રહ્યા છો તે પહેલા અપડેટ થાય છે, અને ચાલુ ન હોય તેવી બસો દર મિનિટે મળતા મર્યાદિત લાઇવ લુકઅપ વાપરી જતી નથી.',
      },
      {
        en: 'The Nearby screen now answers quickly using the positions we already have, instead of waiting on dozens of lookups.',
        gu: 'નજીકની સ્ક્રીન હવે અમારી પાસે પહેલેથી રહેલી સ્થિતિનો ઉપયોગ કરીને ઝડપથી જવાબ આપે છે, ડઝનેક લુકઅપની રાહ જોવાને બદલે.',
      },
    ],
  },
  {
    version: '3.2.34',
    date: { en: 'October 2026', gu: 'ઓક્ટોબર 2026' },
    items: [
      {
        en: 'Fixed random freezes where every screen would hang for up to a minute: the app now stays responsive while it tidies old data in the background.',
        gu: 'રેન્ડમ ફ્રીઝ સુધાર્યા જેમાં દરેક સ્ક્રીન એક મિનિટ સુધી અટકી જતી: એપ હવે પાછળ જૂનો ડેટા સાફ કરતી વખતે પણ ઝડપી રહે છે.',
      },
    ],
  },
  {
    version: '3.2.33',
    date: { en: 'October 2026', gu: 'ઓક્ટોબર 2026' },
    items: [
      {
        en: 'Much faster bus lookups: a bus that is slow to answer no longer holds the screen for half a minute, and the best known position is shown while the fresh one loads.',
        gu: 'બસ શોધ ઘણી ઝડપી: જે બસ જવાબ આપવામાં ધીમી હોય તે હવે અડધી મિનિટ સ્ક્રીન રોકી રાખતી નથી, અને તાજી સ્થિતિ લોડ થાય ત્યાં સુધી જાણીતી શ્રેષ્ઠ સ્થિતિ બતાવાય છે.',
      },
      {
        en: 'The service status page now checks the route-and-stops service that the app actually uses, so it no longer shows a false red light.',
        gu: 'સર્વિસ સ્ટેટસ પેજ હવે એપ ખરેખર વાપરે છે તે રૂટ-અને-સ્ટોપ્સ સેવા તપાસે છે, તેથી ખોટી લાલ લાઇટ બતાવતું નથી.',
      },
    ],
  },
  {
    version: '3.2.32',
    date: { en: 'October 2026', gu: 'ઓક્ટોબર 2026' },
    items: [
      {
        en: 'Restored the full stop-by-stop route timeline, intermediate stops, and highway road geometry when tracking buses by plate number.',
        gu: 'પ્લેટ નંબર દ્વારા બસ ટ્રેક કરતી વખતે સંપૂર્ણ સ્ટોપ-બાય-સ્ટોપ રૂટ સમયરેખા, મધ્યવર્તી સ્ટોપ્સ અને હાઇવે રોડ ભૂમિતિ પુનઃસ્થાપિત કરી.',
      },
    ],
  },
  {
    version: '3.2.31',
    date: { en: 'October 2026', gu: 'ઓક્ટોબર 2026' },
    items: [
      {
        en: 'Fixed a case where a bus tracked only by dispatch (no GPS yet) could still be labelled "Live" instead of showing its real, older position.',
        gu: 'ફક્ત ડિસ્પેચ દ્વારા ટ્રેક થતી બસ (હજુ GPS નથી) ને પણ "લાઇવ" તરીકે બતાવાતી ભૂલ સુધારી; હવે તેની ખરેખરી, જૂની સ્થિતિ બતાવાય છે.',
      },
    ],
  },
  {
    version: '3.2.30',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Honest live status: when the operator cannot give a fresh GPS position, the app now says "No GPS signal" with how old the last position is, instead of showing "Live".',
        gu: 'સાચી લાઇવ સ્થિતિ: જ્યારે ઓપરેટર તરફથી તાજું GPS સ્થાન ન મળે, ત્યારે એપ "લાઇવ" બતાવવાને બદલે છેલ્લું સ્થાન કેટલું જૂનું છે તે સાથે "GPS સિગ્નલ નથી" બતાવે છે.',
      },
      {
        en: 'The service status page no longer reports live bus positions as working while the operator is down.',
        gu: 'ઓપરેટર બંધ હોય ત્યારે સર્વિસ સ્ટેટસ પેજ હવે લાઇવ બસ પોઝિશન ચાલુ હોવાનું બતાવતું નથી.',
      },
    ],
  },
  {
    version: '3.2.29',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Searching for Vadodara now finds the right bus station, and older saved or shared Vadodara routes work again.',
        gu: 'વડોદરા શોધતાં હવે સાચું બસ સ્ટેશન મળે છે, અને જૂના સાચવેલા કે શેર કરેલા વડોદરા રૂટ ફરી કામ કરે છે.',
      },
      {
        en: 'Station boxes now keep the station you picked when you tap back into them.',
        gu: 'સ્ટેશન બોક્સમાં ફરી ટેપ કરવા પર તમે પસંદ કરેલું સ્ટેશન હવે જળવાઈ રહે છે.',
      },
      {
        en: 'Steadier live tracking during operator outages, and bus arrival history no longer counts the same stop twice.',
        gu: 'ઓપરેટરની ખામી દરમિયાન લાઇવ ટ્રેકિંગ વધુ સ્થિર રહે છે, અને બસ આગમન ઇતિહાસમાં એક જ સ્ટોપ બે વાર ગણાતો નથી.',
      },
      {
        en: 'Privacy: the mobile number used to view a ticket is no longer stored.',
        gu: 'ગોપનીયતા: ટિકિટ જોવા માટે વપરાયેલ મોબાઇલ નંબર હવે સંગ્રહિત કરવામાં આવતો નથી.',
      },
    ],
  },
  {
    version: '3.2.28',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Accurate service health detection: instant recovery recognition so that services returning to green are immediately reflected as operational, eliminating delayed degraded warnings.',
        gu: 'સચોટ સેવા સ્થિતિ: API ફરી શરૂ થતાં જ તરત જ ગ્રીન સ્થિતિ દેખાય છે અને બિનજરૂરી ધીમી સેવાઓની ચેતવણી દૂર કરવામાં આવી છે.',
      },
      {
        en: 'Monetization & ad placement: integrated optimized high-RPM AdSense units.',
        gu: 'મોનેટાઇઝેશન અને જાહેરાતો: સુધારેલ હાઇ-આરપીએમ એડસેન્સ યુનિટ્સ ઉમેરવામાં આવ્યા.',
      },
    ],
  },
  {
    version: '3.2.27',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Admin date window selector fix: responsive mobile bottom sheet with backdrop overlay, eliminating viewport overflow issues on phones and tablets.',
        gu: 'એડમિન ડેટ વિન્ડો સિલેક્ટર સુધારો: મોબાઈલ અને ટેબ્લેટ માટે રિસ્પોન્સિવ બોટમ શીટ અને બેકડ્રોપ ઓવરલે, જેથી સ્ક્રીન બહાર નીકળી જવાની સમસ્યા દૂર થઈ.',
      },
    ],
  },
  {
    version: '3.2.26',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Performance optimization: high-speed database indexing, optimized analytics and storage queries, and sub-second admin dashboard load times.',
        gu: 'પર્ફોર્મન્સ ઑપ્ટિમાઇઝેશન: હાઇ-સ્પીડ ડેટાબેઝ ઇન્ડેક્સિંગ, સુધારેલ એનાલિટિક્સ ક્વેરીઝ અને અત્યંત ઝડપી એડમિન ડેશબોર્ડ લોડિંગ.',
      },
    ],
  },
  {
    version: '3.2.25',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Persistent bus trip tracking & plate resolution: extended trip validity window, enhanced multi-depot candidate discovery, and idle status fallback for morning commuter shifts.',
        gu: 'સતત બસ ટ્રીપ ટ્રેકિંગ અને નંબર પ્લેટ શોધ: ટ્રીપ માન્યતા વિન્ડો લંબાવી, વિવિધ ડેપોમાંથી ઓન-ડિમાન્ડ શોધ અને સવારના મુસાફરો માટે સ્ટેટસ સુધારા.',
      },
    ],
  },
  {
    version: '3.2.24',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'UI/UX design system hardening: enhanced sunlight contrast, automatic dark mode map tiles, Gujarati typography spacing, streamlined active tracking header, and 44px accessible touch targets.',
        gu: 'યુઝર ઇન્ટરફેસ અને ડિઝાઇન સિસ્ટમ સુધારા: તડકામાં સ્પષ્ટ વંચાય તેવા કલર, ડાર્ક મોડમાં આપમેળે ડાર્ક નકશો, ગુજરાતી ફોન્ટ સ્પેસિંગ, સુધારેલ ટ્રેકિંગ હેડર અને સરળ ટચ બટનો.',
      },
    ],
  },
  {
    version: '3.2.23',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'System hardening & reliability: enabled 3-digit plate suffix searches, fixed 24-hour timetable departure schedules, improved arrival alert precision, hardened feedback attachments, and improved offline page access.',
        gu: 'સિસ્ટમ સુધારણા અને સ્થિરતા: ૩-અંકના બસ નંબરથી શોધ, ૨૪-કલાક સમયપત્રક ઉપડવાનો ચોક્કસ સમય, આગમન એલર્ટ ચોકસાઈ, પ્રતિસાદ સુરક્ષા અને ઑફલાઇન પેજ સહાય સુધારી.',
      },
    ],
  },
  {
    version: '3.2.22',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Bus number tracking & status accuracy: added 4-digit bus number suffix matching, on-demand depot route discovery, and real network latency reporting on system status.',
        gu: 'બસ નંબર ટ્રેકિંગ અને સ્ટેટસ સુધારા: ૪ અંકના બસ નંબરથી સીધી શોધ, ડેપો આધારિત ઓન-ડિમાન્ડ શોધ અને સચોટ લાઈવ નેટવર્ક સ્પીડ રિપોર્ટિંગ.',
      },
    ],
  },
  {
    version: '3.2.21',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Desktop layout & ad viewability improvements: fixed banner spacing on desktop viewports and optimized below-the-fold ad loading.',
        gu: 'ડેસ્કટોપ લેઆઉટ અને જાહેરાત સુધારા: ડેસ્કટોપ સ્ક્રીન પર બેનર વચ્ચે યોગ્ય સ્પેસિંગ આપ્યું અને નીચેની જાહેરાતોનું લોડિંગ સુધાર્યું.',
      },
    ],
  },
  {
    version: '3.2.20',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Instant vehicle tracking lookups: added dedicated active plate index and optimized route map loading speed.',
        gu: 'ઝડપી બસ ટ્રેકિંગ: નવી સ્પીડ ઇન્ડેક્સિંગ સિસ્ટમ સાથે લાઈવ બસ શોધ અને રૂટ મેપ વધુ ઝડપી બનાવ્યા.',
      },
    ],
  },
  {
    version: '3.2.19',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Live vehicle tracking restored: adapted live GPS positioning to route-and-stops trip tracking after operator edge updates.',
        gu: 'લાઈવ બસ ટ્રેકિંગ પુનઃસ્થાપિત: ઓપરેટરના અપડેટ પછી રૂટ અને સ્ટોપ આધારિત લાઈવ જીપીએસ ટ્રેકિંગ અપગ્રેડ કર્યું.',
      },
    ],
  },
  {
    version: '3.2.18',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Ad resilience & resource stability: eliminated premature ad timeouts and aggressive DOM removal loops, resolving ad disappearing and resource warnings.',
        gu: 'જાહેરાત સ્થિરતા અપગ્રેડ: અસમય બંધ થતી જાહેરાતો અને DOM લોડિંગ સમસ્યાઓ દૂર કરી વધુ સ્થિર અનુભવ આપ્યો.',
      },
    ],
  },
  {
    version: '3.2.17',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Optimized ad layout & Auto Ads compliance: replaced intrusive top ad placements with a clean, compact horizontal banner, preserving search viewability.',
        gu: 'સુધારેલ જાહેરાત લેઆઉટ: મોટી ચોરસ જાહેરાતની જગ્યાએ કોમ્પેક્ટ આડી જાહેરાત ઉમેરી, જેથી સર્ચ સ્ક્રીન સ્પષ્ટ રહે.',
      },
    ],
  },
  {
    version: '3.2.16',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Operations Console V2: complete overhaul of admin dashboard with collapsible workspaces, quick command palette, incident strips, and structured service diagnostics.',
        gu: 'ઓપરેશન્સ કન્સોલ V2: એડમિન ડેશબોર્ડનું સંપૂર્ણ અપગ્રેડ, કમાન્ડ પેલેટ, ઇન્સિડન્ટ સ્ટ્રીપ અને અપસ્ટ્રીમ સેવા ડાયગ્નોસ્ટિક્સ.',
      },
    ],
  },
  {
    version: '3.2.15',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Intelligent PNR number recognition: entering long numeric booking codes automatically formats with the official "G" prefix across all search and tracking fields.',
        gu: 'સ્માર્ટ PNR નંબર ઓળખ: સર્ચ અને ટ્રેકિંગમાં લાંબા બુકિંગ નંબર દાખલ કરવા પર આપમેળે માન્ય "G" ઉપસર્ગ ઉમેરાઈ જાય છે.',
      },
    ],
  },
  {
    version: '3.2.14',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Admin metrics accuracy & data quality audit: aligned IST timezone ranges, bounded active session metrics, and segregated client API health from upstream operator logs.',
        gu: 'ડેટા ગુણવત્તા અને ચોકસાઈ સુધારાઓ: IST સમયગાળો ગોઠવ્યો, સચોટ સત્ર સમયગાળો, અને ક્લાયન્ટ API સ્કોરકાર્ડ અપસ્ટ્રીમ ભૂલોથી અલગ કરી વધુ સચોટ બનાવ્યા.',
      },
      {
        en: 'Enhanced arrival intelligence: multi-day empirical arrival window and consistency tracking for top commuter routes.',
        gu: 'આગમન ચોકસાઈ અપગ્રેડ: મુખ્ય રૂટો માટે મલ્ટિ-ડે હિસ્ટોરિકલ સમયપાલન અને વાસ્તવિક આગમન સમયગાળો દર્શાવ્યો.',
      },
    ],
  },
  {
    version: '3.2.13',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Historical commute data restoration: recovered and mapped 100% of saved commute corridors and starred buses.',
        gu: 'સાચવેલ મુસાફરી ડેટા પુનઃસ્થાપિત: સાચવેલા રૂટ અને સ્ટાર કરેલી બસોનો સંપૂર્ણ ડેટા મેપ કરી પુનઃ પ્રાપ્ત કર્યો.',
      },
      {
        en: 'Real-time saved items telemetry: live sync for starred buses and saved commute corridors directly in admin dashboard.',
        gu: 'રીઅલ-ટાઇમ સેવ કરેલી મુસાફરી અને બસ વિશ્લેષણ: એડમિન ડેશબોર્ડમાં લોકપ્રિય બસો અને મુસાફરી રૂટનું લાઈવ ટ્રેકિંગ.',
      },
    ],
  },
  {
    version: '3.2.12',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Dynamic animated search placeholder rotating between popular bus plates, travel routes, and PNR lookups.',
        gu: 'શોધ બારમાં લોકપ્રિય બસ નંબર, મુસાફરી રૂટ અને PNR ના વાસ્તવિક ઉદાહરણો દર્શાવતો એનિમેટેડ પ્લેસહોલ્ડર.',
      },
      {
        en: 'Enhanced admin telemetry with live conductor dispatches, station-resolved route demand, and OTP analytics.',
        gu: 'કંડક્ટર સંપર્કો, રૂટ ડિમાન્ડ અને સમયપાલન (OTP) વિશ્લેષણ સાથે એડમિન ડેશબોર્ડ અપગ્રેડ.',
      },
    ],
  },
  {
    version: '3.2.11',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Unified app-wide version synchronization across frontend, service worker, and telemetry.',
        gu: 'સમગ્ર એપ્લિકેશનમાં વર્ઝન સિંક્રોનાઇઝેશન અને સર્વિસ વર્કર કેશ સુધારો.',
      },
      {
        en: 'Integrated live update timestamp and 1-tap refresh button side-by-side in the live tracking header.',
        gu: 'લાઈવ ટ્રેકિંગ હેડરમાં રીઅલ-ટાઇમ બસ લોકેશન તાજું કરવા માટે અપડેટ ટાઈમ અને રિફ્રેશ બટન એક જ લાઇનમાં સુવ્યવસ્થિત ગોઠવ્યા.',
      },
      {
        en: 'Refined security filtering to device ID and exact IP to protect commuter privacy on mobile networks.',
        gu: 'મોબાઇલ નેટવર્ક પર મુસાફરોની સુરક્ષા માટે બ્લોકલિસ્ટ ફિલ્ટરિંગ માત્ર ડિવાઇસ અને ચોક્કસ IP સુધી સીમિત કરી વધુ સચોટ બનાવ્યું.',
      },
    ],
  },
  {
    version: '3.2.8 - 3.2.9',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Manual live tracking refresh with a 6-second cooldown and anti-spam protection.',
        gu: '૬ સેકન્ડના કૂલડાઉન અને એન્ટી-સ્પામ સુરક્ષા સાથે બસનું લાઈવ સ્ટેટસ ગમે ત્યારે મેન્યુઅલી રિફ્રેશ કરવાની સુવિધા.',
      },
      {
        en: 'Permanent ban enforcement and clear status notice against abusive automated scraping.',
        gu: 'સિસ્ટમનો દુરુપયોગ કરનાર સ્ક્રૅપિંગ ટ્રાફિક સામે કાયમી પ્રતિબંધ અને સ્પષ્ટ સ્ટેટસ સૂચના.',
      },
      {
        en: 'Expanded test coverage verifying live tracking, edge proxy resilience, and timetable routing.',
        gu: 'લાઈવ ટ્રેકિંગ, એજ પ્રોક્સી અને સમયપત્રક માટે વ્યાપક ગુણવત્તા ચકાસણી ટેસ્ટિંગ.',
      },
    ],
  },
  {
    version: '3.2.6 - 3.2.7',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Real highway road ETAs: arrival time predictions now follow actual road geometry via OSRM instead of straight lines.',
        gu: 'સચોટ હાઇવે રોડ ETAs: સીધા અંતરને બદલે વાસ્તવિક OSRM રોડ રૂટના આધારે બસ પહોંચવાના સમયની સચોટ ગણતરી.',
      },
      {
        en: 'Multi-worker proxy architecture and corridor pre-warming for faster timetable responses.',
        gu: 'ઝડપી સમયપત્રક પરિણામો માટે મલ્ટી-વર્કર પ્રોક્સી અને કોરિડોર પ્રી-વોર્મિંગ આર્કિટેક્ચર.',
      },
      {
        en: 'Upstream request telemetry and search performance scorecards in the admin dashboard.',
        gu: 'એડમિન પેનલમાં અપસ્ટ્રીમ GSRTC વિનંતીઓનું રીઅલ-ટાઇમ મોનિટરિંગ અને સર્ચ પર્ફોર્મન્સ સ્કોરકાર્ડ.',
      },
    ],
  },
  {
    version: '3.2.1 - 3.2.5',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Removed top anchor overlay banners and in-content ads across screens for an unobstructed, zero-jump view.',
        gu: 'લેઆઉટ શિફ્ટ વગર સ્વચ્છ વાંચન અનુભવ માટે સ્ક્રીન પરથી ટોપ ઓવરલે બેનર્સ અને જાહેરાતો દૂર કર્યા.',
      },
      {
        en: 'Fixed route button on the live track screen so it opens the stop sheet without triggering arrival alerts.',
        gu: 'લાઈવ ટ્રૅક સ્ક્રીન પર રૂટ બટન સુધાર્યું જેથી તે એલર્ટ ડાયલોગ ખોલ્યા વિના સ્ટોપ શીટ સરળતાથી ખોલે.',
      },
      {
        en: 'Station name marquee now pauses smoothly on hover or touch focus for effortless reading.',
        gu: 'રૂટ કેપ્સ્યુલમાં લાંબા સ્ટેશનના નામ સરળતાથી વાંચવા માટે કર્સર અથવા ટચ કરવા પર માર્કી આપમેળે થોભી જાય છે.',
      },
    ],
  },
  {
    version: '3.2.0',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Learned segment travel-time ETA model delivering road-calibrated arrival predictions on the track screen.',
        gu: 'વાસ્તવિક મુસાફરી સમયના આધારે બસ ક્યારે પહોંચશે તેનો સચોટ અંદાજ આપતું લર્ન્ડ સેગમેન્ટ-ETA મોડેલ.',
      },
      {
        en: 'Doze-proof background token architecture ensuring 24/7 uninterrupted live bus tracking.',
        gu: 'ફોન સ્લીપ મોડમાં હોય ત્યારે પણ લાઈવ બસ ટ્રેકિંગ અટક્યા વગર ચાલુ રહે તે માટે ટોકન બ્રિજ સિસ્ટમ સુધારો.',
      },
    ],
  },
  {
    version: '3.1.1',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Refined Founders Edition design with a warm off-white palette, charcoal typography, ST yellow accents, and improved navigation contrast.',
        gu: 'ફાઉન્ડર્સ એડિશનની નવી ડિઝાઇન: શાંત પેલેટ, ચારકોલ અક્ષરો, એસટી યલો એક્સેન્ટ્સ અને બહેતર નેવિગેશન.',
      },
      {
        en: 'Strengthened upstream privacy safeguards and real-time announcement system.',
        gu: 'વપરાશકર્તાની પ્રાઈવસી અને રીઅલ-ટાઇમ સૂચના પ્રણાલી વધુ સુરક્ષિત બનાવી.',
      },
    ],
  },
  {
    version: '3.1.0',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Live Bus Tracking & GPS Restored! Watch Gujarat ST buses move on the live map in real time, with live speed, stop progress, and Live Radar.',
        gu: 'લાઈવ બસ ટ્રેકિંગ અને જીપીએસ પુનઃ શરૂ! કોઈપણ GSRTC બસને રીઅલ-ટાઇમમાં લાઈવ નકશા પર દોડતી જુઓ, લાઈવ સ્પીડ, સ્ટોપ વિગતો અને લાઈવ રડાર સાથે.',
      },
      {
        en: 'Live corridor route map restored for timetable searches between stations.',
        gu: 'બે સ્ટેશન વચ્ચેના ટાઈમટેબલ સર્ચ માટે લાઈવ રૂટ મેપ પુનઃ શરૂ.',
      },
      {
        en: 'Real-time depot departures and live platform boards restored.',
        gu: 'ડેપો પરથી રીઅલ-ટાઈમ ઉપડતી બસોનું લાઈવ બોર્ડ પુનઃ શરૂ.',
      },
    ],
  },
  {
    version: '3.0.0',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'A ground-up redesign. GSRTC restricted live bus positions to its own official app, so ST Tracker is rebuilt around what it still does best — a clean departure board for timetables, station departures, and route + conductor lookup by bus number.',
        gu: 'સંપૂર્ણ નવી ડિઝાઇન. GSRTC એ લાઇવ બસ લોકેશન ફક્ત તેમની પોતાની એપ પૂરતું મર્યાદિત કર્યું છે, એટલે ST Tracker ને તેની શ્રેષ્ઠ બાબતો આસપાસ ફરીથી બનાવ્યું — સમયપત્રક, સ્ટેશન પરથી ઉપડતી બસો અને પ્લેટ નંબરથી રૂટ અને કંડક્ટર માટે એક સ્વચ્છ ડિપાર્ચર બોર્ડ.',
      },
      {
        en: 'Timetables and station departures now read like a real bus-stand board — big, clear times you can scan in a glance, in day and night themes.',
        gu: 'સમયપત્રક અને સ્ટેશન પરથી ઉપડતી બસો હવે સાચા બસ સ્ટેન્ડના બોર્ડ જેવી દેખાય છે — મોટા, સ્પષ્ટ સમય જે એક નજરમાં વાંચી શકાય, દિવસ અને રાત બંને થીમમાં.',
      },
      {
        en: 'Removed the parts that no longer work without live tracking, so you never tap into a dead end.',
        gu: 'લાઇવ ટ્રેકિંગ વિના જે ભાગ કામ કરતા નથી તે દૂર કર્યા, જેથી તમે ક્યારેય બંધ રસ્તે ન પહોંચો.',
      },
    ],
  },
  {
    version: '2.7.59',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Home now opens on your saved commute, above the search box, with the next departures already on screen — no waiting for them to load.',
        gu: 'હોમ સ્ક્રીન હવે તમારી સેવ કરેલી મુસાફરી પહેલાં બતાવે છે, શોધ બૉક્સની ઉપર, અને આગળની બસો તરત જ દેખાય છે — રાહ જોવાની જરૂર નથી.',
      },
      {
        en: 'Fixed a crash that could close the app if you touched the map while leaving the Track screen.',
        gu: 'ટ્રૅક સ્ક્રીન છોડતી વખતે નકશાને સ્પર્શ કરવાથી થતી ક્રૅશ સમસ્યા ઠીક કરી.',
      },
      {
        en: 'A star rating can now be taken back — tap Undo if the wrong star was tapped.',
        gu: 'સ્ટાર રેટિંગ હવે પાછું લઈ શકાય છે — ખોટો સ્ટાર દબાઈ જાય તો "પાછું લો" દબાવો.',
      },
    ],
  },
  {
    version: '2.7.58',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Navigation reordered to Home, Routes, Track, Nearby, Services — matching the order most journeys are actually planned in.',
        gu: 'નેવિગેશન ક્રમ બદલ્યો: હોમ, રૂટ, ટ્રૅક, નજીકમાં, સેવાઓ — જે ક્રમમાં મોટાભાગની મુસાફરી ખરેખર ગોઠવાય છે.',
      },
      {
        en: 'One search box everywhere, and it says so: a bus number, a PNR, or a route like "Rajkot to Morbi" all work in the same field.',
        gu: 'બધે એક જ શોધ બૉક્સ: બસ નંબર, PNR, અથવા "રાજકોટ થી મોરબી" જેવો રૂટ — બધું એક જ જગ્યાએ.',
      },
      {
        en: 'While a bus is being tracked, the search box collapses to a single line naming it, leaving the map and arrival details more room.',
        gu: 'બસ ટ્રૅક થતી હોય ત્યારે શોધ બૉક્સ એક લાઇનમાં સંકોચાઈ જાય છે, જેથી નકશા અને આગમન વિગતો માટે વધુ જગ્યા મળે.',
      },
      {
        en: 'Timetable filters cut back to the two that matter, with the day filter moved inside the date picker where the day is already chosen.',
        gu: 'ટાઈમટેબલ ફિલ્ટર ઘટાડીને જરૂરી બે રાખ્યા; દિવસનું ફિલ્ટર હવે તારીખ પિકરની અંદર છે.',
      },
      {
        en: 'Nearby now has a single search field that filters stations or buses depending on the mode, instead of two that looked alike.',
        gu: '"નજીકમાં" સ્ક્રીન પર હવે એક જ શોધ ફીલ્ડ છે, જે મોડ પ્રમાણે સ્ટેશન કે બસ શોધે છે.',
      },
    ],
  },
  {
    version: '2.7.53',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Fixed nearby buses failing to load, and a crash on the map when switching screens quickly.',
        gu: 'નજીકની બસો લોડ ન થવાની અને ઝડપથી સ્ક્રીન બદલતાં નકશો ક્રૅશ થવાની સમસ્યા ઠીક કરી.',
      },
      {
        en: 'Trip stop lists load reliably again, and station search accepts more ways of typing a name.',
        gu: 'ટ્રિપના સ્ટોપની યાદી ફરીથી બરાબર લોડ થાય છે, અને સ્ટેશન શોધ વધુ રીતે લખેલાં નામ સ્વીકારે છે.',
      },
    ],
  },
  {
    version: '2.7.52',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Ultra-small screen improvements: Track, Route, and Home views are now fully optimized for 320px–360px devices (iPhone SE, compact Android).',
        gu: 'ઊન્ઝ-નાના સ્ક્રીન ઑપ્ટિમાઇઝેશન: ટ્રૅક, રૂટ, અને હોમ સ્ક્રીન 320px–360px ડિવાઇસ (iPhone SE, compact Android) પર સ્વચ્છ અને ઉપયોગ-સ્નેહી.',
      },
      {
        en: 'Transit capsule, conductor card, timetable results, date picker, and header fit cleanly with no horizontal scroll on the narrowest phones.',
        gu: 'ટ્રાન્ઝિટ કેપ્સ્યૂલ, કન્ડક્ટર કાર્ડ, ટાઈમટેબલ, ડેટ પિકર, અને હેડર – નાનામાં નાના ફ઼ોન પર પણ હૉરિઝૉન્ટલ સ્ક્રોલ વિના.',
      },
    ],
  },
  {
    version: '2.7.51',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Zero-leak local station search: answers autocomplete purely from local database with zero upstream queries.',
        gu: 'ઝીરો-લીક લોકલ સ્ટેશન શોધ: લોકલ ડેટાબેઝમાંથી તુરંત સ્ટેશન શોધ, અપસ્ટ્રીમ નેટવર્ક ટ્રાફિક સંપૂર્ણપણે બંધ.',
      },
      {
        en: 'Extended smart timetable caching and turnkey Cloudflare Worker edge relay support.',
        gu: 'વિસ્તૃત સ્માર્ટ ટાઈમટેબલ કેશિંગ અને ક્લાઉડફ્લેર વર્કર એજ રિલે સપોર્ટ.',
      },
    ],
  },
  {
    version: '2.7.50',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Enhanced upstream telemetry resilience with dynamic device ID spoofing and mobile fingerprint cloaking.',
        gu: 'ડાયનેમિક ડિવાઇસ આઈડી અને મોબાઇલ ફિંગરપ્રિન્ટ ક્લોકિંગ સાથે અપસ્ટ્રીમ ટેલિમેટ્રી સુરક્ષા મજબૂત બનાવી.',
      },
      {
        en: 'Optimized on-demand data fetching: eliminated unneeded background harvesting to prevent upstream rate limits.',
        gu: 'ઓન-ડિમાન્ડ ડેટા ફેચિંગ ઑપ્ટિમાઇઝ કર્યું: અપસ્ટ્રીમ રેટ લિમિટ અટકાવવા બિનજરૂરી બેકગ્રાઉન્ડ હાર્વેસ્ટિંગ બંધ કર્યું.',
      },
    ],
  },
  {
    version: '2.7.49',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Fully restored live bus plate tracking with high-precision real-time GPS telemetry.',
        gu: 'હાઈ-પ્રિસિઝન રીયલ-ટાઇમ GPS ટેલિમેટ્રી સાથે લાઈવ બસ પ્લેટ ટ્રેકિંગ સંપૂર્ણપણે પુનઃસ્થાપિત.',
      },
      {
        en: 'Added success announcement banners and verified all upstream telemetry feeds.',
        gu: 'સફળતા ઘોષણા બેનર્સ ઉમેર્યા અને તમામ અપસ્ટ્રીમ ટેલિમેટ્રી ફીડ્સ ચકાસ્યા.',
      },
    ],
  },
  {
    version: '2.7.48',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Resolved tracking card render error and restored smooth live bus status display.',
        gu: 'ટ્રેકિંગ કાર્ડ રેન્ડરિંગમાં આવતી સમસ્યા સુધારી અને બસ સ્ટેટસ ડિસ્પ્લે વધુ સરળ બનાવ્યું.',
      },
      {
        en: 'Hardened live radar and depot departure endpoints against upstream downtime.',
        gu: 'લાઈવ રડાર અને ડેપો ડિપાર્ચર સેવાઓને વધુ મજબૂત અને વિશ્વસનીય બનાવી.',
      },
    ],
  },
  {
    version: '2.7.47',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Self-healing upstream resilience engine: automatic failover to official GSRTC live dispatch feeds when GPS tracking is interrupted.',
        gu: 'સ્વયંસંચાલિત વિશ્વસનીયતા એન્જિન: જ્યારે GPS ટ્રેકિંગ ઉપલબ્ધ ન હોય ત્યારે સત્તાવાર GSRTC લાઇવ ડિસ્પેચ ફીડ પર આપમેળે સ્વિચ થાય છે.',
      },
      {
        en: 'Active trip & crew fallback: view confirmed route, destination, scheduled timetable, and 1-tap conductor call even during operator GPS downtime.',
        gu: 'કન્ફર્મ થયેલ રૂટ, સ્ટેશનો, સમયપત્રક અને ૧-ટેપ કંડક્ટર કૉલ મેળવો ભલે ઓપરેટરનું GPS અસ્થાયી રૂપે બંધ હોય.',
      },
    ],
  },
  {
    version: '2.7.46',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Enhanced permissions management with system GPS detection, clear unblock guides, and live status indicators in Settings.',
        gu: 'સેટિંગ્સમાં લાઇવ સ્ટેટસ ઇન્ડિકેટર, સિસ્ટમ GPS ડિટેક્શન અને લોકેશન/નોટિફિકેશન મંજૂરી માટે સ્પષ્ટ માર્ગદર્શન.',
      },
      {
        en: 'Actionable retry and unblock buttons for nearby stations and live radar tracking when location is turned off.',
        gu: 'જ્યારે લોકેશન બંધ હોય ત્યારે નજીકના સ્ટેશન અને લાઇવ રડાર ટ્રેકિંગ માટે ત્વરિત રીટ્રાય અને અનબ્લૉક બટનો.',
      },
    ],
  },
  {
    version: '2.7.41',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Decluttered interface: removed all ads above search inputs, filters, and mode selectors across every screen.',
        gu: 'તમામ સ્ક્રીન પરથી શોધ બાર, ફિલ્ટર અને સિલેક્ટર ઉપરની જાહેરાતો હટાવીને એકદમ સ્વચ્છ ઇન્ટરફેસ બનાવ્યું.',
      },
      {
        en: 'Removed floating anchor banners above bottom navigation tabs for smooth, unobstructed browsing.',
        gu: 'નીચેના નેવિગેશન ટેબ બાર પર આવતા ફ્લોટિંગ બેનર હટાવ્યા જેથી સરળતાથી એપ વાપરી શકાય.',
      },
      {
        en: 'Zero ads on the Settings page for a completely clean, distraction-free experience.',
        gu: 'સેટિંગ્સ પેજ પરથી તમામ જાહેરાતો સંપૂર્ણપણે હટાવીને એકદમ સ્વચ્છ અનુભવ.',
      },
    ],
  },
  {
    version: '2.7.39',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'High-speed tracking backend restoration for instant live bus location and accurate timetables.',
        gu: 'લાઇવ બસ લોકેશન અને સચોટ સમયપત્રક માટે હાઇ-સ્પીડ ટ્રેકિંગ કનેક્ટિવિટી પુનઃસ્થાપિત.',
      },
      {
        en: 'Optimized network synchronization and smart caching for sub-second timetable results.',
        gu: 'વીજળીક ગતિએ સમયપત્રક પરિણામો મેળવવા માટે સુધારેલું સ્માર્ટ નેટવર્ક કેશિંગ.',
      },
    ],
  },
  {
    version: '2.7.35',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Single-line route search layout pairing date selector and search button side-by-side.',
        gu: 'રૂટ શોધ સ્ક્રીન પર તારીખ સિલેક્ટર અને બસ શોધો બટનને એક જ લાઇનમાં સુવ્યવસ્થિત ગોઠવ્યા.',
      },
      {
        en: 'Refined compact calendar spacing and circular date layout for fast, comfortable date picking.',
        gu: 'તારીખ પસંદગી માટે વધુ સુંદર, સુવ્યવસ્થિત અને કોમ્પેક્ટ કેલેન્ડર ડિઝાઇન.',
      },
    ],
  },
  {
    version: '2.7.34',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Custom journey date selector with quick date chips and interactive 30-day calendar.',
        gu: 'ઝડપી તારીખ વિકલ્પો અને ૩૦ દિવસના ઇન્ટરેક્ટિવ કેલેન્ડર સાથે કસ્ટમ મુસાફરી તારીખ સિલેક્ટર.',
      },
      {
        en: 'Clear advance timetable guidance explaining GSRTC departure-day scheduling.',
        gu: 'GSRTC ના સમયપત્રક મુજબ એડવાન્સ તારીખોની મર્યાદિત બસો અંગે સ્પષ્ટ માર્ગદર્શન.',
      },
      {
        en: 'Destination stop selection and arrival time tracking indicator on live status.',
        gu: 'લાઇવ બસ ટ્રેકિંગ દરમિયાન મુસાફરીનું ડેસ્ટિનેશન સ્ટોપ પસંદ કરવાની નવી સુવિધા.',
      },
    ],
  },
  {
    version: '2.7.33',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Buttery-smooth trackpad pinch zooming and Safari gesture zooming for interactive maps.',
        gu: 'ટ્રેકપેડ પિંચ ઝૂમ અને સફારી જેસ્ચર ઝૂમિંગથી નકશાને વધુ સરળતાથી મોટો-નાનો કરી શકાય છે.',
      },
      {
        en: 'One-handed double-tap and drag zoom (drag down to zoom in, up to zoom out) on mobile and desktop.',
        gu: 'મોબાઇલ અને કમ્પ્યુટર પર ડબલ-ટેપ કરી ડ્રેગ કરીને એક હાથે નકશો ઝૂમ કરવાની નવી સુવિધા.',
      },
      {
        en: 'Vertically stacked official helpline hero cards with phone icons and unified site styling.',
        gu: 'ટોલ-ફ્રી હેલ્પલાઇન અને રિફંડ ડેસ્કના કાર્ડ્સને વર્ટિકલ સ્ટેક અને સાઇટ ડિઝાઇન મુજબ સુવ્યવસ્થિત બનાવ્યા.',
      },
    ],
  },
  {
    version: '2.7.32',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Fully readable multi-line route titles on mobile without text truncation or clipped destinations.',
        gu: 'મોબાઇલ પર આખા રૂટના નામ અને ગંતવ્ય સ્થાન સ્પષ્ટ દેખાય તેવો મલ્ટી-લાઇન ડિસ્પ્લે સુધારો.',
      },
      {
        en: 'Clean timetable departures for today without multi-day clutter or duplicate service rows.',
        gu: 'આજના દિવસ માટે ફક્ત આજની જ બસોનું સુવ્યવસ્થિત સમયપત્રક દર્શાવવામાં આવ્યું.',
      },
      {
        en: 'Improved bus plate badge layout preventing hyphen word breaks on compact screens.',
        gu: 'મોબાઇલ સ્ક્રીન પર બસ નંબરના કાર્ડનું લેઆઉટ સુધારીને વધુ સ્પષ્ટ બનાવ્યું.',
      },
    ],
  },
  {
    version: '2.7.31',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Redesigned timetable cards: prominent destination titles for scheduled buses and live pulse for running buses.',
        gu: 'ટાઇમટેબલ કાર્ડ્સની નવી ડિઝાઇન: શિડ્યુલ બસો માટે ગંતવ્ય સ્થાનનું નામ અને ચાલુ બસો માટે લાઇવ પલ્સ.',
      },
      {
        en: 'Calculated destination arrival times displayed under departure timings on scheduled cards.',
        gu: 'શિડ્યુલ બસોના ઉપડવાના સમય નીચે પહોંચવાનો અંદાજિત સમય દર્શાવવામાં આવ્યો.',
      },
      {
        en: 'Smart context-aware filter chips and responsive header for compact mobile screens.',
        gu: 'મોબાઇલ સ્ક્રીન માટે સ્માર્ટ ફિલ્ટર ચિપ્સ અને રિસ્પોન્સિવ હેડર.',
      },
      {
        en: 'Enhanced bottom scroll clearance so the last bus card is always clearly visible above the tabbar.',
        gu: 'છેલ્લું બસ કાર્ડ સરળતાથી જોઈ શકાય તે માટે બોટમ સ્પેસિંગ સુધારો.',
      },
    ],
  },
  {
    version: '2.7.30',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Nearby major hub recommendations when searching smaller towns and intermediate stops.',
        gu: 'નાના સ્ટેશનો અને ગામડાઓ માટે નજીકના મુખ્ય ડેપોનું સ્માર્ટ સૂચન.',
      },
      {
        en: 'Master corridor timetable combining real-time and scheduled departures across dates.',
        gu: 'લાઇવ અને શિડ્યુલ સમયપત્રકનું સંયુક્ત માસ્ટર ટાઇમટેબલ ડિસ્પ્લે.',
      },
    ],
  },
  {
    version: '2.7.27',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'In-app Changelog in Settings to browse version history and updates.',
        gu: 'સેટિંગ્સમાં નવી આવૃત્તિઓ અને ફેરફારો જોવા માટે ચેન્જલોગ સુવિધા.',
      },
      {
        en: 'Smart station fallback and corridor bus discovery when searching minor stops.',
        gu: 'નાના સ્ટોપ શોધતી વખતે મુખ્ય સેન્ટ્રલ સ્ટેશન સૂચન અને રૂટ પર ચાલતી બસોની શોધ.',
      },
      {
        en: 'Bug fixes and performance improvements for smoother tracking.',
        gu: 'સરળ ટ્રેકિંગ માટે બગ ફિક્સ અને પર્ફોર્મન્સ સુધારાઓ.',
      },
    ],
  },
  {
    version: '2.7.26',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Streamlined 3x2 Quick Action grid for trip and tracking controls.',
        gu: 'બસ અને મુસાફરી નિયંત્રણો માટે સરળ 3x2 ક્વિક એક્શન ગ્રીડ.',
      },
      {
        en: 'High-speed single app bundle for faster startup and lower mobile data usage.',
        gu: 'ઝડપી એપ લોડિંગ અને ઓછા ડેટા વપરાશ માટે સિંગલ હાઇ-સ્પીડ બંડલ.',
      },
      {
        en: 'Refined UI chrome responsiveness and layout polish.',
        gu: 'મોબાઇલ સ્ક્રીન પર આકર્ષક લેઆઉટ અને રિસ્પોન્સિવ સુધારાઓ.',
      },
    ],
  },
  {
    version: '2.7.25',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Marquee text animation for long station and route names in route capsule.',
        gu: 'લાંબા સ્ટેશન અને રૂટના નામ સરળતાથી વાંચવા માટે એનિમેટેડ માર્કી ડિસ્પ્લે.',
      },
      {
        en: 'Bug fixes and rendering improvements.',
        gu: 'બગ ફિક્સ અને ડિસ્પ્લે સુધારાઓ.',
      },
    ],
  },
  {
    version: '2.7.22 - 2.7.24',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Smooth flight zoom animation when framing between your location and the tracked bus.',
        gu: 'તમારા લોકેશન અને બસ વચ્ચે સ્મૂધ ફ્લાઇટ ઝૂમ એનિમેશન.',
      },
      {
        en: 'Recenter radar button with active tracking target state and visual feedback.',
        gu: 'બસને નકશા પર કેન્દ્રમાં રાખવા માટે એક્ટિવ રડાર રીસેન્ટર બટન.',
      },
      {
        en: 'Refined route header and station typography.',
        gu: 'રૂટ હેડર અને સ્ટેશન લખાણની સ્પષ્ટતામાં સુધારો.',
      },
    ],
  },
  {
    version: '2.7.18 - 2.7.21',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Real-time journey corridor display in status header (Origin → Destination).',
        gu: 'બસ સ્ટેટસ હેડરમાં પ્રારંભિક અને અંતિમ સ્ટેશન સાથે સંપૂર્ણ રૂટ પ્રદર્શન.',
      },
      {
        en: 'Smart validation preventing duplicate same-station searches.',
        gu: 'સમાન સ્ટેશન શોધ સુરક્ષા અને સરળ સર્ચ પ્રક્રિયા.',
      },
      {
        en: 'Smoother sheet transitions and route capsule layout polish.',
        gu: 'શીટ ટ્રાન્ઝિશન અને રૂટ કેપ્સ્યુલ લેઆઉટમાં સુધારો.',
      },
    ],
  },
  {
    version: '2.7.16 - 2.7.17',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Battery Saver Mode: lightens map rendering and pauses heavy animations.',
        gu: 'લાંબી મુસાફરી દરમિયાન બેટરી બચાવવા માટે બેટરી સેવર મોડ.',
      },
      {
        en: 'Faster live bus tracking response times and optimized memory caching.',
        gu: 'ઝડપી લાઈવ બસ ટ્રેકિંગ અને મેમરી વપરાશમાં ઘટાડો.',
      },
      {
        en: 'General stability improvements.',
        gu: 'સામાન્ય સ્થિરતા અને પર્ફોર્મન્સ સુધારાઓ.',
      },
    ],
  },
  {
    version: '2.7.11 - 2.7.15',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Conductor Contact Finder: lookup live crew phone numbers directly by bus number plate.',
        gu: 'કંડક્ટર કોન્ટેક્ટ ફાઇન્ડર: બસ નંબર પ્લેટથી સીધો લાઈવ કંડક્ટરનો ફોન નંબર મેળવો.',
      },
      {
        en: 'Online Ticket Booking: direct booking access for advance seat reservation on official GSRTC portal.',
        gu: 'ઓનલાઇન ટિકિટ બુકિંગ: GSRTC પોર્ટલ પર સીધા એડવાન્સ સીટ રિઝર્વેશનની સુવિધા.',
      },
      {
        en: 'Compact action button symmetry and clean plate chip formatters.',
        gu: 'એક્શન બટન્સની સપ્રમાણતા અને બસ નંબર પ્લેટ ફોર્મેટર સુધારાઓ.',
      },
    ],
  },
  {
    version: '2.7.7 - 2.7.10',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Signature tactile micro-animations and subtle haptic feedback across touch controls.',
        gu: 'બટન અને કંટ્રોલ્સ માટે આધુનિક ટેક્ટાઇલ એનિમેશન અને હેપ્ટિક ફીડબેક.',
      },
      {
        en: 'Rocket locate flight animation to smoothly glide to your current location.',
        gu: 'તમારા વર્તમાન લોકેશન પર સરળતાથી પહોંચવા માટે રોકેટ ફ્લાઇટ એનિમેશન.',
      },
      {
        en: 'GSRTC PNR auto-detection and 9-digit booking search.',
        gu: 'GSRTC PNR ઓટો-ડિટેક્શન અને 9-અંકનું બુકિંગ સર્ચ.',
      },
      {
        en: 'Dynamic route progress indicator adapted for alternate highway corridors.',
        gu: 'વૈકલ્પિક હાઇવે રૂટ માટે અનુકૂળ ડાયનેમિક રૂટ પ્રોગ્રેસ ઇન્ડિકેટર.',
      },
    ],
  },
  {
    version: '2.7.0 - 2.7.6',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Modern typography upgrade with Apple SF Pro and Inter font options (Default, Crisp, Warm).',
        gu: 'Apple SF Pro અને Inter ફોન્ટ વિકલ્પો સાથે આધુનિક ટાઇપોગ્રાફી (ડિફોલ્ટ, ક્રિસ્પ, વૉર્મ).',
      },
      {
        en: 'Polished route & stops timeline sheet with comfortable spacing and safe-area support.',
        gu: 'સ્ટેશન સમયરેખા અને સ્ટોપ્સ શીટ માટે આરામદાયક સ્પેસિંગ અને લેઆઉટ.',
      },
      {
        en: 'Manual update check control in Settings.',
        gu: 'સેટિંગ્સમાં મેન્યુઅલ અપડેટ ચેક કરવાની સુવિધા.',
      },
    ],
  },
  {
    version: '2.6.4 - 2.6.11',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Swiss Transit Line visual redesign for bus status card.',
        gu: 'બસ સ્ટેટસ કાર્ડ માટે સ્વિસ ટ્રાન્ઝિટ લાઇન ડિઝાઇનમાં આધુનિક ફેરફાર.',
      },
      {
        en: 'Origin → Destination banner and corridor route highlights.',
        gu: 'પ્રારંભિક → અંતિમ સ્ટેશન બેનર અને રૂટ કોરિડોર હાઇલાઇટ્સ.',
      },
      {
        en: 'Anti-reversal bus heading algorithm and route progress indicator.',
        gu: 'બસની દિશા માટે એન્ટી-રિવર્સલ અલ્ગોરિધમ અને પ્રોગ્રેસ ટ્રેકર.',
      },
      {
        en: 'UI responsiveness improvements for compact mobile screens.',
        gu: 'નાની મોબાઇલ સ્ક્રીન માટે યુઝર ઇન્ટરફેસ સુધારાઓ.',
      },
    ],
  },
  {
    version: '2.5.4 - 2.5.9',
    date: { en: 'September 2026', gu: 'સપ્ટેમ્બર 2026' },
    items: [
      {
        en: 'Real-time road snapping: live bus GPS trails snap accurately to actual highway geometry.',
        gu: 'રોડ સ્નેપિંગ: બસના લાઈવ GPS રૂટ હાઇવે રસ્તાઓ પર ચોક્કસ રીતે ગોઠવાય છે.',
      },
      {
        en: 'Cinematic smooth drone camera zoom when switching between buses.',
        gu: 'બસો વચ્ચે સ્વિચ કરતી વખતે સિનેમેટિક સ્મૂધ ડ્રોન કેમેરા ઝૂમ.',
      },
      {
        en: 'Squircle bus marker pins distinguishing moving vs stopped buses.',
        gu: 'ચાલતી અને ઊભેલી બસોને સ્પષ્ટ ઓળખવા માટે સ્ક્વિર્કલ પિન માર્કર.',
      },
      {
        en: 'Telemetry filtering to eliminate GPS jumps and reverse glitches.',
        gu: 'ખોટા GPS જમ્પ અને ભૂલો દૂર કરવા માટે ફિલ્ટરિંગ સુધારાઓ.',
      },
    ],
  },
  {
    version: '2.4.0 - 2.5.3',
    date: { en: 'August 2026', gu: 'ઓગસ્ટ 2026' },
    items: [
      {
        en: 'Directional squircle arrow bus marker showing true bearing and movement direction.',
        gu: 'બસની સાચી દિશા અને ગતિ દર્શાવતું નેવિગેશન એરો માર્કર.',
      },
      {
        en: 'Dark mode map contrast with Auto, Light, and Dark basemap modes.',
        gu: 'ઓટો, લાઇટ અને ડાર્ક મોડ સાથે નકશાના રંગોનું અનુકૂલન.',
      },
      {
        en: 'Offline snapshot recovery and compact polyline route rendering.',
        gu: 'ઑફલાઇન સ્નેપશોટ પુનઃપ્રાપ્તિ અને કોમ્પેક્ટ પોલીલાઇન રૂટ.',
      },
    ],
  },
  {
    version: '2.1.0 - 2.3.0',
    date: { en: 'August 2026', gu: 'ઓગસ્ટ 2026' },
    items: [
      {
        en: 'High-resolution map tiles with standard, detailed terrain, and satellite views.',
        gu: 'સ્ટાન્ડર્ડ, ડિટેઇલ્ડ અને સેટેલાઇટ વ્યૂ સાથે હાઇ-રિઝોલ્યુશન નકશા.',
      },
      {
        en: 'Calibrated delicate micro-haptic feedback controls in Settings.',
        gu: 'સેટિંગ્સમાં માઇક્રો-હેપ્ટિક વાઇબ્રેશન નિયંત્રણ વિકલ્પો.',
      },
      {
        en: 'In-app feedback and rating system.',
        gu: 'એપમાં સીધો પ્રતિસાદ અને રેટિંગ આપવાની સુવિધા.',
      },
    ],
  },
  {
    version: '2.0.0',
    date: { en: 'August 2026', gu: 'ઓગસ્ટ 2026' },
    items: [
      {
        en: 'GSRTC Depot Helplines & Services directory.',
        gu: 'GSRTC ડેપો હેલ્પલાઇન અને સત્તાવાર સેવાઓ ડિરેક્ટરી.',
      },
      {
        en: 'Faster timetable search and nearby bus station discovery.',
        gu: 'ઝડપી સમયપત્રક શોધ અને નજીકના બસ સ્ટેશનોની માહિતી.',
      },
    ],
  },
];

/** Renders the changelog sheet HTML body. */
export function renderChangelog() {
  const lang = getLang();

  return `
    <div class="changelog-sheet">
      <div class="changelog-timeline">
        ${RELEASES.map((rel) => {
          const dateStr = rel.date[lang] || rel.date.en;
          const isLatest = rel.badge === 'latest';
          return `
            <article class="changelog-card${isLatest ? ' changelog-card-latest' : ''}">
              <header class="changelog-card-header">
                <div class="changelog-meta">
                  <span class="changelog-version">v${esc(rel.version)}</span>
                  ${isLatest ? `<span class="changelog-badge">${esc(t('changelogLatest'))}</span>` : ''}
                </div>
                <span class="changelog-date">${esc(dateStr)}</span>
              </header>
              <ul class="changelog-list">
                ${rel.items.map((item) => {
                  const text = item[lang] || item.en;
                  return `
                    <li class="changelog-item">
                      <span class="changelog-dot" aria-hidden="true">${icon('check', 'i i-xs')}</span>
                      <span class="changelog-text">${esc(text)}</span>
                    </li>
                  `;
                }).join('')}
              </ul>
            </article>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

/** Opens the Changelog bottom sheet dialog. */
export function open() {
  openSheet({
    title: t('changelogTitle'),
    subtitle: t('changelogSubtitle'),
    body: renderChangelog(),
    tall: true,
  });
}

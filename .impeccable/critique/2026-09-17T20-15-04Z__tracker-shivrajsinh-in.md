---
target: ST Tracker PWA (live)
total_score: 26
max_score: 40
na_heuristics: 
p0_count: 4
p1_count: 9
target_identity: "url:https://tracker.shivrajsinh.in/"
timestamp: 2026-09-17T20-15-04Z
slug: tracker-shivrajsinh-in
---
Method: dual-agent (A: design review · B: detector + browser evidence). Parent verified all
cross-agent conflicts independently before synthesis.

## Design Health Score — 26/40 (Acceptable) at time of audit (v2.7.72)

| # | Heuristic | Score | Key issue |
|---|---|---|---|
| 1 | Visibility of system status | 3 | "Live" badge beside a departure timestamp from the previous day; "FROM YOU: measuring" never resolves when location is denied |
| 2 | Match system / real world | 2 | Gujarati UI prints NEXT STOP as "Junagadh" in Latin while the capsule 40px above says કોડીનાર (track.js:2298-2300) |
| 3 | User control and freedom | 3 | Esc + focus return work; a failed ?plate= link silently changes screen |
| 4 | Consistency and standards | 2 | Three tap heights (31/36/44) against a --tap:44px token that exists and was ignored |
| 5 | Error prevention | 2 | parseUniversalQuery defaults anything unrecognised to type:'station'; track.start() honours it even when the caller passed a plate |
| 6 | Recognition rather than recall | 3 | Strong bilingual autocomplete; undercut by 14 identical links on Services |
| 7 | Flexibility and efficiency | 4 | One field accepts plate, PNR, "A to B", and a pasted GSRTC ticket SMS |
| 8 | Aesthetic and minimalist | 2 | Track prints the plate 3x, "Set your stop" 3x within 250px, 4 of 6 kv rows duplicate the capsule |
| 9 | Error recovery | 2 | Routes renders raw "invalid from" under a Gujarati heading, above a Retry that cannot succeed |
| 10 | Help and documentation | 3 | Status sheet + privacy + changelog are real help; Settings offers "Replay walkthrough" for a tour no current rider has seen |

## Audit Health Score — 14/20 (Good)

| Dimension | Score | Key finding |
|---|---|---|
| Accessibility | 3 | Contrast/labels/landmarks/focus/dialog semantics clean; 153 sub-44px targets and 10 seg groups with no selected state |
| Performance | 2 | First-party lean (144KB brotli, 1090 nodes, 0 long tasks); ads ~46% of page weight, 1128-1533px dead void, 35 will-change at rest on Settings |
| Theming | 3 | Complete dark-token parity, toggle verified both directions; ~100 genuine hard-coded literals in map markers + drop-shadow keyframes |
| Responsive | 4 | Zero document-level horizontal overflow at 320/360/375 x 6 routes in Gujarati |
| Implementation Integrity | 2 | Three rules stating an intent they cannot achieve (Settings ad guard, unfilled-void guard, reduced-motion) |

## Design specificity verdict

Specific product, generic skin. The product thinking could not be lifted onto an unrelated
product: conductor lookup keyed on plate, rider-sourced corrections for a feed that lies, a
depot directory, PNR as a first-class sibling of plate, a status sheet that says plainly that
GSRTC owns the data. That is authored for this rider. The visual language is the default
modern-PWA dialect — 14px cards, blue accent, iOS segmented pills, floating capsule tab bar.
The stylesheet's own opening line names navy and saffron (GSRTC's livery, the one piece of
visual language nobody else can legitimately use) and the saffron is almost entirely unspent.

## Root-cause pattern (the finding that matters most)

Three separate defects, one shape: a rule that states the right intent, scoped to something it
can never match.

1. Ad guards asked "is this ad inside #s-settings?" — Auto Ads attach containers as SIBLINGS,
   in main.wrap/.brandmark/body. Answer always no. 1128-1533px of ads on a screen PRODUCT.md
   says must have none.
2. Void guard keyed on data-ad-status="unfilled" — the dead containers carry no such attribute.
3. openSheet set inert on $('#main') and $('nav.nav') — <main> had no id, tab bar is nav.tabbar.
   Both null. Every sheet opened with the whole page tabbable behind it. Same missing id also
   made the skip link point at nothing.

## Verified false positives (not acted on)

- Chips row "overflowing" 375px — deliberate overflow-x:auto carousel; scrollWidth==clientWidth
  on all 6 routes at 320/360/375.
- "Status sheet opens empty/off-screen" and "focus not moved into sheet" — artifacts of a hidden
  browser pane (document.hidden===true suspends compositing, so CSS transitions never advance
  and .focus() fails on the still-visibility:hidden element). Assessment A, testing with a live
  pane, confirmed focus entry and return both work.
- Detector: extreme-negative-tracking (no such value exists) and dark-glow (#05704a is --live,
  a light-theme token, not a zero-offset glow).
- Assessment A reported "No ads on Settings — credit". That was wrong; A checked the app's own
  .ad-slot-wrap (which does skip Settings) and not Google's auto-placed units. B and parent
  both measured them directly, plus a screenshot.

## Shipped in v2.8.0 (deployed, verified on production)

P0: ad containment rearchitected (screen-scoped + geometric + measurement-based void collapse);
#google-anno-sa side-rail removed; dual-ETA disambiguated; skip link + modal inert restored.
P1: 153 -> 0 sub-44px touch targets across all six screens; segmented controls now radiogroup
with aria-checked and labelled by the visible row label; Latin-script place names localised;
blanket reduced-motion kill replaced with a targeted rule; Gujarati double-suffix; "Blocked"
-> "How to allow"; radar input focus ring; color-scheme per theme.
P2: seg indicator moved off layout properties onto transform; will-change removed at rest.

Measured on production after deploy: Settings 4207px -> 3073px; Home 2219px -> 1085px;
0 live intrusive ad units; 0 sub-44px targets; no horizontal overflow.
Revenue path proven intact by synthetic probe: in-content auto ad on Home survives, the same
unit is removed while Settings shows, a fixed unit over the tab bar is removed regardless of
name, and all 3 first-party slots untouched.

## Not shipped — needs a product decision

- Track screen IA: primary action ~1150px down; 4 of 6 kv rows duplicate the capsule above.
- Routes: 80 tiles / 11,183px flat list; tile titles show the operator's route, not the leg searched.
- Home for a first-timer: two of three sections are empty states asking for setup.
- Typography: 25 font sizes, 10 weights; 9-17px band has 16 sizes at half-pixel steps.
- Fonts: 4 families x 4 weights render-blocking from Google Fonts, none with Gujarati coverage,
  none used by the default setting.
- parseUniversalQuery station fallback (needs a `hint` argument; has a passing test asserting
  current behaviour).
- Raw upstream error strings ("invalid from") surfacing untranslated.
- .brandmark: 176px ghost watermark of the app's own name at the foot of every screen.

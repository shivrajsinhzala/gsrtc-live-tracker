# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two audiences, confirmed as equal priority — neither takes precedence when they conflict:

- **Daily commuters.** The same route most days, often twice a day. Typically opening the app
  for a few seconds while standing at a bus stand, on a mid-range Android on patchy mobile data.
  The job is "when is my bus", not "explore the network".
- **Occasional intercity travellers.** Rajkot–Ahmedabad and similar, planned in advance rather
  than caught on the spot. The job is timetables, fares, PNR and booking as much as live
  position.

Both are Gujarat ST (GSRTC) passengers. The app is used in Gujarat, in English and Gujarati.

## Product Purpose

Track a Gujarat ST bus in real time and answer the questions a rider actually has before
boarding: where the bus is now, when it reaches a given stop, what runs on a route today, what
is nearby, and who to call. Success is a rider getting that answer in seconds, on the phone and
the connection they actually have, without an account.

## Positioning

Three things this does that a neighbouring product could not truthfully copy:

- **Better and faster UI/UX.** The interface itself is the differentiator, not the data source.
- **It actually works.** Where the operator's own channels are unreliable, this stays up,
  degrades honestly when upstream fails, and says so rather than showing an empty screen.
- **No account, no friction.** No signup, no login, no app store step — open a link and you are
  tracking.

Not claimed, because it was not confirmed: any assertion of being purpose-built for Gujarat
commuters over other trackers, or of ETA honesty as a market position. The app does both; they
were not established as positioning.

## Operating Context

- Used standing at a bus stand or in transit, on mid-range Android hardware over unreliable
  mobile data, frequently one-handed and in daylight.
- Riders arrive by shared link as often as by returning to the app; links must work cold.
- The underlying data is the operator's own live vehicle, trip and reservation feeds. Their
  availability sets the ceiling on what the product can answer, and outages are a normal
  operating condition rather than an exception.

## Capabilities and Constraints

Confirmed capabilities: live vehicle tracking by plate on a map; stop-by-stop route progress
with ETA; timetable search between stations; nearby stops and buses; trip and PNR lookup;
conductor contact lookup; arrival alerts including web push with the app closed; saved commutes
and saved buses held locally; installable PWA with offline shell; English and Gujarati
throughout; light and dark themes.

Durable constraints:

- **No accounts, ever.** Commutes, saved buses and recents live in the browser and are not sent
  anywhere. No signup and no server-side user records are to be introduced.
- **Free to riders, funded by advertising.** Ads stay non-intrusive: nothing anchored over
  navigation, no vignettes, and none on Settings.
- **Must work on a bad phone and bad data.** Usable on a slow mid-range Android and when
  offline; no assumption of good connectivity and no heavy client framework.

Technical constraints that future work inherits: the upstream operator API is unofficial and
reverse-engineered, so it can change or close without notice and the app must fail readably
when it does; the server runs single-instance because tracker, cache and probe state are held in
memory; it runs on a 1 OCPU / 1 GB always-free VM.

Bilingual English/Gujarati is an existing capability enforced by the test suite. It was **not**
confirmed as a binding commitment during this interview, so future work should not treat
dropping or extending it as already decided.

## Brand Commitments

- Name: **ST Tracker**. Built by shivrajsinh.in, credited in-app.
- A separate **Founders Edition** exists on its own host: the same product, ad-free, carrying the
  maker's own portfolio design language. Its visual world is deliberately distinct from the main
  app's and is not a candidate for unifying them.

## Evidence on Hand

Real, from the live service and its analytics — none of this is to be restated as estimates or
replaced with invented figures:

- ~20,800 pageviews in the measured AdSense period; 182 active push subscriptions; ~27,000
  recorded arrivals.
- Published rating **4.76 across 54 ratings** (48 of them 5-star), shown in-app and in structured
  data. Real rider text exists in both languages, including complaints during outages.
- A sibling marketing/SEO site at `~/gsrtc-landing` (gsrtc.shivrajsinh.in) with its own traffic.

Absences future work must not paper over: there are no testimonials, case studies, press,
customer logos, pricing or licensing claims. Rider quotes are the only social proof that exists.

## Product Principles

1. **Answer first.** A rider opens the app with one question; the answer outranks navigation,
   branding and anything that explains the app to someone who already uses it.
2. **Serve the routine and the trip equally.** A saved commute and an unfamiliar intercity
   search are both first-class; neither is allowed to become the other's afterthought.
3. **Degrade honestly.** When upstream is down or a figure cannot be supported, say so. A
   confident wrong answer costs more than an admitted gap.
4. **Earn the absence of an account.** Everything works on first open, from a cold shared link,
   with nothing to set up.
5. **Assume the worst phone in the worst signal.** Speed and offline resilience are product
   requirements, not optimisations.

## Accessibility & Inclusion

No product-specific standard was established in this interview. Two facts are on the record:
the app ships every user-facing string in English and Gujarati, and past releases have treated
WCAG contrast as a correctness bug. Neither was confirmed as a binding requirement.

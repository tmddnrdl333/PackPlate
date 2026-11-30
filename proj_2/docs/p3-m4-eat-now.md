# Project 3 · M4: "What should I eat now?"

The original team's mission asks *"what can I eat right now, given my dietary
restrictions?"* Today's PackPlate still spreads that answer across several
pages: what's open, the menus, the crowd levels and the map. M4 answers it in
one tap. It picks one open dining location with dishes that fit your saved
diet, and then opens that location's menu showing only those dishes.

Built by Mahek (#7, #8). The current-meal fix and this doc were added by
tmddnrdl333 (#9), and #10 fixed the issues an independent review of the
merged feature found. This is new Project 3 work after the tag `fork-point`.

## Try it

1. **My diet:** tick, for example, Vegetarian and Nuts, then save.
2. **Home:** press **What should I eat now?** Allow location access to get a
   walking estimate. Without it, the ranking still works, by crowd level.
3. The card shows:
   - the location
   - whether it's open, and when it closes
   - the walking time
   - the crowd level
   - how many items fit you on the **menus served now**
4. **View matching menu** opens that location's menu with **Confirmed matches
   only** selected, on the served tab with the most matches. Switch back to the
   full menu at any time.

With no saved diet, the card says how many items are being served and asks you
to set a diet. It never calls them matches.

## How it picks

All the ranking runs in the browser (`frontend/src/lib/eatNow.ts`). It uses
only API endpoints the original team already had, and no new backend code.

| Step | Rule | Built on |
|---|---|---|
| Open now | Only locations whose hours say open right now (`is_open === true`). Unknown hours don't count. | Original team's hours (`GET /locations?at=`) |
| Fits you | Only dishes the original filter marks **`fits`** for your saved profile. | Original team's filter |
| **Current meal** | Only dishes on the menus being served now (see below). | The Menus page's own default-tab rule, now shared in `lib/mealTime.ts` |
| Rank | Walking distance in meters plus a crowd penalty: not busy +0, moderate +160, no reports +240, crowded +480. Lower wins. Ties go to more matching dishes, then the lower location id. | M3 coordinates and distance, original team's crowd reports |
| No location access | Locations with a walking distance rank first. Without location access, all rank by crowd penalty alone. | |

Your location stays in the browser, because distance is computed on the
page. Your diet is sent with the request and never stored, as in the original
filter.

### Which menus are "served now"

The meal comes from the clock: before 10:30 is breakfast, before 4:00 pm is
lunch, then dinner, in campus time. Then, for each open location
(`servedMenus`):

| The location has… | Served now |
|---|---|
| a menu for this meal (weekend **Brunch** counts for breakfast and lunch) | that menu, plus its all-day menus ("Daily", "Gluten Friendly") |
| no menu for this meal, but all-day menus | the all-day menus |
| neither | every menu it lists. Talley's restaurants list one "Lunch" menu but are open until 8-10 pm, and the Menus page shows a lone menu as "All Day" too. |

Other names, like special-event menus, count only in the last case.

### The current-meal fix (#9) and review fixes (#10)

The first version (#7) counted matches across **all of today's menus**, using
`POST /filters/group`. At lunch, it could recommend a place whose only
matching dishes were on the dinner menu, and the card asked diners to "check
the meal period". The fix keeps Mahek's design and ranking unchanged.

- **Recount:** for each location that is open and has any match today, the page
  re-counts using that location's menus (`POST /filters/locations/{id}/menus`),
  keeping only the menus served during the current meal
  (`currentMatches`).
- **Re-rank:** those counts replace the whole-day counts before Mahek's
  `recommendLocation` ranks the locations (`withCurrentMeal`).
- **Shared meal rule:** the meal rule is the one the Menus page already used to
  pick its default tab. It moved into `lib/mealTime.ts`.

An independent review of #7–#9 found these. #10 fixes them:

- **Evening dead zone:** after 4 pm, Talley's "Lunch"-only restaurants were never
  recommended even though they were open. They now serve their lone menu all
  day (table above).
- **Wrong tab:** the card could count a match that sits on another tab. At
  University Towers, for example, the only lunch match was on "Gluten
  Friendly", but the link opened the empty Lunch tab. The link now passes
  `&meal=` with the served tab that has the most matches (`bestMenu`), and the
  Menus page opens it. The count and the tab come from the same menus, so they
  agree.
- **Unanswered location prompt:** the search waited forever. It now gives up on
  location after 6 seconds and ranks without it.
- **One failed request:** a single failed menu request failed the whole answer.
  That location now counts as no match, and the search fails only if every
  request fails.
- **No saved diet:** the card no longer calls every served item a "match".

## Files

New: `frontend/src/components/EatNow.tsx`, `frontend/src/lib/eatNow.ts`,
`frontend/src/lib/menuVisibility.ts`, `frontend/src/lib/mealTime.ts`,
`frontend/tests/eatNow.test.ts`, `frontend/tests/menuVisibility.test.ts`,
`frontend/tests/mealTime.test.ts`, and this doc.

Changed original files:

- `app/home/page.tsx`: shows the button.
- `lib/api.ts`: `locations` and `filterGroup` take an optional `at`.
- `app/menus/page.tsx`, `MenusBrowser.tsx` and `MenuView.tsx`: the
  "hide conflicts" switch became a three-way view (all, without conflicts,
  confirmed matches only), which `?matches=confirmed` can preset. The page
  also takes `?meal=<name>` to open that tab first. That parameter is passed
  down to the linked location only.
- `MenuView.tsx`: its default-tab rule now calls `lib/mealTime.ts`. The rule
  itself is unchanged.

## Tests

38 frontend tests:

- **`eatNow.test.ts` (5):**
  - only open locations with a match are recommended;
  - crowd level against distance;
  - no location access;
  - missing coordinates;
  - tie-breaking.
- **`menuVisibility.test.ts` (3):** the three menu views.
- **`mealTime.test.ts` (30):**
  - the meal boundaries, pinned to the Menus page's original 10:30 and 4:00 pm;
  - campus time, including daylight saving;
  - which menus are served now: meal, brunch, late night, the all-day
    allow-list, event menus, a "Lunch"-only place in the evening, and a café
    at dinner;
  - counting only served `fits`;
  - which tab the link opens: the most matches, ties, and no match;
  - that a location missing from the recount gets 0;
  - that lunch never recommends a dinner-only match.

Run with `npm test` in `proj_2/frontend`. CI runs it in the Typecheck
workflow.

## Known limits

- **The meal times are a rule of thumb.** NC State publishes no meal times,
  and each hall's hours vary. A late breakfast or early dinner can land on the
  neighbouring meal.
- **One recommendation, by design.** It gives a single answer, and the menu
  link shows every other matching dish.
- **It doesn't predict arrival before closing.** The card shows the closing
  time and the walking time side by side, and the student decides.
- **Crowd levels need reports.** Real reports are rare, so most locations show
  "no recent reports" and get the same middle penalty.
- **The recount costs one request per candidate location,** at most about 12 open
  locations, made in parallel when the button is pressed.

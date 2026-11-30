# Project 3 · M4: "What should I eat now?"

The original team's mission asks *"what can I eat right now, given my dietary
restrictions?"* Today's PackPlate still spreads that answer across several
pages: what's open, the menus, the crowd levels and the map. M4 answers it in
one tap. It picks one open dining location with dishes that fit your saved
diet, and then opens that location's menu showing only those dishes.

Built by Mahek (#7, #8). The current-meal fix and this doc were added by
tmddnrdl333 (#9). This is new Project 3 work after the tag `fork-point`.

## Try it

1. **My diet:** tick, for example, Vegetarian and Nuts, then save.
2. **Home:** press **What should I eat now?** Allow location access to get a
   walking estimate. Without it, the ranking still works, by crowd level.
3. The card shows:
   - the location
   - whether it's open, and when it closes
   - the walking time
   - the crowd level
   - how many items fit you on the **current meal's** menu
4. **View matching menu** opens that location's menu with **Confirmed matches
   only** selected, on the current meal's tab. Switch back to the full menu at
   any time.

## How it picks

All the ranking runs in the browser (`frontend/src/lib/eatNow.ts`). It uses
only API endpoints the original team already had, and no new backend code.

| Step | Rule | Built on |
|---|---|---|
| Open now | Only locations whose hours say open right now (`is_open === true`). Unknown hours don't count. | Original team's hours (`GET /locations?at=`) |
| Fits you | Only dishes the original filter marks **`fits`** for your saved profile. | Original team's filter |
| **Current meal** | Only dishes on the menu being served now. Before 10:30 is breakfast, before 4:00 pm is lunch, then dinner, in campus time. Weekend brunch counts for breakfast and lunch. All-day menus ("Daily", station menus) always count. | The Menus page's own default-tab rule, now shared in `lib/mealTime.ts` |
| Rank | Walking distance in meters plus a crowd penalty: not busy +0, moderate +160, no reports +240, crowded +480. Lower wins. Ties go to more matching dishes, then the lower location id. | M3 coordinates and distance, original team's crowd reports |
| No location access | Locations with a walking distance rank first. Without location access, all rank by crowd penalty alone. | |

Your location stays in the browser, because distance is computed on the
page. Your diet is sent with the request and never stored, as in the original
filter.

### The current-meal fix (#9)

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
  pick its default tab. It moved into `lib/mealTime.ts`, so the count and the
  tab that "View matching menu" opens can't disagree.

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
  confirmed matches only), which `?matches=confirmed` can preset.
- `MenuView.tsx`: its default-tab rule now calls `lib/mealTime.ts`. The rule
  itself is unchanged.

## Tests

28 frontend tests:

- **`eatNow.test.ts` (5):**
  - only open locations with a match are recommended;
  - crowd level against distance;
  - no location access;
  - missing coordinates;
  - tie-breaking.
- **`menuVisibility.test.ts` (3):** the three menu views.
- **`mealTime.test.ts` (20):**
  - the meal boundaries, which match the Menus page's original 10:30 and 4:00 pm;
  - campus time, including daylight saving;
  - which menus count as served now: timed, brunch, late night, all-day;
  - counting only current-meal `fits`;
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

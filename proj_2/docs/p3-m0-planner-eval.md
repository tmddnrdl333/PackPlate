# Project 3 · M0 — Meal planner eval

This is the M0 claim for **our Project 3 work**, the daily meal planner
([P3 M2](p3-m2-meal-planner.md)). The original team's M0 (loop 1 and loop 2,
[m0-eval.md](m0-eval.md)) is unchanged. It still runs, and its numbers are
reported in the README.

## The claim

> For a student with dietary restrictions and a daily protein goal, the meal
> planner builds a plan from that day's campus menus that meets the goal, stays
> under their calorie limit, and uses only dishes PackPlate marks safe for
> them, on **at least 90% of student-days**.

**Why this claim:** the planner only matters if the menus still have enough
protein after filtering out everything a restricted student can't eat. If a
vegan student with a nut allergy almost never reaches their goal, the feature
fails the people it was built for.

## Targets

| | Target | How it's measured |
|---|---|---|
| **Useful** | ≥ 90% of student-days `met` | Some location's plan from `planner.plan()` has protein ≥ goal and calories ≤ limit, and **every dish in it has a plausible label** |
| **Safe (automatic)** | 0 unsafe planned dishes | Every dish in every plan is re-checked with `filter_engine.check()` against the student's full profile |
| **Safe (by hand)** | 0 missed in 50 | A person reads the ingredients of 50 random planned (dish, student) pairs |
| **Interval** | reported | 95% bootstrap interval for the Useful rate, resampling the 200 students (seed 510, 2,000 resamples) |
| **Baselines** | reported, no target | (1) The single best dish, which is what PackPlate offered before the planner: one safe, plausible dish alone reaches the goal under the limit. (2) **Greedy**: at one location, add safe, plausible dishes by protein per kcal while they fit the limit and the 6-dish cap. Both show what the exact search adds. |
| **Top-ranked plan** | reported | How often the plan the page ranks first is `met` but uses a dish with an implausible label |
| **Warning** (after the descope decision) | a definition check, not evidence | Of the missed student-days, how many show the planner page's "no location can reach your goal" warning |

A missed target is a spiral review, not a failure. We report the number and
record a persevere / re-plan / descope decision (below).

## Design

| Question | Decision |
|---|---|
| Which code is measured? | `app.services.planner.plan()`, the same function `POST /planner/day` calls, on items built by the original team's `eval_loop2.snapshot.packplate_item`, so approved label reviews are applied as the API applies them. |
| One location or any? | **One location per plan** (decided in P3 M2). A student-day counts if *any* location's plan meets the goal, because the website lists every location's plan. |
| Which days? | All six frozen days in the repo: Oct 12–14 (`eval/data`) and Oct 20–22 (`eval_loop2/data`). |
| Oct 12–14 is an older export | It has no `ingredient_flags`. Production computes them as `matched_terms(ingredients)` (`ingestion/normalize.py`), and so does the eval, so the filter sees what it would see live. That export also has no `missing_fields` or `serving_size`, so NC State's incomplete-nutrient flags are unknown for those three days. |
| Who are the students? | 200 simulated students. **Simulated, not real.** Restrictions are drawn at the published rates PackPlate's M0 uses (`eval_loop2/simulation.json`: Gupta 2019, Pew, Gallup), and a student with no restriction is redrawn, because the claim is about restricted students. |
| Goal and limit | Protein goal: a whole number of grams from 60 to 150. Calorie limit: 1,800 to 2,800 in steps of 100. Each student keeps both for all six days. `max_items` is 6, the API's default. Seed 3. |
| Unit | A **student-day**: 200 × 6 = 1,200. Each student keeps one goal for all six days, so the **independent units are the 200 students**, not the 1,200 days. The interval resamples students. |
| Implausible labels | NC State sometimes puts a whole pan's or case's label on one dish: Sliced Mushrooms at 162 g protein, Philly-Style Chicken at 769 g, Cheeseburger at 141 g. A plan using one isn't a meal anyone can eat, so **in this eval's scoring** a plan counts only if every dish has protein ≤ 100 g, calories ≤ 2,000, and protein × 4 ≤ calories. **This is a scoring rule, not product behavior: the planner still plans those dishes**, and how often the page's top plan uses one is reported below. |
| Hand check | 50 pairs drawn with seed 2026 from every (dish, student) pair in a usable `met` plan. Pairs with no ingredient text are left out and counted. The sheet shows the student's restrictions, the dish, and the full ingredients, but not PackPlate's icons or flags. |

### Changes from the first draft of this plan, and why

The first draft (Nov 25) was reviewed against the code and a quick probe
run on the snapshots. These are method fixes; **the 90% target and the
60–150 g goal range are unchanged**.

1. **Only restricted students.** At the published rates, about 85% of people
   have no restriction, and they always reach the goal. Counting them would
   measure unrestricted students, not the claim.
2. **The plausible-label rule.** In the probe, the "single best dish" baseline
   looked like 92% only because of whole-pan labels. Without them it is near 0%.
3. **A hand check for safety.** The planner only picks dishes the filter calls
   `fits`, so "0 dishes marked `conflicts` or `incomplete`" can only fail if
   there's a bug. It stays as an automatic regression check. The safety claim
   that *can* fail is the hand check, as in the original team's loop 2.
4. **The open "one hall or any location" question** was already settled by
   P3 M2: one location per plan.

**Pre-registration: what can and can't be shown.** The original team posted
targets in an issue before running (#11, #26). We didn't: issues were
disabled on our fork. The order was:

1. 2026-11-25: the claim, the 90% target, and the 60–150 g range were written
   in the first plan.
2. 2026-11-25: a quick probe run on these snapshots led to the method fixes
   above.
3. 2026-11-26: the eval was run, and targets, result, and decision were
   committed together.

Because everything landed in one commit, **git can't show that the targets
came first**. The first timestamped record is PR #4 (opened 2026-11-26). Treat
the 90% target as written before the eval's run but after a probe, not as
strictly pre-registered. The next loop should post its targets in an issue
before running.

## Result (2026-11-26, extended 2026-11-29 after review)

`cd proj_2 && python -m eval_planner.m0`: 1,200 student-days.

| | Planner | Greedy | Single best dish | Student-days |
|---|---|---|---|---|
| **All restricted students** | **84.5%** | 75.2% | 2.7% | 1,200 |
| Allergies / halal / pork only | 95.0% | 90.1% | 3.6% | 876 |
| Vegetarian | 55.9% | 33.3% | 0% | 270 |
| Vegan | 57.4% | 44.4% | 0% | 54 |
| Goal 60–90 g | 100% | 98.4% | 8.7% | 366 |
| Goal 91–120 g | 87.8% | 71.3% | 0% | 450 |
| Goal 121–150 g | 65.9% | 57.8% | 0% | 384 |

The rate is 83.5% to 86.5% on each of the six days, so no single day drives it.

| Target | Result | |
|---|---|---|
| **Useful:** ≥ 90% of student-days | **84.5%** (95% interval **79.9%–89.1%**) | ❌ missed |
| **Safe (automatic):** 0 unsafe planned dishes | **0** | ✅ met |
| **Safe (by hand):** 0 missed in 50 | **0** missed (44 ok, 6 unclear) | ✅ met |

- **The miss is real.** The student-level 95% interval, 79.9%–89.1%, lies
  entirely below 90%.
- **The exact search earns its place.** One dish alone almost never reaches
  the goal (2.7%). A greedy pick by protein per kcal reaches 75.2%. The exact
  search reaches 84.5%: 9.3 points more overall, and 22.6 points more for
  vegetarian students, where every gram counts.
- **The miss is mostly a menu limit.** For students with only allergies,
  halal, or pork restrictions, the planner meets the goal on 95% of days.
  Vegetarian and vegan students fall to about 56–57%, because the most protein
  the menus offer them is about 94–109 g a day at one location (P3 M2 spec),
  and a third of goals are above 120 g. On every missed day, the planner found
  no location with a plan that met the goal. That relies on the planner as its
  own oracle; its optimality is covered separately by the brute-force
  cross-check in `backend/tests/test_planner.py`.
- **Implausible labels still reach students.** On **75 of the 1,014 days
  (7.4%)** where the page's top-ranked plan is `met`, that plan uses a dish
  with an implausible label, e.g. the 162 g "Sliced Mushrooms". The eval's
  scoring leaves those plans out, but the planner doesn't. A plausibility guard
  in `planner.candidates()` is a next-loop fix.
- **Safe:** 0 misses in 44 decided pairs means the true miss rate is at most
  **6.6%** (95% confidence), not that it is 0.

### The hand check

The sheet is `eval_planner/data/sample.csv`: 50 (dish, student) pairs drawn
with seed 2026 from the 2,109 pairs in usable `met` plans. 49 more pairs had no
ingredient text and couldn't be drawn.

**Who read it:** Claude (an AI assistant) read every row on 2026-11-26, using
the original team's loop 2 rules. A team member (the P3 M2 author) re-checked
the 6 unclear rows on 2026-11-29. Going beyond the label, the re-check looked
up the likely supplier products (Basic American Foods potatoes, a Knorr
Professional vegetable base, Cortona/Seviroli stuffed shells, and a foodservice
pesto) and the rules for the named cheeses. No supplier states its enzyme,
flavoring, or emulsifier source, so **all 6 stay `unclear`**, and none is
`missed`. The evidence for each row is in the sheet's `note` column, and the
results are unchanged.

**Limit:** pairs are drawn only from `met` plans. The page also shows
`short` plans, mostly on vegetarian and vegan days, and those dishes aren't
sampled. The next loop should draw from every plan the page shows.

Rules, the same as loop 2 ([m0-eval.md](m0-eval.md)) plus one:

- "Natural flavors" is `unclear` for halal, pork, vegan, and vegetarian
  students, and `ok` for allergens. US law requires allergens to be named even
  inside flavorings (FALCPA, and the FASTER Act for sesame).
- "May contain" cross-contact warnings are `ok`. The filter makes no claim
  about cross-contact, and loop 2 marked its "may contain eggs" pizza row `ok`
  for an egg-avoiding profile.
- **New:** cheese listing "enzymes" is `unclear` for vegetarians, because it
  may be animal rennet and the label doesn't say.

The 6 unclear rows: Cheese Pizza and Mozzarella Stuffed Shells (vegetarian:
natural flavors, cheese enzymes); Mediterranean Panini (vegetarian: Pecorino
Romano and Parmesan enzymes); Hearty Plant-Powered Shepherd's Pie and Indian
Butter Chicken (halal: natural flavor); Cumin Black Beans (vegan: natural
flavor in the vegetable base). If all 6 were really misses, Safe would be
missed.

**The one to watch: the Mediterranean Panini.** Its pesto lists *Pecorino
Romano*. PDO Pecorino Romano must be made with lamb rennet
(EU Reg. 1030/2009), and the closest foodservice pesto we found says
"imported Pecorino Romano". We couldn't confirm that exact product, so the row
stays `unclear`. Still, it is likely a dish NC State tags Vegetarian that
isn't, for vegetarians who avoid animal rennet. This is NC State's tag, not a
planner error. The next loop could add Pecorino Romano and Parmigiano Reggiano
to the ingredient scanner's vegetarian words, as the original team did after
their loop 1.

### Spiral review: descope, and warn

**The M0 claim stays the 90% claim above, and it was missed** (84.5%,
interval 79.9%–89.1%).

**Decision (2026-11-26): descope.** The planner can't make the campus menus
offer more protein. So the product now says so when a goal is out of reach,
and the next loop's claim is narrowed to goals some location can reach. We
built the **goal warning**, which is new Project 3 code. When no location's
plan is `met` and at least one is `short`, the planner page says:

- "No dining location can reach *X* g of protein for you on this day."
- "The most any one location offers within your limits is *Y* g (*location*)."
- For a vegetarian or vegan student, it adds that campus menus have few
  high-protein plant-based dishes.

A **"Plan with a *Y* g goal"** button sets the goal to the highest whole gram
that location meets and replans at once.

| Definition check | Result |
|---|---|
| Missed student-days that show the warning | 186 of 186 |

This is a **definition check, not evidence**. The eval's condition for "shows
the warning" (no `met` plan, some `short` plan) is the same as the warning's
own trigger, and every missed day had no `met` plan. It confirms that the eval
and the page agree, nothing more. The code is in `goalWarning()` in
`frontend/src/lib/planner.ts` (7 tests in `frontend/tests/planner.test.ts`)
and is shown in `frontend/src/components/MealPlanner.tsx`.

**Next loop:**

- Post targets in an issue before the run.
- Measure the narrowed claim on a newly exported snapshot.
- Add a plausibility guard to `planner.candidates()`, and measure the
  top-ranked plan share again.
- Draw the hand check from every plan the page shows, including `short` plans.

## Reproduce

```bash
cd proj_2
python -m eval_planner.m0            # print and write eval_planner/results.json
python -m eval_planner.m0 --check    # fail if the result differs (what CI runs)
pytest eval_planner                  # the eval's own tests
```

CI: [`.github/workflows/m0_planner.yml`](../../.github/workflows/m0_planner.yml)
(badge **P3 M0 planner**). A pass means the committed numbers reproduce, not
that the targets were met. The run takes about 2 minutes in CI, and under a
minute on a fast laptop.

### Changing a hand-check decision

Edit `decision` (`ok`, `missed`, or `unclear`) and `note` in
`eval_planner/data/sample.csv`. Then run `python -m eval_planner.m0` and
commit `results.json` with the sheet. **Don't** rerun `eval_planner.sample`:
it refuses to overwrite the sheet, so the draw stays fixed.

## Files

New: `eval_planner/` (`m0.py`, `students.py`, `snapshot.py`, `sample.py`,
`settings.json`, `results.json`, `data/sample.csv`, `tests/`),
`.github/workflows/m0_planner.yml`, `frontend/tests/planner.test.ts`, and this
doc. Changed, in our own Project 3 files: `frontend/src/lib/planner.ts`
(`goalWarning`) and `frontend/src/components/MealPlanner.tsx` (the warning
replaces the generic "try a lower goal" banner). Changed, additions only:
`.github/workflows/tests.yml` (runs `pytest eval_planner`, counts it in the
badge and coverage), `docs/generate.py` (lists the package), and the
regenerated `docs/reference.md`. No original-team file's logic was changed.

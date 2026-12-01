# 🐺 PackPlate 🍽️

<!-- Badges report this fork's main branch (Project 3). -->
[![Tests](https://github.com/tmddnrdl333/PackPlate/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/tmddnrdl333/PackPlate/actions/workflows/tests.yml?query=branch%3Amain)
[![Ruff](https://github.com/tmddnrdl333/PackPlate/actions/workflows/ruff.yml/badge.svg?branch=main)](https://github.com/tmddnrdl333/PackPlate/actions/workflows/ruff.yml?query=branch%3Amain)
[![Black](https://github.com/tmddnrdl333/PackPlate/actions/workflows/black.yml/badge.svg?branch=main)](https://github.com/tmddnrdl333/PackPlate/actions/workflows/black.yml?query=branch%3Amain)
[![Prettier](https://github.com/tmddnrdl333/PackPlate/actions/workflows/prettier.yml/badge.svg?branch=main)](https://github.com/tmddnrdl333/PackPlate/actions/workflows/prettier.yml?query=branch%3Amain)
[![ESLint](https://github.com/tmddnrdl333/PackPlate/actions/workflows/eslint.yml/badge.svg?branch=main)](https://github.com/tmddnrdl333/PackPlate/actions/workflows/eslint.yml?query=branch%3Amain)
[![Typecheck](https://github.com/tmddnrdl333/PackPlate/actions/workflows/typecheck.yml/badge.svg?branch=main)](https://github.com/tmddnrdl333/PackPlate/actions/workflows/typecheck.yml?query=branch%3Amain)
[![P3 M0 planner](https://github.com/tmddnrdl333/PackPlate/actions/workflows/m0_planner.yml/badge.svg?branch=main)](https://github.com/tmddnrdl333/PackPlate/actions/workflows/m0_planner.yml?query=branch%3Amain)
[![M0 loop 1](https://github.com/tmddnrdl333/PackPlate/actions/workflows/m0.yml/badge.svg?branch=main)](https://github.com/tmddnrdl333/PackPlate/actions/workflows/m0.yml?query=branch%3Amain)
[![M0 loop 2](https://github.com/tmddnrdl333/PackPlate/actions/workflows/m0_loop2.yml/badge.svg?branch=main)](https://github.com/tmddnrdl333/PackPlate/actions/workflows/m0_loop2.yml?query=branch%3Amain)
[![DOI (Project 2)](https://zenodo.org/badge/DOI/10.5281/zenodo.23521650.svg)](https://doi.org/10.5281/zenodo.23521650)





**▶ [Watch the 30-second teaser](https://drive.google.com/file/d/1KveMD1-9wYDKfMTeRMpTt3uJH9ZDIaPU/view?usp=sharing)**






A website that helps NC State students decide where to eat on campus. It puts
dining hours, menus, and nutrition from every campus dining location in one
place and filters the menus by allergies, diets (vegetarian, vegan, halal),
and nutrition goals. On top of that, students can now **plan a day's meals to
a protein goal**, **join a group from their own phones** to find where
everyone can eat, **see every location on a campus map** sorted by walking
distance, and ask **"What should I eat now?"** for a one-tap answer.

<!-- Project 3 feature walk-through (2-5 min): link goes here. -->

## 🧩 Project 3: what we added

This fork extends [morgansimon425/PackPlate](https://github.com/morgansimon425/PackPlate)
(the original team's Project 2). Everything after the tag
[`fork-point`](https://github.com/tmddnrdl333/PackPlate/releases/tag/fork-point)
is ours: **[see the whole delta](https://github.com/tmddnrdl333/PackPlate/compare/fork-point...main)**.

| | What students can do now | Try it | Details |
|---|---|---|---|
| **M0** | Planner eval: does the planner reach a restricted student's protein goal on ≥ 90% of days? (84.5%, missed; descoped with an in-app goal warning) | `python -m eval_planner.m0` | [p3-m0-planner-eval.md](proj_2/docs/p3-m0-planner-eval.md) |
| **M1** | **Shared group sessions:** start a group, share a link, and each friend adds their own restrictions from their own phone. Results refresh live. | **Eat as a group** → Start a group | [p3-m1-group-sessions.md](proj_2/docs/p3-m1-group-sessions.md) |
| **M2** | **Daily meal planner:** pick dishes from one location that reach a protein goal under a calorie limit, using only dishes that fit the student's diet | **Plan my day** | [p3-m2-meal-planner.md](proj_2/docs/p3-m2-meal-planner.md) |
| **M3** | **Campus map and walking distance:** every location on a map, and group and planner results sorted by walking time | **Campus map** | [p3-m3-campus-map.md](proj_2/docs/p3-m3-campus-map.md) |
| **M4** | **"What should I eat now?":** one tap picks an open location with dishes that fit you on the current meal, ranked by walking distance and crowd, then opens its menu with only your matches | **Home** → What should I eat now? | [p3-m4-eat-now.md](proj_2/docs/p3-m4-eat-now.md) |

**How we built on their code:**

- **Safety:** every new feature asks the original filter (`fits` /
  `conflicts` / `incomplete`) instead of re-deciding safety.
- **Original logic untouched:** M1 calls their group matcher unchanged, and
  a test compares its results with the original endpoint.
- **Separated delta:** new work lives in new files. Original files only got
  small, listed changes: router registration, nav links, new DB models,
  coordinates in the location responses, two exports for reuse, a menu view
  option, and a test fixture reset. Each milestone's doc lists them.

**Old and new tests:**

- **Old:** all **317** of the original team's tests still pass (backend 84,
  ingestion 85, evals 148).
- **New:** **502** tests:

  | Milestone | New tests |
  |---|---|
  | M0 | 54 eval + 7 frontend |
  | M1 | 176 backend + 69 frontend |
  | M2 | 106 backend |
  | M3 | 2 backend + 50 frontend |
  | M4 | 38 frontend |

  Full suites: 655 Python and 164 frontend tests, run in CI on every push.

**Run it:** follow [INSTALL.md](INSTALL.md), then run
`alembic -c db/alembic.ini upgrade head` from `proj_2/`. Project 3 adds
migrations `0005` (coordinates) and `0006` (group sessions).

## 🎯 M0 evals

### Project 3 M0: the meal planner

Our Project 3 work added a daily meal planner
([P3 M2](proj_2/docs/p3-m2-meal-planner.md)). It combines dishes at one
location to reach a student's protein goal under their calorie limit. Its M0
tests whether that still works once a student's restrictions remove dishes.

**The claim:** for a student with dietary restrictions and a daily protein
goal (60–150 g), the planner builds a plan from that day's campus menus that
meets the goal, stays under their calorie limit, and uses only dishes PackPlate
marks safe for them, on **at least 90% of student-days**.

| Target | Result | |
|---|---|---|
| **Useful:** ≥ 90% of student-days met | **84.5%** of 1,200 (95% interval 79.9%–89.1%) | ❌ missed |
| **Safe:** 0 planned dishes the filter doesn't call `fits` | **0** | ✅ met |
| **Safe:** 0 missed when the ingredients of 50 random planned dishes are read | **0** missed (44 ok, 6 unclear) | ✅ met |
| *Baseline: greedy, highest protein per kcal first* | *75.2%* | |
| *Baseline: the single best dish (PackPlate before the planner)* | *2.7%* | |

- **The miss is real:** the 95% interval comes from resampling the 200
  students, the independent units, and it lies entirely below 90%. The exact
  search beats a greedy pick by 9.3 points overall, and by 22.6 for vegetarian
  students.
- **Where it misses:** students with only allergies, halal, or pork
  restrictions reach their goal on **95%** of days. Vegetarian and vegan
  students reach it on only **56–57%**, because no single location's menu
  offers them more than about 94–109 g of protein a day. This is mostly a
  menu limit.
- **Spiral review: descope, and warn.** The 90% claim stays this loop's M0
  result, missed. When no location can reach the goal, the planner page now
  says so, names the most protein one location offers, and has a button to
  plan with that goal instead. The warning is new Project 3 code. The next
  loop's claim is narrowed to goals some location can reach.
- **Safe, hand check:** 0 misses in 44 decided rows means the true miss rate
  is at most 6.6% (95% confidence), not that it's 0. It was read by Claude
  (AI) with the original team's loop 2 rules, then **re-checked by a team
  member** (2026-11-29). The re-check also looked up the suppliers' product
  and spec information for the 6 unclear rows. None could be settled, so all
  6 stay unclear. One (a pesto with Pecorino Romano, which PDO rules make
  with lamb rennet) is likely not vegetarian. It samples dishes from `met`
  plans only.
- **Students:** 200 simulated students, **not real ones**. Each has at least
  one restriction, drawn at the same published rates as the loop 1 and loop 2
  evals below. Each student keeps one goal and calorie limit for six days.
- **Data:** both frozen snapshots already in the repo, Oct 12–14 and
  Oct 20–22, 2026. The eval calls the same `planner.plan()` function the API
  uses.
- **Impossible labels:** in the eval's scoring, a plan that uses a label one
  serving can't have (e.g. "Sliced Mushrooms" with 162 g protein, from a
  whole-pan label) doesn't count as met. **That is an eval rule, not
  something the product does.** The planner still plans those dishes, and on
  7.4% of the days its top-ranked plan meets the goal, that plan uses one. A
  guard in the planner is planned for the next loop.
- **Reproduce:** `cd proj_2 && python -m eval_planner.m0`, in about 2 minutes. The
  **P3 M0 planner** badge means the committed numbers reproduce, not that the
  targets were met.
- **Details:** [the plan, the result, the hand check, and the decision](proj_2/docs/p3-m0-planner-eval.md),
  [the result file](proj_2/eval_planner/results.json).

### Inherited from Project 2 (still runs)

The original team's M0 is unchanged. Both loops still run on this fork and
reproduce their committed numbers after our Project 3 changes (rechecked
2026-11-26 with `--check`). **Loop 2 measures today's PackPlate and meets both
of its targets.** Loop 1's missed Safe target is the historical result that led
to the loop 2 fixes.

#### Loop 1

**The claim**, posted in [issue #11](https://github.com/morgansimon425/PackPlate/issues/11)
before the first run: a group of friends with different diets can find
somewhere on campus where everyone can eat, using NC State's own data, without
PackPlate ever telling someone a dish is safe when it isn't.

| Target | Result | |
|---|---|---|
| **Safe:** 0 confirmed false fits | **6** in 7,926 "fits" answers checked | ❌ missed |
| **Useful:** at least 80% of simulated groups answered | **100%** of 1,000 groups | ✅ met |

- **Safe:** every "fits" answer's ingredient list was scanned, and a person
  read every flag. The 6 real ones come from NC State's own data missing an
  allergen icon, e.g. cooked chicken fat in a soup tagged Vegetarian, and whey
  in a pancake with no dairy icon. NetNutrition's own icon-only filter makes
  the same 6 mistakes.
- **Useful:** simulated groups of 2–5 people, with restriction rates from
  published studies. These are **simulated users, not real ones**.
- **Data:** a frozen snapshot of Oct 12–14, 2026, committed to the repo.
- **Reproduce:** `cd proj_2 && python -m eval.m0`. The **M0 loop 1** badge
  means the committed numbers reproduce, not that the targets were met.
- **Details:** [the plan](proj_2/docs/m0-eval.md),
  [the result](proj_2/eval/results.json), and the review decision in
  [issue #11](https://github.com/morgansimon425/PackPlate/issues/11).

#### Loop 2: after the fixes

Loop 1 showed that NC State's icons leave allergens out, so PackPlate now reads
the ingredient lists itself and flags what the icons miss
([#17](https://github.com/morgansimon425/PackPlate/pull/17), tuned in
[#20](https://github.com/morgansimon425/PackPlate/pull/20)), lets the team
correct a dish's tags by hand
([#19](https://github.com/morgansimon425/PackPlate/pull/19)), and warns on the
menu that labels can be wrong
([#23](https://github.com/morgansimon425/PackPlate/pull/23)). Loop 2 re-tests
today's PackPlate on new days, with targets posted in
[issue #26](https://github.com/morgansimon425/PackPlate/issues/26) before the
run. Because the new scanner was built from loop 1's word list, loop 2 doesn't
use a word list: a person read the ingredients of 50 random "fits" answers.

| Target | Result | |
|---|---|---|
| **Safe:** 0 missed in 50 random "fits" answers | **0** missed (45 ok, 5 unclear) | ✅ met |
| **Useful:** at least 80% of simulated groups answered | **90.2%** of 1,000 groups | ✅ met |

- **Safe:** 0 misses in 45 decided answers means the true miss rate is at most
  6.4% (95% confidence), not that it's 0. The 5 unclear answers list "natural
  flavors" for a pork, halal, vegan, or vegetarian profile, where the label
  can't tell.
- **Useful:** lower than loop 1's 100%. The days and the filter both changed,
  so the eval can't say how much of the drop each one caused.
- **Data:** a frozen snapshot of Oct 20–22, 2026, committed to the repo.
- **Reproduce:** `cd proj_2 && python -m eval_loop2.m0`. It has its own
  **M0 loop 2** badge and shares no code with loop 1.
- **Details:** [the plan and limits](proj_2/docs/m0-eval.md#loop-2-after-the-fixes)
  and [the result](proj_2/eval_loop2/results.json).

## 📚 Documentation

| | |
|---|---|
| [Why PackPlate](proj_2/docs/why.md) | The problem, who it's for, and the evidence that it works |
| [How to use it](proj_2/docs/how.md) | Worked examples: the website, the API, and common developer tasks |
| [Project 3 docs](proj_2/docs/) | `p3-m0` … `p3-m4`: what each Project 3 milestone adds, how to try it, and its tests |
| [Code reference](proj_2/docs/reference.md) | Every module, class, and function, generated from the code |
| [HTTP API](proj_2/docs/api.md) | Every endpoint and data model, generated from the API |
| [Install](INSTALL.md) | Getting PackPlate running on your machine |
| [Contributing](CONTRIBUTING.md) | Setup, tests, checkers, and how to make changes safely |
| [Code of conduct](CODE-OF-CONDUCT.md) · [License](LICENSE.md) · [Third-party libraries](THIRD_PARTY_LIBRARIES.md) | |

## 📁 Structure

```
proj_1b/    Project 1b — requirements
proj_2/     Project 2 — implementation (Next.js + FastAPI + Postgres),
            extended in Project 3 (see "Project 3: what we added")
```

## 🎓 Course

CSC 510 Software Engineering, NC State University, Fall 2026.
Course repository: https://github.com/txt/se26f

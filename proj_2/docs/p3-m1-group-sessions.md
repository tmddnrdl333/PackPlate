# Project 3 · M1: Shared group sessions

PackPlate's **Eat as a Group** page had one person type in everyone's diets.
M1 lets each person join from their own phone: one person starts a group and
shares a link, everyone adds their own restrictions, and the "where can
everyone eat" results update as people join.

## Try it

Run the backend and frontend using the [local setup guide](../../INSTALL.md),
and apply the latest migration from `proj_2` first:

```sh
alembic -c db/alembic.ini upgrade head
```

Open **Eat as a Group** (`/group`) and use **Start a group**, or type a
friend's code under **Have a code?**.

## Demo (two windows)

1. In a normal window, open `/group` and select **Start a group**. The page
   opens `/group/<code>`.
2. Enter the nickname **Kevin**, leave the restrictions empty, and select
   **Join this group**. The panel now says "You're in as Kevin".
3. Select **Copy link**, open a private window, and paste the link.
4. In the private window, join as **Sam** with no restrictions. Both windows
   list Kevin and Sam within about 5 seconds.
5. In Sam's window, select **Edit my restrictions**, tick **Vegan**, and
   select **Save my restrictions**.
6. In Kevin's window, within about 5 seconds, Sam's entry reads "Vegan" and
   locations without a dish tagged vegan move to **Not everyone can eat here**.

Optional: select **Sort by walking distance** (M3) to order both result
lists by walking time. Reloading Kevin's window keeps him in the group instead
of asking him to join again.

## How it works

| Topic | Decision |
|---|---|
| Matching | `GET /group-sessions/{code}` calls PackPlate's own `filter_group` (`api/filters.py`) with every member's profile, nickname as the name. Their matching logic is unchanged, and a test compares the results with the real `POST /filters/group`. |
| Codes | 6 characters with no look-alikes (no 0/O or 1/I/L), case-insensitive. A clash on create draws a new code. |
| Expiry | 24 hours after creation, checked on every request. An expired or unknown code returns 404. There is no cleanup job: creating a group first deletes every expired group and its members. |
| Cap | 10 members, PackPlate's `MAX_PROFILES`. Joining locks the session row, so two people joining at once can't both take the last place. |
| Rate limits | Per client address. Creating: one new group every 5 seconds (`GROUP_CREATE_COOLDOWN_SECONDS`), with PackPlate's crowd `Throttle`. Looking up a code (view, join, or update): a budget of 5 lookups that answer 404 per 60 seconds (`GROUP_LOOKUP_MISS_BUDGET`, `GROUP_LOOKUP_MISS_WINDOW_SECONDS`), so a few typos on shared Wi-Fi are fine but guessing is slow. Once the budget is used, every lookup from that address answers 429 until the window ends, checked before the database, so real and made-up codes get the same answer. Members are exempt: a valid member token for that group (a request header on polls, the body on updates) is never limited, so polling keeps working. Over a limit: 429 "Too many attempts. Try again in N seconds." with `Retry-After`. Settings that aren't a finite number of at least 0 (or, for the budget, a whole number) fall back to these defaults. |
| Nicknames | Unique per group, ignoring case and leading or trailing spaces, which are trimmed: " sam " matches "Sam", but "Sam K" and "SamK" are different. A duplicate returns 409 "That nickname is taken." |
| Editing | No accounts. Joining returns a member token, kept with the member id in the browser's localStorage under the group code. Only that token can change that member's restrictions (403 otherwise). Each save sends the full form and replaces all restrictions. |
| Validation | Restrictions are PackPlate's filter `Profile`, so unknown allergens, diets, or fields are rejected (422) before anything is saved. |
| Refreshing | The page polls every 5 seconds while the tab is visible, refreshes when it becomes visible again, and stops after a 404. No websockets. Right after joining, the panel says "Joined, updating…" until a refresh lists you, so the join form can't come back for a second click. |

Endpoints: `POST /group-sessions`, `POST /group-sessions/{code}/members`,
`POST /group-sessions/{code}/members/{member_id}/restrictions`, and
`GET /group-sessions/{code}`. Full schemas are in [api.md](api.md).

## Privacy

The database stores only each member's nickname, restrictions, and a sha256
hash of their token. The token itself stays in that person's browser, and is
sent only in a request body (updates) or the `X-Group-Member-Token` header
(polls), never in a URL. Anyone
with the code sees the group's nicknames and restrictions until it expires.
Responses never include tokens or their hashes, apart from your own token,
once, when you join.

## The original group builder

The original builder on `/group` still works on its own, unchanged: one
person can still enter several people's diets and select **Find a match**.
The new **Start a group** panel sits above it.

## Tests

| | New tests | Files |
|---|---|---|
| Backend | 176 | `backend/tests/test_group_session_tables.py`, `test_group_sessions_service.py`, `test_group_sessions_api.py`, `test_group_sessions_update.py`, `test_group_sessions_results.py`, `test_group_sessions_limits.py`, `test_group_sessions_cleanup.py`, `test_group_sessions_errors.py`, `test_group_sessions_env.py` |
| Frontend | 69 | `frontend/tests/groupSessions.test.ts`, `groupSessionApi.test.ts` |

They cover the migration matching the models, create and join, 24-hour expiry
and deleting expired groups, the 10-member cap (including 20 simultaneous
joins), duplicate nicknames, wrong tokens, validation, rate limits (including
a real code guessed during a block, and members' polls getting through it),
reading the limit settings, which database errors become a 409, results
matching `POST /filters/group`, the join flow and "Joined, updating…",
membership storage, sending the member token on polls, polling rules, and the
distance sort. These counts include both review follow-ups (102 backend and 53
frontend at first merge). The full suites, with M2 through M4 also merged: 655
Python and 164 frontend tests.

## Known limits

Not fixed for now:

- **Polling reruns the group filter.** Every poll from every member runs
  `filter_group` again, every 5 seconds. A short cache per group, cleared when
  restrictions or menus change, would cut that.
- **Case-insensitive nicknames are checked by the app.** The database's unique
  index is case-sensitive; "Sam" and "sam" are kept apart by a check in the
  app while the session row is locked. A unique index on the lowercased
  nickname would let the database enforce it.
- **Member ids are global.** They count up across all groups, so they hint at
  how many people have joined overall. Tokens still protect every edit.
- **Rate limits see the server's view of the client address.** Behind a proxy
  or load balancer, every user would share one address and one limit.
- **Docker Desktop does the same.** Its port mapping makes the API container
  see one gateway address for every request, so when the API runs in Docker
  Desktop all users share one limit, as behind a proxy.
- **Rate limits live in memory.** They reset on restart and aren't shared
  across several server processes, the same as PackPlate's crowd throttle.
  Requests checked at the same moment can each pass, so a burst can go a miss
  or two over the budget.
- **The code-clash retry on create catches any database integrity error.** It
  retries up to 5 times and then answers 503. It should retry only on a
  clash with an existing code.

## Original files changed

Everything else is in new files. These original files have small edits:

| File | Change |
|---|---|
| `proj_2/db/models.py` | Added the `GroupSession` and `GroupMember` models; the module docstring lists the new tables. |
| `proj_2/backend/tests/conftest.py` | The `client` fixture gives every test fresh group-session rate limits, turned off unless a test turns them on (3 lines added, none removed). |
| `proj_2/backend/app/main.py` | Imported and registered the group sessions router (2 lines). |
| `proj_2/frontend/src/app/group/page.tsx` | Added the `StartGroup` panel above `GroupBuilder` (4 lines added, none removed). |
| `proj_2/frontend/src/lib/api.ts` | Exported `request()` so the group client reuses it, and let it take extra headers for the member token (one optional argument). |
| `proj_2/frontend/src/components/GroupBuilder.tsx` | Exported `ResultCard` so the session page reuses it. |

`docs/api.md` and `docs/reference.md` are generated by `docs/generate.py` and
were regenerated for the new code.

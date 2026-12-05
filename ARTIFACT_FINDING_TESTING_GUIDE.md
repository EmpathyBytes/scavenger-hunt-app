# Testing Guide: Artifact Finding in Expo

This guide shows how to test the "find an artifact" gameplay without walking to
the real artifacts around campus. You flip a switch in the code that places
**test artifacts around your current location**, create a game with them, and
then find them with the magnifying-glass button on the map.

The switches add nothing to the app's screens. Test artifacts only appear as
extra `[TEST]` entries in the artifact list on the Create Game screen, and only
while their switch is on.

---

## Contents

1. [Quick start](#1-quick-start)
2. [How test artifacts work](#2-how-test-artifacts-work)
3. [Choosing and writing presets](#3-choosing-and-writing-presets)
4. [What to test](#4-what-to-test)
5. [Cleaning up (required)](#5-cleaning-up-required)
6. [Before you commit](#6-before-you-commit)
7. [Questions and answers](#7-questions-and-answers)

---

## 1. Quick start

1. **Turn on test artifacts.** At the top of `screens/CreateGameScreen.js`,
   in the `DEV TESTING SWITCHES` section, set:
   ```js
   const DEV_TEST_ARTIFACTS = true;
   ```
2. **Pick your presets.** Just below, in `DEV_TEST_PRESETS`, set `on: true` for
   the presets you want. See [section 3](#3-choosing-and-writing-presets).
3. **Stand where you want to test**, then start the app in Expo Go.
4. **Create a game.**
   1. Go to Create Game. Allow location access if asked. (The map also asks
      when it opens. Once allowed, the app keeps your location up to date
      from launch, so it's ready when needed.)
   2. The `[TEST]` artifacts appear at the top of "Select Artifacts",
      placed relative to where you are standing **when the screen opens**.
      If your location isn't precise yet, they may shift slightly over the
      first few seconds as it improves, then stay put.
   3. Tick the ones you want. They are never ticked automatically.
   4. Give the game an obvious name, such as `TEST - delete me`, and create it.
5. **Start the game and play.** Walk as needed and tap the magnifying-glass
   button on the map to find artifacts.
6. **Clean up when you're done.** Set `DEV_TEST_CLEANUP = true`, open Create
   Game once, and confirm. See [section 5](#5-cleaning-up-required). This step
   is not optional.
7. **Set both switches back to `false` before committing.** See [section 6](#6-before-you-commit).

> **Note:** test artifacts are placed using your **real GPS position**. Expo Go
> uses the phone's actual location, so to test a distant artifact you need to
> physically walk to it.

### If the `[TEST]` artifacts don't appear

1. **Click away from the code.** Click anywhere outside the editor, so the
   text cursor (`|`) in `CreateGameScreen.js` stops blinking. Some editors,
   such as WebStorm and other JetBrains IDEs, only save the file when it loses
   focus, and Expo only reloads the app once the file is saved. The test
   artifacts should then appear in the list. Saving directly (**Cmd+S** on
   Mac, **Ctrl+S** on Windows) works too.
2. **Check that at least one preset has `on: true`.** With none, nothing is
   added, and the terminal says so.
3. **Check location access.** If it was denied, you'll see a "Dev test
   artifacts" message. Allow location access for Expo Go in your phone's
   settings.
4. **Reopen Create Game**, or reload the app by pressing `r` in the terminal
   running Expo.

---

## 2. How test artifacts work

### The two places artifacts live in the database

```
updated_development_node/
│
├── ArtifactCatalog/            ← the CATALOG: master list of every real artifact
│   ├── artifact4: { name: "Buzz Diversity Statue", latitude, longitude, ... }
│   ├── artifact5: { name: "Model Plane", ... }
│   └── ...
│
└── sessions/                   ← one entry per GAME that has been created
    ├── ABC123/                 ← a game
    │   ├── artifacts/          ← copies of the artifacts picked for THIS game
    │   ├── locations/
    │   └── participants/       ← each player's points and found artifacts
    └── ...
```

- **The catalog (`ArtifactCatalog`)** is like a menu: the full list of real
  artifacts, set up ahead of time by scripts (`scripts/artifacts.json`). Every
  developer's Create Game screen reads the same catalog.
- **A game (`sessions/{gameCode}`)** is like an order: when a host creates a
  game, the artifacts they ticked are **copied** into the game. Gameplay only
  ever reads the game's copy.

### Production flow vs. test flow

| Step | Real artifact | Test artifact |
|---|---|---|
| 1. Where it comes from | `ArtifactCatalog` (permanent) | Generated **in memory** by the test artifacts code from your GPS position. **Not saved yet.** |
| 2. Create Game list | Read from the catalog | Added to the top of the list, marked `[TEST]` |
| 3. Creating the game | Copied into `sessions/{gameCode}/artifacts` | **Same code**: copied into `sessions/{gameCode}/artifacts` |
| 4. Gameplay | Uses the game's copy | Uses the game's copy (identical behaviour) |
| In `ArtifactCatalog`? | Yes | **Never** |

So a test artifact is only ever saved inside the test game you create. From
that point on, the find logic, distance check, points and reveal treat it
exactly like a real artifact, which is what makes the test meaningful.

### Details

- Test artifact IDs start with `devtest_` (for example `devtest_here`), and
  names start with `[TEST]` (for example `[TEST] Right here (0 m)`), so they
  are easy to tell apart from real artifacts.
- Each test artifact gets its own location, named after it, so each one shows
  up separately on the Locations tab.
- Test artifacts use the bee placeholder picture when found.
- Both switches only work when `__DEV__` is true. `__DEV__` is false in
  production builds, so test artifacts and cleanup can never run in a
  released app, even if a switch is accidentally committed as `true`.

---

## 3. Choosing and writing presets

A preset is an offset from where you are standing, in meters:

```js
{ on: true, key: "walk_n", label: "Short walk", metersNorth: 100, metersEast: 0 },
```

| Field | Meaning |
|---|---|
| `on` | `true` to place this test artifact, `false` to skip it. |
| `key` | Short unique ID. Becomes the artifact ID `devtest_<key>`. |
| `label` | What the preset is for, shown after `[TEST]` on the Create Game list and in the game. **Don't put distances or directions in it** (see below). |
| `metersNorth` | Meters north of you. Negative = south. |
| `metersEast` | Meters east of you. Negative = west. |

The **distance and direction are added automatically** from `metersNorth` and
`metersEast`, to both the name and the hint. The preset above becomes:

- name: `[TEST] Short walk (100 m N)`
- hint: "About 100 m north of where this game was set up."

So if you change a preset's numbers, its name and hint update to match. The
direction is the nearest of the 8 compass points (N, NE, E, SE, S, SW, W, NW),
and distances of 1000 m or more are shown in km. Only the `label` is yours to
keep accurate: if you change a preset so much that its purpose changes (for
example, moving "Just inside range" beyond 50 m), rename the label too.

The **find radius is 50 m** (`FIND_RADIUS_METERS` in `screens/HomeScreen.js`).
When the phone's location reading is fuzzy, the player gets up to **20 m of
extra reach** (`ACCURACY_ALLOWANCE_M`), so the most an artifact can be found
from is 70 m. Outdoors, readings are usually sharp (5 to 15 m), so the reach
is about 55 to 65 m. Readings less accurate than 65 m are rejected
(`MAX_FIND_ACCURACY_M`).

### The example presets

The presets are **examples** to get you thinking about what to test. Turn on
the ones you need (`on: true`), change the numbers, or add your own.

| Group | Presets (name as shown) | What it tests |
|---|---|---|
| Does finding work at all? | Right here (0 m) | A find succeeds immediately: reveal, points, found state |
| Edge of the find radius | Just inside range (40 m N), Just outside range (75 m E) | 40 m should be findable from where you set up, 75 m should not until you step toward it (it's beyond the 70 m maximum reach) |
| Two in range at once | Pair: nearer (10 m S), Pair: farther (30 m S) | The **nearest** unfound artifact is found first; a second tap finds the other |
| Short walks | Short walk (100 m N / E / S / W), Diagonal walk (141 m NE) | "No Artifact Nearby" at first, then a find after walking; directions are placed correctly |
| Longer walks | Long walk (300 m N), Very far, not findable from the start (1 km W) | Longer routes; an artifact that is never findable from your starting area |

### Things to keep in mind

- **Presets interact.** Anything within 50 m of you (a little more with a
  fuzzy reading) is in range at the same time. For example, "Right here", "Just inside range" and the "Pair" presets
  are all findable from your starting spot, and each tap finds the nearest one you
  haven't found yet. Combine presets on purpose, not by accident.
- **GPS is approximate.** A phone's reading is usually accurate to about
  5 to 15 m outdoors, and worse indoors. Edge tests (40 m vs. 75 m) may need a
  few steps either way. If the reading is worse than 65 m, the app says
  "Location not precise enough" instead of guessing.
- **Positions are fixed shortly after the screen opens** (once your location
  is accurate to 15 m, or after 15 seconds). If you move before creating the
  game, close and reopen Create Game so the artifacts are placed from your
  new position.
- **Pick a safe area.** Make sure the walking presets don't land in a road,
  a building you can't enter, or private property. Adjust the numbers to fit
  where you are.

---

## 4. What to test

| Scenario | How | Expected |
|---|---|---|
| Successful find | Stand near an artifact, tap the find button | "Artifact found!" with the picture, the name and "+10 points" |
| Already found | Tap again at the same spot (with nothing else unfound in range) | "Already Found" |
| Nothing nearby | Tap when no artifact is within 70 m | "No Artifact Nearby / Keep looking!" |
| Speed | Outdoors, wait a few seconds on the map, then tap find | The result appears almost immediately; the button is dimmed while it works |
| Indoors | Tap find inside a building, at an artifact | Usually found after a few seconds; "Location not precise enough" only if the reading is worse than 65 m |
| Nearest first | Use both "Pair" presets, stand at your setup spot | "Pair: nearer" (10 m) is found first, then "Pair: farther" (30 m) |
| Points | After a find, open the Settings tab | Points go up by 10 per find |
| Artifacts tab | After a find, open the backpack tab | The artifact shows as a green tile with its name |
| Locations tab and map | After a find, open the footsteps tab and the map | The artifact's location shows as found |
| Permission denied | Deny location access, then tap find | "Location permission required" |
| Poor accuracy | Tap find with Precise Location off (iOS) | "Location not precise enough" |
| No reading | Turn location services off, then tap find | "Couldn't get your location" (after up to 15 seconds) |
| Double tap | Tap the find button twice quickly | Only one find and one +10 |

---

## 5. Cleaning up (required)

Test games are saved in the **same database everyone on the team uses**
(`updated_development_node`, unless `FIREBASE_BASE_NODE` is set). Nothing
deletes them automatically. **Delete your test games when you're done.**

This matters for privacy, not just tidiness: test artifacts store **your real
coordinates**. If you tested from home, your home location stays in the shared
database until you delete the game.

> **Safety net:** test from public places, such as campus, rather than from
> home. Then even a test game that is never cleaned up holds no private
> location.

### Where your coordinates are stored

Only in the test game itself: `sessions/{gameCode}/artifacts` and
`sessions/{gameCode}/locations`. Your position when you tap the find button is
used on your phone only and is never saved, and test artifacts never go into
`ArtifactCatalog`. **Deleting the test game removes every copy of your
coordinates.**

### Using the cleanup switch

1. At the top of `screens/CreateGameScreen.js`, set:
   ```js
   const DEV_TEST_CLEANUP = true;
   ```
2. Open the Create Game screen in Expo. It finds your test games and asks you
   to confirm before deleting anything, then shows what was deleted. If
   nothing happens, click away from the code so the file saves (see
   [If the `[TEST]` artifacts don't appear](#if-the-test-artifacts-dont-appear)).
3. Set it back to `false`.

What it deletes:

- **Only games that you created and that contain test artifacts** (IDs
  starting with `devtest_`). Real games and other people's games are never
  touched. A test game that also includes real artifacts is still a test game
  and is deleted; the real artifacts themselves are untouched, since the game
  only held copies of them.
- It looks through **all** games, so it also finds test games you have left or
  never joined.

How it deletes: each game is removed together with every player's link to it
(`sessionsJoined` and, where it points at the game, `currentSession`) in **one
atomic write**. These are the same paths as the documented process in
`types/updated_readme.md` ("Deleting a Session"), but written together, so
either everything is deleted or nothing is. A game can never be left
half-deleted (still listed on Find a Game and joinable, but impossible to
leave). Deleting `sessions/{gameCode}` removes its artifacts and locations,
which hold your coordinates.

> **If it reports "Failed":** nothing was changed for that game. The
> database's security rules may not allow your account to delete games or
> change other players' records. The rules aren't in this repo, so this can't
> be checked in advance. Share the game code with the team lead so the game
> can be removed.

### Console messages

In development, the terminal running Expo shows messages to help with this:

- **Reminders** (`[DEV TEST]`): when a test game you're in ends, when you
  leave it, or when you navigate away from it, a reminder says it still holds
  your coordinates and how to delete it.
- **Cleanup** (`[DEV TEST CLEANUP]`): when cleanup runs, what it found, what
  was deleted (or that there was nothing to delete), and a reminder to set
  `DEV_TEST_CLEANUP` back to `false`.
- **Location** (`[GPS]`): when location tracking starts and stops, how
  accurate the readings are, and which reading each find used.

### Checking it worked

- Run cleanup again (reopen Create Game): it should say "No test games of
  yours were found."
- Pull to refresh on Find a Game: your test games should no longer be listed.

---

## 6. Before you commit

- [ ] `DEV_TEST_ARTIFACTS` and `DEV_TEST_CLEANUP` at the top of
      `screens/CreateGameScreen.js` are **both `false`**.
- [ ] Every preset is back to `on: false`. Otherwise it's switched on for the
      next developer who turns on test artifacts.
- [ ] Your test games are deleted ([section 5](#5-cleaning-up-required)).
- [ ] If you added presets you think others would find useful, keep them in
      `DEV_TEST_PRESETS`, with `on: false`.

---

## 7. Questions and answers

These came up while this approach was being designed and aren't covered
above.

### Why keep test artifacts out of the catalog?

- **Teammates aren't affected:** everyone's Create Game list reads the same
  catalog, so test artifacts there would show up for the whole team.
- **Cleanup is a single deletion:** deleting your test game removes its test
  artifacts. Catalog entries would be a second place to clean up and easy to
  forget.
- **The real flow is still tested:** creating and playing the game run exactly
  as in production.

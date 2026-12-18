import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  useWindowDimensions,
  Alert,
  ActivityIndicator,
} from "react-native";
import { COLORS, SIZES, SPACING } from "../components/theme";
import BackButton from '../components/BackButton';
import BasicButton from "../components/BasicButton";
import Input from "../components/Input";
import { database } from "../firebase_config";
import { ref, get, set, update } from "firebase/database";
import { DATABASE_CONFIG } from "../config/config";
import { useAuth } from '../contexts/AuthContext';
import { useLiveLocation } from "../contexts/LiveLocationContext";

const guidelineBaseWidth = 375;

// ======================= DEV TESTING SWITCHES =======================
// For testing artifact finding in Expo without walking to real artifacts.
// Full guide: ARTIFACT_FINDING_TESTING_GUIDE.md.
//
// Both only work in development (__DEV__), never in a released app. Set them
// back to false before committing, so teammates don't get them too.

// true: adds the test artifacts you turned on in DEV_TEST_PRESETS (below) to
// the "Select Artifacts" list, placed around your current location.
const DEV_TEST_ARTIFACTS = false;

// true: each time Create Game opens, finds the test games you created and
// offers to delete them (you confirm first). Do this when you're done
// testing: test games hold your real coordinates.
const DEV_TEST_CLEANUP = false;

// Test artifacts to place when DEV_TEST_ARTIFACTS is on. Set `on: true` for
// the ones you want, change the numbers, or add your own.
// - metersNorth / metersEast: offset from where you are standing when Create
//   Game opens. Negative metersNorth = south, negative metersEast = west.
//   The find radius is 50 m, plus up to 20 m when the location reading is
//   fuzzy (FIND_RADIUS_METERS and ACCURACY_ALLOWANCE_M in HomeScreen.js).
// - key: must be unique; it becomes part of the artifact ID.
// - label: what the preset is for. Don't put distances or directions in it:
//   they are added to the name automatically from metersNorth/metersEast,
//   e.g. "[TEST] Short walk (100 m N)", so the name always matches the
//   numbers.
const DEV_TEST_PRESETS = [
  // --- Does finding work at all? ---
  { on: false, key: "here", label: "Right here", metersNorth: 0, metersEast: 0 },

  // --- Edge of the 50 m find radius ---
  { on: false, key: "inside_edge", label: "Just inside range", metersNorth: 40, metersEast: 0 },
  { on: false, key: "outside_edge", label: "Just outside range", metersNorth: 0, metersEast: 75 },

  // --- Two artifacts in range at once (nearest should be found first) ---
  { on: false, key: "pair_near", label: "Pair: nearer", metersNorth: -10, metersEast: 0 },
  { on: false, key: "pair_far", label: "Pair: farther", metersNorth: -30, metersEast: 0 },

  // --- Short walks in each direction ---
  { on: false, key: "walk_n", label: "Short walk", metersNorth: 100, metersEast: 0 },
  { on: false, key: "walk_e", label: "Short walk", metersNorth: 0, metersEast: 100 },
  { on: false, key: "walk_s", label: "Short walk", metersNorth: -100, metersEast: 0 },
  { on: false, key: "walk_w", label: "Short walk", metersNorth: 0, metersEast: -100 },
  { on: false, key: "walk_ne", label: "Diagonal walk", metersNorth: 100, metersEast: 100 },

  // --- Longer walks ---
  { on: false, key: "far_n", label: "Long walk", metersNorth: 300, metersEast: 0 },
  { on: false, key: "very_far", label: "Very far, not findable from the start", metersNorth: 0, metersEast: -1000 },
];
// ===================== END DEV TESTING SWITCHES =====================

const CreateGameScreen = ({ navigation }) => {
  const [gameName, setGameName] = useState("");
  const [gameCode, setGameCode] = useState("");
  const [selectedArtifacts, setSelectedArtifacts] = useState({});
  const [endTime, setEndTime] = useState(new Date());
  const [errors, setErrors] = useState({
    gameName: "",
    gameCode: "",
    artifacts: "",
    locations: "",
  });
  const [artifactOptions, setArtifactOptions] = useState([]);
  const [locationOptions, setLocationOptions] = useState([]);
  const [artifactsLoading, setArtifactsLoading] = useState(true);
  const [locationsLoading, setLocationsLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const { width } = useWindowDimensions();
  const scale = size => (width / guidelineBaseWidth) * size;

  const { user } = useAuth();

  const baseNode = DATABASE_CONFIG.baseNode;

  const artifacts = useMemo(() => artifactOptions, [artifactOptions]);

  const normalizeCode = (code) => (code || "").trim();

  const buildCatalogOptions = (value) => {
    if (!value || typeof value !== "object") return [];

    const options = Object.entries(value).map(([id, data]) => {
      const name = data?.name ?? id;
      const hint = data?.hint ?? data?.locationHint ?? "";
      return { id, name, hint, raw: data ?? {} };
    });

    options.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    return options;
  };

  const fetchNodeValue = async (path) => {
    const snapshot = await get(ref(database, path));
    return snapshot.exists() ? snapshot.val() : null;
  };

  const fetchArtifactOptions = async () => {
    const catalog = await fetchNodeValue(`${baseNode}/ArtifactCatalog`);
    const fromCatalog = buildCatalogOptions(catalog);
    if (fromCatalog.length > 0) return fromCatalog;

    const artifacts = await fetchNodeValue(`${baseNode}/artifacts`);
    return buildCatalogOptions(artifacts);
  };

  const buildLocationsFromArtifacts = (value) => {
    if (!value || typeof value !== "object") return [];

    const locations = new Map();
    for (const [artifactId, artifact] of Object.entries(value)) {
      const locationName = artifact?.locationName?.trim();
      if (!locationName) continue;

      const id = locationName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "");

      if (!locations.has(id)) {
        locations.set(id, {
          id,
          name: locationName,
          hint: artifact?.locationHint ?? artifact?.hint ?? "",
          raw: {
            name: locationName,
            hint: artifact?.locationHint ?? artifact?.hint ?? "",
            description: artifact?.locationDescription ?? "",
            latitude: artifact?.latitude,
            longitude: artifact?.longitude,
            artifacts: {},
          },
        });
      }

      locations.get(id).raw.artifacts[artifactId] = true;
    }

    return [...locations.values()].sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  };

  const fetchLocationOptions = async () => {
    const catalog = await fetchNodeValue(`${baseNode}/LocationCatalog`);
    const fromCatalog = buildCatalogOptions(catalog);
    if (fromCatalog.length > 0) return fromCatalog;

    const locations = await fetchNodeValue(`${baseNode}/locations`);
    const fromLocations = buildCatalogOptions(locations);
    if (fromLocations.length > 0) return fromLocations;

    const artifactCatalog = await fetchNodeValue(`${baseNode}/ArtifactCatalog`);
    return buildLocationsFromArtifacts(artifactCatalog);
  };

  const buildArtifactsMapForSession = (selectedIds, allOptions) => {
    const selectedSet = new Set(selectedIds);
    const selected = allOptions.filter((a) => selectedSet.has(a.id));

    const map = {};
    for (const a of selected) {
      const safeRaw = a.raw && typeof a.raw === "object" ? a.raw : {};
      map[a.id] = {
        ...safeRaw,
        name: a.name ?? a.id,
        hint: a.hint ?? "",
      };
    }
    return map;
  };

  const getSelectedLocationsForArtifacts = (selectedIds) => {
    const locations = new Map();

    for (const artifactId of selectedIds) {
      const artifact = artifactOptions.find((item) => item.id === artifactId);
      if (!artifact) continue;

      const locationName = artifact.raw?.locationName?.trim();
      const locationId = artifact.raw?.locationId ||
        (locationName
          ? locationName
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "_")
              .replace(/^_|_$/g, "")
          : null);
      if (!locationId) continue;

      const catalogLocation = locationOptions.find(
        (location) =>
          location.id === locationId ||
          location.name === locationName
      );

      locations.set(locationId, catalogLocation || {
        id: locationId,
        name: locationName || locationId,
        hint: artifact.hint || "",
        raw: {
          name: locationName || locationId,
          hint: artifact.hint || "",
          latitude: artifact.raw?.latitude,
          longitude: artifact.raw?.longitude,
          artifacts: {
            [artifactId]: true,
          },
        },
      });
    }

    return [...locations.values()];
  };

  const buildLocationsMapForSession = (selectedIds) => {
    const map = {};
    for (const location of getSelectedLocationsForArtifacts(selectedIds)) {
      map[location.id] = {
        ...(location.raw || {}),
        name: location.name,
        hint: location.hint || location.raw?.hint || "",
      };
    }
    return map;
  };

  useEffect(() => {
    let isMounted = true;

    const load = async () => {
      setArtifactsLoading(true);
      try {
        const options = await fetchArtifactOptions();
        if (isMounted) setArtifactOptions(options);
      } catch (e) {
        console.error("Failed to load artifacts:", e);
        if (isMounted) setArtifactOptions([]);
      } finally {
        if (isMounted) setArtifactsLoading(false);
      }
    };

    load();
    return () => {
      isMounted = false;
    };
  }, [baseNode]);

  // ========================= DEV TESTING =========================
  // Switched on and off with DEV_TEST_ARTIFACTS and DEV_TEST_CLEANUP at the
  // top of this file. Full guide: ARTIFACT_FINDING_TESTING_GUIDE.md.
  const devTestArtifactsOn = __DEV__ && DEV_TEST_ARTIFACTS;
  const devTestCleanupOn = __DEV__ && DEV_TEST_CLEANUP;

  // ---- Test artifacts (DEV_TEST_ARTIFACTS) ----
  // Adds the presets you turned on (DEV_TEST_PRESETS) to the top of the
  // "Select Artifacts" list, placed around YOUR current location. They're
  // saved ONLY inside the game you create (sessions/{gameCode}), never in
  // ArtifactCatalog. Delete that game when you're done: it holds your real
  // coordinates (see DEV_TEST_CLEANUP).
  // Where you are standing, from the app's shared location stream (running
  // since launch), so the test artifacts can usually be placed right away.
  const devLiveLocation = useLiveLocation();
  const [devTestOrigin, setDevTestOrigin] = useState(null);
  useEffect(() => {
    if (!devTestArtifactsOn) return;
    if (!DEV_TEST_PRESETS.some((preset) => preset.on)) {
      console.log(
        "[DEV TEST] DEV_TEST_ARTIFACTS is on, but no presets are: set `on: true` " +
          "for at least one in DEV_TEST_PRESETS (top of CreateGameScreen.js)."
      );
      return;
    }
    // Stop adjusting once a reading is this accurate (in meters), or after
    // DEV_REFINE_MS, so the artifacts then stay put even if you walk away.
    const DEV_GOOD_ACCURACY_M = 15;
    const DEV_REFINE_MS = 15000;
    let best = null;
    let finished = false;
    console.log("[DEV TEST] Getting your location to place test artifacts...");
    let stopListening = () => {};
    let timer;

    const finish = () => {
      finished = true;
      stopListening();
      clearTimeout(timer);
    };
    // Places the artifacts from the best reading so far, and moves them only
    // when a reading is clearly (5 m+) more accurate, so they don't jitter.
    const update = () => {
      if (finished) return;
      const fix = devLiveLocation.bestRecentFix();
      if (fix && (!best || fix.accuracy < best.accuracy - 5)) {
        console.log(
          best
            ? `[DEV TEST] More accurate location (±${Math.round(fix.accuracy)} m): moving test artifacts.`
            : `[DEV TEST] Got your location (±${Math.round(fix.accuracy)} m): placing test artifacts.`
        );
        best = fix;
        setDevTestOrigin(fix);
      }
      if (best && best.accuracy <= DEV_GOOD_ACCURACY_M) {
        console.log("[DEV TEST] Location is accurate enough: test artifact positions are now fixed.");
        finish();
      }
    };

    stopListening = devLiveLocation.onFix(update);
    timer = setTimeout(() => {
      if (finished) return;
      console.log(
        best
          ? `[DEV TEST] Stopped adjusting after ${DEV_REFINE_MS / 1000} s: test artifact positions are now fixed (±${Math.round(best.accuracy)} m).`
          : `[DEV TEST] No location after ${DEV_REFINE_MS / 1000} s: test artifacts not placed.`
      );
      finish();
      if (!best) {
        Alert.alert(
          "Dev test artifacts",
          "Couldn't get your location. Make sure location services are on, " +
            "move outdoors if you can, then reopen Create Game."
        );
      }
    }, DEV_REFINE_MS);

    devLiveLocation.start({ prompt: true }).then((status) => {
      if (finished) return;
      if (status === "denied") {
        console.log("[DEV TEST] Location permission denied: test artifacts not placed.");
        finish();
        Alert.alert(
          "Dev test artifacts",
          "Location permission is needed to place test artifacts."
        );
      } else {
        update(); // use a reading the stream already has, if any
      }
    });

    return finish;
  }, [devLiveLocation, devTestArtifactsOn]);

  useEffect(() => {
    if (!devTestArtifactsOn || artifactsLoading || !devTestOrigin) return;

    const presets = DEV_TEST_PRESETS.filter((preset) => preset.on);
    if (presets.length === 0) return;

    const coords = devTestOrigin;

    // About 111,320 m per degree of latitude. A degree of longitude gets
    // shorter the farther you are from the equator.
    const metersPerDegLat = 111320;
    const metersPerDegLon =
      111320 * Math.cos((coords.latitude * Math.PI) / 180);

    const testOptions = presets.map((preset) => {
      // Distance and direction are worked out from the offsets, so the
      // name and hint always match where the artifact really is, even
      // after you change the numbers.
      const distance = Math.round(
        Math.hypot(preset.metersNorth, preset.metersEast)
      );
      // Nearest of the 8 compass points: [abbreviation, word].
      const COMPASS = [
        ["N", "north"], ["NE", "northeast"], ["E", "east"], ["SE", "southeast"],
        ["S", "south"], ["SW", "southwest"], ["W", "west"], ["NW", "northwest"],
      ];
      const bearing =
        ((Math.atan2(preset.metersEast, preset.metersNorth) * 180) / Math.PI + 360) % 360;
      const [dirShort, dirWord] = COMPASS[Math.round(bearing / 45) % 8];
      const distanceText =
        distance >= 1000 ? `${+(distance / 1000).toFixed(1)} km` : `${distance} m`;

      const name =
        distance === 0
          ? `[TEST] ${preset.label} (0 m)`
          : `[TEST] ${preset.label} (${distanceText} ${dirShort})`;
      // No coordinates in any text: game data is visible to other players.
      const hint =
        distance === 0
          ? "Right where this game was set up."
          : `About ${distanceText} ${dirWord} of where this game was set up.`;
      return {
        id: `devtest_${preset.key}`,
        name,
        hint,
        raw: {
          name,
          description: "Development test artifact. Not part of the real game.",
          locationHint: hint,
          // Each test artifact needs its own location name: locations are
          // grouped by name, and a location that isn't in the catalog
          // keeps only one artifact.
          locationName: name,
          latitude: coords.latitude + preset.metersNorth / metersPerDegLat,
          longitude: coords.longitude + preset.metersEast / metersPerDegLon,
          isChallenge: false,
        },
      };
    });

    // Add to the top of the list (not ticked: you choose which to use).
    // Filtering first avoids duplicates if this runs again.
    console.log(
      `[DEV TEST] Added ${testOptions.length} test artifact(s) to the list:`,
      testOptions.map((option) => option.name).join(", ")
    );
    setArtifactOptions((prev) => [
      ...testOptions,
      ...prev.filter((a) => !String(a.id).startsWith("devtest_")),
    ]);
  }, [artifactsLoading, devTestOrigin, devTestArtifactsOn]);

  // ---- Cleanup (DEV_TEST_CLEANUP) ----
  // Deletes YOUR test games (games you created that contain test
  // artifacts), so your real coordinates don't stay in the shared database.
  // No Firebase console access needed. Runs each time Create Game opens;
  // asks you to confirm before deleting anything. Games you have left are
  // found too. Real games and other people's games are never touched.
  useEffect(() => {
    if (!devTestCleanupOn || !user?.uid) return;
    // Prefix for this block's console logs, so they're easy to filter.
    const TAG = "[DEV TEST CLEANUP]";
    const RECOMMENT =
      "Set DEV_TEST_CLEANUP back to false in screens/CreateGameScreen.js " +
      "before committing.";
    console.log(`${TAG} DEV_TEST_CLEANUP is on. Looking for your test games...`);

    // Deletes each game together with every player's link to it, in ONE
    // atomic write: either all of it happens or none of it does. Deleting
    // step by step could stop halfway and leave a game that is still listed
    // and joinable but whose players can no longer leave it.
    const deleteTestGames = async (testGames) => {
      const deleted = [];
      const failed = [];
      for (const { code, session } of testGames) {
        try {
          // The same paths as the documented process (types/updated_readme.md,
          // "Deleting a Session"), written together instead of one by one.
          // sessions/{code} holds the game's artifacts and locations: the
          // only places your test coordinates are stored.
          const updates = { [`sessions/${code}`]: null };
          const linkedUserIds = new Set([
            ...Object.keys(session.participants ?? {}),
            session.creatorId,
          ]);
          for (const uid of linkedUserIds) {
            updates[`users/${uid}/sessionsJoined/${code}`] = null;
            const current = await get(
              ref(database, `${baseNode}/users/${uid}/currentSession`)
            );
            if (current.val() === code) {
              updates[`users/${uid}/currentSession`] = null;
            }
          }
          await update(ref(database, baseNode), updates);

          // Confirm the game is really gone.
          const check = await get(ref(database, `${baseNode}/sessions/${code}`));
          if (check.exists()) throw new Error("the game still exists");
          deleted.push(code);
        } catch (e) {
          failed.push(`${code}: ${e?.message ?? e}`);
        }
      }
      if (deleted.length) {
        console.log(`${TAG} Deleted ${deleted.length} test game(s): ${deleted.join(", ")}.`);
      }
      if (failed.length) {
        console.log(
          `${TAG} Couldn't delete ${failed.length} game(s); nothing was changed for them:\n  ` +
            failed.join("\n  ")
        );
      }
      console.log(
        failed.length
          ? `${TAG} Cleanup finished with failures (see above). ${RECOMMENT}`
          : `${TAG} Cleanup succeeded. ${RECOMMENT}`
      );
      Alert.alert(
        "Dev test cleanup",
        [
          deleted.length ? `Deleted: ${deleted.join(", ")}` : "",
          failed.length ? `Failed:\n${failed.join("\n")}` : "",
        ]
          .filter(Boolean)
          .join("\n\n")
      );
    };

    (async () => {
      try {
        // Looks through ALL games, not only the ones on your user record, so
        // games you have left (or never joined) are found too. Only games
        // that YOU created AND that contain test artifacts are deleted. Real
        // games and other people's games are never touched.
        const snapshot = await get(ref(database, `${baseNode}/sessions`));
        const testGames = Object.entries(snapshot.val() ?? {})
          .filter(
            ([, session]) =>
              session?.creatorId === user.uid &&
              Object.keys(session?.artifacts ?? {}).some((id) =>
                id.startsWith("devtest_")
              )
          )
          .map(([code, session]) => ({ code, session }));

        if (testGames.length === 0) {
          console.log(`${TAG} Nothing to delete: no test games of yours were found. ${RECOMMENT}`);
          Alert.alert("Dev test cleanup", "No test games of yours were found.");
          return;
        }

        console.log(
          `${TAG} Found ${testGames.length} test game(s): ` +
            `${testGames.map((g) => g.code).join(", ")}. Waiting for you to confirm...`
        );
        Alert.alert(
          "Delete test games?",
          `This permanently deletes ${testGames.length} test game(s): ` +
            testGames.map((g) => g.code).join(", "),
          [
            {
              text: "Cancel",
              style: "cancel",
              onPress: () =>
                console.log(
                  `${TAG} Cancelled: nothing was deleted. Reopen Create Game ` +
                    "to try again, or set DEV_TEST_CLEANUP back to false if you're done."
                ),
            },
            {
              text: "Delete",
              style: "destructive",
              onPress: () => deleteTestGames(testGames),
            },
          ]
        );
      } catch (e) {
        console.log(`${TAG} Couldn't look for test games: ${e?.message ?? e}`);
        Alert.alert(
          "Dev test cleanup",
          `Couldn't look for test games: ${e?.message ?? e}`
        );
      }
    })();
  }, [user?.uid, devTestCleanupOn]);
  // ======================= END DEV TESTING =======================

  useEffect(() => {
    let isMounted = true;

    const load = async () => {
      setLocationsLoading(true);
      try {
        const options = await fetchLocationOptions();
        if (isMounted) setLocationOptions(options);
      } catch (e) {
        console.error("Failed to load locations:", e);
        if (isMounted) setLocationOptions([]);
      } finally {
        if (isMounted) setLocationsLoading(false);
      }
    };

    load();
    return () => {
      isMounted = false;
    };
  }, [baseNode]);

  const toggleArtifact = (id) => {
    setSelectedArtifacts(prev => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const adjustTime = (hours) => {
    setEndTime(prev => {
      const newTime = new Date(prev.getTime() + hours * 60 * 60 * 1000);
      const now = new Date();
      return newTime < now ? now : newTime;
    });
  };

  // -----------------------
  const checkGameCodeUnique = async (code) => {
    const normalized = normalizeCode(code);
    if (!normalized) return false;
    const snapshot = await get(ref(database, `${baseNode}/sessions/${normalized}`));
    return !snapshot.exists();
  };

  const validateForm = async () => {
    let valid = true;
    let newErrors = {};

    if (!gameName.trim()) {
      newErrors.gameName = "Game name is required";
      valid = false;
    }

    if (!gameCode.trim()) {
      newErrors.gameCode = "Game code is required";
      valid = false;
    } else if (/\s/.test(gameCode)) {
      newErrors.gameCode = "Game code cannot contain spaces";
      valid = false;
    } else {
      // Async uniqueness check
      const isUnique = await checkGameCodeUnique(gameCode);
      if (!isUnique) {
        newErrors.gameCode = "Game code already exists";
        valid = false;
      }
    }

    const selectedArray = Object.keys(selectedArtifacts).filter(id => selectedArtifacts[id]);
    if (selectedArray.length === 0) {
      newErrors.artifacts = "Select at least one artifact";
      valid = false;
    }

    const selectedLocationArray = getSelectedLocationsForArtifacts(selectedArray)
      .map((location) => location.id);

    setErrors(newErrors);
    return { valid, selectedArray, selectedLocationArray };
  };

  const handleCreateGame = async () => {
    const { valid, selectedArray, selectedLocationArray } = await validateForm();
    if (!valid) return;

    const normalizedCode = normalizeCode(gameCode);
    const artifactsMap = buildArtifactsMapForSession(selectedArray, artifactOptions);
    const locationsMap = buildLocationsMapForSession(selectedArray);

    const sessionData = {
      sessionName: gameName.trim(),
      sessionCode: normalizedCode,
      creatorId: user?.uid ?? "unknown",
      gameState: "LOBBY",
      startTime: new Date().toISOString(),
      endTime: endTime.toISOString(),
      participants: {},
      artifacts: artifactsMap,
      locations: locationsMap,
    };

    console.log("current user ", user);
    console.log(sessionData.creatorId);

    setCreating(true);
    try {
      await set(ref(database, `${baseNode}/sessions/${normalizedCode}`), sessionData);
      navigation.navigate("GamePreviewScreen", {
        sessionCode: normalizedCode,
        session: sessionData,
      });
      Alert.alert("Success", "Game created in Firebase.");
    } catch (e) {
      console.error("Failed to create session:", e);
      Alert.alert("Error", e?.message || "Failed to create game. Please try again.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { padding: scale(20) }]}>
      <Text style={[styles.title, { fontSize: scale(SIZES.title), marginTop: scale(70) }]}>Create New Game</Text>

      <Text style={[styles.label, { fontSize: scale(SIZES.body), marginTop: scale(15), marginBottom: scale(5) }]}>Game Name</Text>
      <Input placeholder="Enter game name" value={gameName} onChangeText={setGameName} backgroundColor={COLORS.white}></Input>

      {errors.gameName && <Text style={{ color: 'red' }}>{errors.gameName}</Text>}

      <View style={styles.backButtonContainer}>
        <BackButton backgroundColor={COLORS.beige} onPress={() => navigation.goBack()} />
      </View>

      <Text style={[styles.label, { fontSize: scale(SIZES.body), marginTop: scale(15), marginBottom: scale(5) }]}>Game Code (no spaces)</Text>
      <Input
        placeholder="Enter game code"
        value={gameCode}
        onChangeText={setGameCode}
        autoCapitalize="none"
        backgroundColor={COLORS.white}
      />
      
      {errors.gameCode && <Text style={{ color: 'red' }}>{errors.gameCode}</Text>}

      <Text style={[styles.label, { fontSize: scale(SIZES.body), marginTop: scale(15), marginBottom: scale(5) }]}>Game End Time</Text>

    <View style={[styles.timeBox, { padding: scale(15), borderRadius: 12, borderWidth: 1, borderColor: COLORS.beige }]}>
    {/* Time Display */}
    <Text style={[styles.timeText, { fontSize: scale(SIZES.body), marginBottom: scale(15) }]}>
    {endTime.toLocaleDateString()} {endTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
    </Text>

    <View style={{ flexDirection: "row", justifyContent: "space-around", width: "100%" }}>
        <View style={{ alignItems: "center", gap: 6 }}>
        <TouchableOpacity style={styles.timeButton} onPress={() => adjustTime(-1)}>
            <Text style={styles.timeButtonText}>−</Text>
        </TouchableOpacity>
        <Text style={styles.timeButtonLabel}>1hr</Text>
        </View>

        <View style={{ alignItems: "center", gap: 6 }}>
        <TouchableOpacity style={styles.timeButton} onPress={() => adjustTime(1)}>
            <Text style={styles.timeButtonText}>+</Text>
        </TouchableOpacity>
        <Text style={styles.timeButtonLabel}>1hr</Text>
        </View>

        <View style={{ alignItems: "center", gap: 6 }}>
        <TouchableOpacity style={[styles.timeButton, { backgroundColor: COLORS.yellow }]} onPress={() => adjustTime(3)}>
            <Text style={styles.timeButtonText}>+</Text>
        </TouchableOpacity>
        <Text style={styles.timeButtonLabel}>3hrs</Text>
        </View>
    </View>
    </View>

      <Text style={[styles.label, { fontSize: scale(SIZES.body), marginTop: scale(15), marginBottom: scale(5) }]}>Select Artifacts</Text>
      {artifactsLoading ? (
        <View style={{ marginTop: scale(15), alignItems: "center" }}>
          <ActivityIndicator color={COLORS.navy} />
          <Text style={{ marginTop: 8, color: COLORS.navy, fontFamily: 'Figtree_400Regular' }}>
            Loading artifacts…
          </Text>
        </View>
      ) : artifacts.length === 0 ? (
        <Text style={{ marginTop: scale(10), color: "#666", fontFamily: 'Figtree_400Regular' }}>
          No artifacts found in Firebase.
        </Text>
      ) : (
        artifacts.map((artifact) => (
          <View key={artifact.id} style={[styles.artifactRow, { marginTop: scale(15) }]}>
            <TouchableOpacity
              style={[styles.checkbox, { width: scale(22), height: scale(22), marginRight: scale(10) }]}
              onPress={() => toggleArtifact(artifact.id)}
            >
              {selectedArtifacts[artifact.id] && <View style={{ width: scale(14), height: scale(14), backgroundColor: COLORS.yellow }} />}
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: "600", fontSize: scale(14) }}>{artifact.name}</Text>
              {!!artifact.hint && <Text style={{ fontSize: scale(12), color: COLORS.gray }}>{artifact.hint}</Text>}
            </View>
          </View>
        ))
      )}
      {errors.artifacts && <Text style={{ color: 'red', marginTop: 5 }}>{errors.artifacts}</Text>}

      <Text style={[styles.label, { fontSize: scale(SIZES.body), marginTop: scale(15), marginBottom: scale(5) }]}>
        Locations Included
      </Text>
      <Text style={{ marginTop: scale(5), color: COLORS.gray, fontFamily: 'Figtree_400Regular' }}>
        Locations are included automatically based on the selected artifacts.
      </Text>
      {getSelectedLocationsForArtifacts(
        Object.keys(selectedArtifacts).filter((id) => selectedArtifacts[id])
      ).map((location) => (
        <View key={location.id} style={[styles.artifactRow, { marginTop: scale(15) }]}>
          <View style={[styles.locationIndicator, { width: scale(22), height: scale(22), marginRight: scale(10) }]} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: "600", fontSize: scale(14) }}>{location.name}</Text>
            {!!location.hint && <Text style={{ fontSize: scale(12), color: COLORS.gray }}>{location.hint}</Text>}
          </View>
        </View>
      ))}

      <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: scale(30), gap: SPACING.lg}}>
        <BasicButton backgroundColor={COLORS.navy} onPress={() => navigation.goBack()} text="Cancel" textColor="white" width="45%"></BasicButton>

        <BasicButton backgroundColor={COLORS.yellow} onPress={creating ? undefined : handleCreateGame} text={creating ? "Creating…" : "Create Game"} textColor="white" width={"45%"}disabled={creating}></BasicButton>
      </View>
    </ScrollView>
  );
};

export default CreateGameScreen;

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    backgroundColor: COLORS.beige,
  },
  title: {
  fontFamily: 'Figtree_600SemiBold',
  fontSize: SIZES.title,
  color: COLORS.navy,
  textAlign: 'center',
  },
  label: {
    fontSize: SIZES.body,
    fontFamily: 'Figtree_600SemiBold',
    fontWeight: "600",
    color: COLORS.navy,
  },
  timeBox: {
    backgroundColor: "white",
    borderColor: COLORS.beige,
    alignItems: "center",
  },
  timeText: {
    fontSize: 16,
    fontWeight: "500",
  },
  artifactRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  checkbox: {
    width: 22,
    height: 22,
    borderWidth: 1,
    borderColor: COLORS.gray,
    marginRight: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  locationIndicator: {
    borderRadius: 11,
    backgroundColor: COLORS.yellow,
  },
  checked: {
    width: 14,
    height: 14,
    backgroundColor: COLORS.yellow, // gold
  },
  artifactName: {
    fontWeight: "600",
    fontFamily: 'Figtree_400Regular',
    fontSize: SIZES.body,
  },
  artifactHint: {
    fontSize: 12,
    color: COLORS.gray,
    fontFamily: 'Figtree_400Regular',
  },
  createButton: {
    backgroundColor: COLORS.navy,
    borderRadius: 6,
    alignItems: "center",
    fontFamily: 'Figtree_400Regular',
    fontSize: SIZES.body,
  },
  cancelButton: {
    backgroundColor: COLORS.beige,
    borderRadius: 6,
    alignItems: "center",
  },
  buttonText: {
    color: "white",
    fontWeight: "bold",
  },
  backButtonContainer: {
  position: "absolute",
  top: 50,
  left: 10,
},
timeButton: {
    width: 30,
    height: 30,
    borderRadius: 26,
    backgroundColor: COLORS.navy,
    justifyContent: "center",
    alignItems: "center",
},
timeButtonText: {
    color: "white",
    fontSize: SIZES.body,
    fontWeight: "bold",
},
timeButtonLabel: {
    fontSize: SIZES.body_small,
    color: COLORS.navy,
    fontFamily: 'Figtree_400Regular',
},
});
import React, { createContext, useState, useEffect, useContext, useMemo } from "react";
import { useAuth } from "./AuthContext";
import { LocationsContext } from "./LocationsContext";
import { database } from "../firebase_config";
import { DATABASE_CONFIG } from "../config/config";
import { onValue, ref } from "firebase/database";

export const ArtifactsContext = createContext(null);

// ---- Dev test cleanup reminders (development builds only) ----
// Test games hold the developer's real coordinates in the shared database
// (see ARTIFACT_FINDING_TESTING_GUIDE.md), so remind them in the console to
// delete a test game once they're done with it.

/** True if a game's artifacts include dev test artifacts. */
export const hasDevTestArtifacts = (artifactIds) =>
  artifactIds.some((id) => String(id).startsWith("devtest_"));

// One action (e.g. ending a game, then the screen changing) can trigger
// several reminders for the same game; only the first within this window is
// logged.
const REMINDER_WINDOW_MS = 10000;
const lastReminderAt = new Map(); // game code -> time of last reminder

/**
 * Logs a reminder to delete a test game.
 * @param code The test game's code
 * @param situation "ended", "left" or "navigated away"
 */
export function remindDevTestCleanup(code, situation) {
  if (!__DEV__ || !code) return;
  const now = Date.now();
  if (now - (lastReminderAt.get(code) ?? -Infinity) < REMINDER_WINDOW_MS) return;
  lastReminderAt.set(code, now);

  const what = {
    ended: `Test game ${code} has ended.`,
    left: `You left test game ${code}.`,
    "navigated away": `You navigated away from test game ${code}.`,
  }[situation] ?? `Test game ${code}:`;
  console.log(
    `[DEV TEST] ${what} It still holds your real coordinates in the shared ` +
      "database. If you won't use it again, delete it: set DEV_TEST_CLEANUP " +
      "to true at the top of screens/CreateGameScreen.js and open Create Game " +
      '(ARTIFACT_FINDING_TESTING_GUIDE.md, "Cleaning up").'
  );
}

export const ArtifactsProvider = ({ children }) => {
  const [artifacts, setArtifacts] = useState([]);
  const [foundArtifactIds, setFoundArtifactIds] = useState([]);
  const { user } = useAuth();

  useEffect(() => {
    if (!user?.uid) {
      setArtifacts([]);
      setFoundArtifactIds([]);
      return undefined;
    }

    const currentSessionRef = ref(
      database,
      `${DATABASE_CONFIG.baseNode}/users/${user.uid}/currentSession`
    );
    let unsubscribeSession = () => {};
    let unsubscribeFound = () => {};
    let unsubscribeGameState = () => {};

    // For the dev test cleanup reminders: about the current game.
    let devSessionId = null;
    let devIsTestGame = false;
    let devGameEnded = false;
    let devEndedReminded = false;
    const devRemindIfEnded = () => {
      if (devIsTestGame && devGameEnded && !devEndedReminded) {
        devEndedReminded = true;
        remindDevTestCleanup(devSessionId, "ended");
      }
    };

    const unsubscribeUser = onValue(currentSessionRef, (snapshot) => {
      const sessionId = snapshot.val();
      unsubscribeSession();
      unsubscribeFound();
      unsubscribeGameState();

      // The current game changed (left it, or switched to another).
      if (devSessionId && devSessionId !== sessionId && devIsTestGame) {
        remindDevTestCleanup(devSessionId, "left");
      }
      devSessionId = sessionId;
      devIsTestGame = false;
      devGameEnded = false;
      devEndedReminded = false;

      if (!sessionId) {
        setArtifacts([]);
        setFoundArtifactIds([]);
        return;
      }

      const sessionRef = ref(
        database,
        `${DATABASE_CONFIG.baseNode}/sessions/${sessionId}/artifacts`
      );
      unsubscribeSession = onValue(sessionRef, (sessionSnapshot) => {
        const sessionArtifacts = sessionSnapshot.val() ?? {};
        devIsTestGame = hasDevTestArtifacts(Object.keys(sessionArtifacts));
        devRemindIfEnded();
        setArtifacts(
          Object.entries(sessionArtifacts).map(([id, data]) => ({
            id,
            ...(data && typeof data === "object" ? data : {}),
          }))
        );
      });

      // Per-player progress lives under the session's participants node.
      const foundRef = ref(
        database,
        `${DATABASE_CONFIG.baseNode}/sessions/${sessionId}/participants/${user.uid}/foundArtifacts`
      );
      unsubscribeFound = onValue(foundRef, (foundSnapshot) => {
        setFoundArtifactIds(Object.keys(foundSnapshot.val() ?? {}));
      });

      // Dev only: notice when a test game ends, to remind about cleanup.
      if (__DEV__) {
        const gameStateRef = ref(
          database,
          `${DATABASE_CONFIG.baseNode}/sessions/${sessionId}/gameState`
        );
        unsubscribeGameState = onValue(gameStateRef, (stateSnapshot) => {
          devGameEnded = stateSnapshot.val() === "FINISHED";
          devRemindIfEnded();
        });
      }
    });

    return () => {
      unsubscribeSession();
      unsubscribeFound();
      unsubscribeGameState();
      unsubscribeUser();
    };
  }, [user]);

  return (
    <ArtifactsContext.Provider
      value={{ artifacts, setArtifacts, foundArtifactIds }}
    >
      {children}
    </ArtifactsContext.Provider>
  );
};

/**
 * Locations aren't tracked as found in the schema, so derive them:
 * a location counts as found once any of its artifacts has been found.
 */
export const useFoundLocationIds = () => {
  const { locations } = useContext(LocationsContext);
  const { foundArtifactIds } = useContext(ArtifactsContext);

  return useMemo(() => {
    const found = new Set(foundArtifactIds);
    return (locations || [])
      .filter((loc) =>
        Object.keys(loc?.artifacts || {}).some((id) => found.has(id))
      )
      .map((loc) => loc.id);
  }, [locations, foundArtifactIds]);
};

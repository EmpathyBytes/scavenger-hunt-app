import React, { createContext, useState, useEffect, useContext, useMemo } from "react";
import { useAuth } from "./AuthContext";
import { LocationsContext } from "./LocationsContext";
import { database } from "../firebase_config";
import { DATABASE_CONFIG } from "../config/config";
import { onValue, ref } from "firebase/database";

export const ArtifactsContext = createContext(null);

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

    const unsubscribeUser = onValue(currentSessionRef, (snapshot) => {
      const sessionId = snapshot.val();
      unsubscribeSession();
      unsubscribeFound();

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
    });

    return () => {
      unsubscribeSession();
      unsubscribeFound();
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

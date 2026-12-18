import { BaseService } from './BaseService';
import { GameState, Session } from '../types/updated_database';
import { useAuth } from '../contexts/AuthContext';
import { get, runTransaction } from 'firebase/database';

/**
 * Label shown for a player in leaderboards and player lists
 *
 * Uses the display name when it has visible characters; otherwise falls back
 * to "Player " plus the last 4 characters of the user ID, so players without
 * a name can still be told apart.
 *
 * @param userId - User ID of the player
 * @param displayName - Stored display name, if any
 * @returns Label to display
 */
export function playerLabel(userId: string, displayName?: string | null): string {
  const name = typeof displayName === 'string' ? displayName.trim() : '';
  return name || `Player ${userId.slice(-4)}`;
}

export class SessionService extends BaseService {
  /**
   * Creates a new blank session with default values
   * 
   * Following the schema requirements, this creates a session with:
   * - Empty sessionName
   * - Specified creatorId
   * - Default time values (0)
   * - GameState set to LOBBY
   * - Empty participants and artifacts objects
   * 
   * @param sessionId - Unique identifier for the session
   * @param creatorId - User ID of the session creator
   * @throws Error if the session already exists
   */
  async createSession(sessionId: string, creatorId: string): Promise<void> {
    const exists = await this.exists(`sessions/${sessionId}`);
    if (exists) {
      throw new Error('Session already exists');
    }

    const newSession: Session = {
      sessionName: '',
      sessionCode: sessionId,
      creatorId,
      startTime: 0,
      endTime: 0,
      gameState: GameState.LOBBY, // Initialized as Lobby by default
      participants: {},
      artifacts: {}
    };

    await this.setData(`sessions/${sessionId}`, newSession);
  }

  /**
   * Retrieves a session by ID
   * 
   * @param sessionId - Unique identifier for the session
   * @returns Session object or null if not found
   */
  async getSession(sessionId: string): Promise<Session | null> {
    return await this.getData<Session>(`sessions/${sessionId}`);
  }

  /**
   * Sets the display name for a session
   * 
   * @param sessionId - Unique identifier for the session
   * @param name - New name for the session
   * @throws Error if the session does not exist
   */
  async setSessionName(sessionId: string, name: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');
    
    await this.setData(`sessions/${sessionId}/sessionName`, name);
  }

  /**
   * Sets the start and end times for a session
   * 
   * Ensures that start time is before end time to maintain
   * temporal consistency of the session.
   * 
   * @param sessionId - Unique identifier for the session
   * @param startTime - Start timestamp (in milliseconds)
   * @param endTime - End timestamp (in milliseconds)
   * @throws Error if the session does not exist
   * @throws Error if startTime is not before endTime
   */
  async setTimes(sessionId: string, startTime: number, endTime: number): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');
    
    if (startTime >= endTime) {
      throw new Error('Start time must be before end time');
    }

    await this.setData(`sessions/${sessionId}/startTime`, startTime);
    await this.setData(`sessions/${sessionId}/endTime`, endTime);
  }

  /**
   * Sets the game state for a session
   * 
   * @param sessionId - Unique identifier for the session
   * @param newState - The GameState to apply to the session
   * @throws Error if the session does not exist
   */
  async setGameState(sessionId: string, newState: GameState, userId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');

    if (userId != session.creatorId) {
      console.log("Must be the creator to change game state " + userId + " " + session.creatorId + " " + session.sessionCode);
      throw new Error('Must be the creator to change game state');
    }
    
    if (!this.gameStateTransitionHelper(session.gameState, newState)) {
      console.log("Game state is invalid " + session.gameState + " to " + newState);
      throw new Error("This game state is invalid");
    }

    if (newState == GameState.ACTIVE) {
      session.startTime = new Date().getTime();
    }

    if (newState == GameState.FINISHED) {
      session.endTime = new Date().getTime();
    }
    
    // Update the 'gameState' property instead of 'isActive'
    await this.setData(`sessions/${sessionId}/gameState`, newState);
  }

  private gameStateTransitionHelper(currState: GameState, newState: GameState) {
    
    if (currState == GameState.LOBBY) {
      if (newState == GameState.ACTIVE) {
        return true;
      }
    }

    if (currState == GameState.ACTIVE) {
      if (newState == GameState.PAUSED || newState == GameState.FINISHED) {
        return true;
      }
    }

    if (currState == GameState.PAUSED) {
      if (newState == GameState.ACTIVE || newState == GameState.FINISHED) {
        return true;
      }
    }

    if (currState == GameState.FINISHED) {
      return false;
    }

    return false;
  }

  /**
   * Adds an artifact to a session
   * 
   * Makes an artifact available to be found by users in this session.
   * Validates that both the session and artifact exist.
   * 
   * @param sessionId - Unique identifier for the session
   * @param artifactId - Artifact to add to the session
   * @throws Error if the session does not exist
   * @throws Error if the artifact does not exist
   */
  async addArtifact(sessionId: string, artifactId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');

    const artifactExists = await this.exists(`artifacts/${artifactId}`);
    if (!artifactExists) throw new Error('Artifact not found');

    await this.setData(`sessions/${sessionId}/artifacts/${artifactId}`, true);
  }

  /**
   * Removes an artifact from a session
   * 
   * Following schema requirements:
   * - Validates artifact is part of the session
   * - Ensures no user has found this artifact in the session
   * - Updates the session's artifacts list
   * 
   * @param sessionId - Unique identifier for the session
   * @param artifactId - Artifact to remove from the session
   * @throws Error if the session does not exist
   * @throws Error if the artifact is not part of the session
   * @throws Error if any user has found the artifact in this session
   */
  async removeArtifact(sessionId: string, artifactId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');

    if (!session.artifacts || !session.artifacts[artifactId]) {
      throw new Error('Artifact is not part of this session');
    }

    // More defensive check - treat undefined/null participants same as empty object
    if (session.participants) {
      for (const userId of Object.keys(session.participants)) {
        /*
        const userData = await this.getData(
          `users/${userId}/sessionsJoined/${sessionId}/foundArtifacts/${artifactId}`
        );
        if (userData) {
          throw new Error('Cannot remove artifact that has been found by users');
        }
        */
        // changed location of foundArtifacts for participants 
        const found = await this.getData(`sessions/${sessionId}/participants/${userId}/foundArtifacts/${artifactId}`);
        if (found) {
          throw new Error('Cannot remove artifact that has been found by users');
        }
      }
    }

    await this.removeData(`sessions/${sessionId}/artifacts/${artifactId}`);
  }

  /**
   * Deletes a session completely from the system
   * 
   * Following schema requirements:
   * - Session must have no participants
   * 
   * This should be called only after removing all users
   * from the session.
   * 
   * @param sessionId - Unique identifier for the session
   * @throws Error if the session does not exist
   * @throws Error if the session still has participants
   */
  async deleteSession(sessionId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');

    // More defensive checks for participants
    if (session.participants && Object.keys(session.participants).length > 0) {
      throw new Error('Cannot delete session with active participants');
    }

    await this.removeData(`sessions/${sessionId}`);
  }

  /**
   * Adds a user to a session as a participant
   * 
   * Creation Requirements:
   * - Session must exist and be in a valid state (ACTIVE or LOBBY)
   * - User must not already be part of the session
   * 
   * Key Behaviors:
   * - Initializes participant entry under the session
   * - Sets default values:
   *   - points = 0
   *   - foundArtifacts = {}
   * 
   * @param sessionId - Unique identifier for the session
   * @param userId - User ID to add as participant
   * @throws Error if the session does not exist
   * @throws Error if the user is already part of this session
   */
  async addParticipant(sessionId: string, userId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');

    if (session.gameState == GameState.FINISHED) {
      throw new Error('This game session has already finished');
    }

    if (session.gameState != GameState.LOBBY && session.gameState != GameState.ACTIVE) {
      throw new Error('This game session is curently unavailable');
    }

    if (session.participants && session.participants[userId]) {
      throw new Error('User is already part of this session');
    }

    await this.setData(`sessions/${sessionId}/participants/${userId}`, {
      points: 0,
      foundArtifacts: {}
    });
  }

  /**
   * Removes a user from a session
   * 
   * Removal Requirements:
   * - Session must exist
   * - User must currently be part of the session
   * 
   * Key Behaviors:
   * - Deletes the user's participant data from the session
   * - Does not affect other participants
   * 
   * @param sessionId - Unique identifier for the session
   * @param userId - User ID to remove from the session
   * @throws Error if the session does not exist
   * @throws Error if the user is not part of this session
   */
  async removeParticipant(sessionId: string, userId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');

    if (!session.participants || !session.participants[userId]) {
      throw new Error('User is not part of this session');
    }

    await this.removeData(`sessions/${sessionId}/participants/${userId}`);
  }

  /**
   * Adds a found artifact to a participant within a session
   * Records that a specific user/participant has found a given artifact
   * 
   * Validation Rules:
   * - Session must exist
   * - User must be a participant of the session
   * - Artifact must exist within the session’s artifact list
   * 
   * Key Behaviors:
   * - Adds artifactId under sessions/{sessionId}/participants/{userId}/foundArtifacts
   * - Marks it as `true` to indicate discovery
   * 
   * @param sessionId - Unique identifier for the session
   * @param userId - User ID of the participant
   * @param artifactId - Artifact ID found by the user
   * @throws Error if the session does not exist
   * @throws Error if the user is not part of the session
   * @throws Error if the artifact is not part of the session
   */
  async addFoundArtifact(sessionId: string, userId: string, artifactId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');
    if (!session.participants || !session.participants[userId]) throw new Error('User is not part of this session');
    if (!session.artifacts || !session.artifacts[artifactId]) throw new Error('Artifact is not part of this session');

    await this.setData(`sessions/${sessionId}/participants/${userId}/foundArtifacts/${artifactId}`, true);
  }

  /**
   * Records that a player found an artifact and awards its points, as one
   * atomic write
   *
   * Unlike calling addFoundArtifact and then addPoints, this:
   * - Never leaves an artifact marked found without its points (or the
   *   reverse): both change together or not at all
   * - Never awards the same artifact twice, even if two finds race
   * - Downloads only the player's own participant record, not the whole session
   *
   * @param sessionId - Unique identifier for the session
   * @param userId - User ID of the participant
   * @param artifactId - Artifact ID found by the user
   * @param points - Points to award for the find
   * @returns true if the find was recorded, false if the player had already
   *          found this artifact (nothing is changed)
   * @throws Error if the artifact is not part of the session
   * @throws Error if the user is not part of the session
   */
  async recordFoundArtifact(
    sessionId: string,
    userId: string,
    artifactId: string,
    points: number
  ): Promise<boolean> {
    if (!(await this.exists(`sessions/${sessionId}/artifacts/${artifactId}`))) {
      throw new Error('Artifact is not part of this session');
    }

    let alreadyFound = false;
    const result = await runTransaction(
      this.getRef(`sessions/${sessionId}/participants/${userId}`),
      (participant: any) => {
        // The first attempt may run on an empty local cache. Returning null
        // (instead of aborting) makes Firebase retry with the server's value;
        // if the server has no participant either, nothing is written.
        if (participant === null) return null;

        if (participant.foundArtifacts?.[artifactId]) {
          alreadyFound = true;
          return; // abort: leave the record unchanged
        }
        alreadyFound = false;
        return {
          ...participant,
          points: (participant.points ?? 0) + points,
          foundArtifacts: { ...(participant.foundArtifacts ?? {}), [artifactId]: true },
        };
      }
    );

    if (!result.snapshot.exists()) {
      throw new Error('User is not part of this session');
    }
    return !alreadyFound;
  }

  /**
   * Removes a found artifact from a participant
   * 
   * Validation Rules:
   * - Session must exist
   * - User must be a participant of the session
   * - Artifact must exist in user's foundArtifacts list
   * 
   * Key Behaviors:
   * - Removes artifactId from sessions/{sessionId}/participants/{userId}/foundArtifacts
   * 
   * @param sessionId - Unique identifier for the session
   * @param userId - User ID of the participant
   * @param artifactId - Artifact ID to remove from user's found list
   * @throws Error if the session does not exist
   * @throws Error if the user is not part of the session
   * @throws Error if the artifact is not found in participant's foundArtifacts
   */
  async removeFoundArtifact(sessionId: string, userId: string, artifactId: string): Promise<void> {  
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');
    if (!session.participants || !session.participants[userId]) throw new Error('User is not part of this session');
    if (!session.participants[userId].foundArtifacts) throw new Error('Participant does not have foundArtifacts object');
    
    const found = await this.getData(
      `sessions/${sessionId}/participants/${userId}/foundArtifacts/${artifactId}`
    );
    if (!found) throw new Error('Artifact not found in participant\'s foundArtifacts');

    await this.removeData(`sessions/${sessionId}/participants/${userId}/foundArtifacts/${artifactId}`);
  }

  /**
   * Sets a participant’s total points within a session to a specific value
   * 
   * Validation Rules:
   * - Session must exist
   * - User must be a participant of the session
   * 
   * @param sessionId - Unique identifier for the session
   * @param userId - User ID of the participant
   * @param points - Amount to set user points to
   * @throws Error if the session does not exist
   * @throws Error if the user is not part of the session
   */
  async setPoints(sessionId: string, userId: string, points: number): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');
    if (!session.participants || !session.participants[userId]) throw new Error('User is not part of this session');

    // const pointsPath = `sessions/${sessionId}/participants/${userId}/points`;
    // const current = (await this.getData<number>(pointsPath)) ?? 0;
    // await this.setData(pointsPath, current + points);

    await this.setData(`sessions/${sessionId}/participants/${userId}/points`, points)
  }

  /**
   * Adds to a participant’s total points within a session
   * - Adjusts the participant’s score by a delta (positive or negative)
   * - In other words, either add or subtract the current user amount
   * 
   * Validation Rules:
   * - Session must exist
   * - User must be a participant of the session
   * 
   * Key Behaviors:
   * - Retrieves current point total
   * - Adds delta (can be positive or negative)
   * - Writes updated point total to session
   * 
   * @param sessionId - Unique identifier for the session
   * @param userId - User ID of the participant
   * @param delta - Amount to adjust user’s points by (positive or negative)
   * @throws Error if the session does not exist
   * @throws Error if the user is not part of the session
   */
  async addPoints(sessionId: string, userId: string, delta: number): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');
    if (!session.participants || !session.participants[userId]) throw new Error('User is not part of this session');

    const pointsPath = `sessions/${sessionId}/participants/${userId}/points`;
    const current = (await this.getData<number>(pointsPath)) ?? 0;
    await this.setData(pointsPath, current + delta);
  }


  /**
   * Lists all participants in a session
   * 
   * @param sessionId - Unique identifier for the session
   * @returns Array of user IDs that are participants in the session
   * @throws Error if the session does not exist
   */
  async listSessionParticipants(sessionId: string): Promise<string[]> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');

    return Object.keys(session.participants || {});
  }

  /**
   * Lists all artifacts in a session
   * 
   * @param sessionId - Unique identifier for the session
   * @returns Array of artifact IDs that are available in the session
   * @throws Error if the session does not exist
   */
  async listSessionArtifacts(sessionId: string): Promise<string[]> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');

    return Object.keys(session.artifacts || {});
  }

  /**
   * Checks if a session is currently active, i.e., able to be joined
   * in the LOBBY or ACTIVE game states.
   * 
   * @param sessionId - Unique identifier for the session
   * @returns Boolean indicating if the session is active
   * @throws Error if the session does not exist
   */
  async sessionIsActive(sessionId: string): Promise<boolean> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');

    return session.gameState === GameState.ACTIVE 
        || session.gameState === GameState.LOBBY;
  }

  /**
   * Fetches all sessions from the database, ordered by creation time (newest first).
   * Returns an array of session objects with their IDs.
   */
  async getAvailableSessions(): Promise<Array<Session & { id: string }>> {
    const snapshot = await get(this.getRef('sessions'));
    
    if (!snapshot.exists()) return [];

    const sessions: Array<Session & { id: string }> = [];

    snapshot.forEach((childSnapshot) => {
      sessions.push({
        id: childSnapshot.key as string, // the session code (e.g. "session1")
        ...(childSnapshot.val() as Session), // all the session data (name, isActive, etc.)
      });
    });

    return sessions;
  }

  /**
   * Subscribes a listener for all sessions
   * 
   * @param callback Function called when data changes, receiving latest array of sessions
   * @returns Function that unsubscribes the listener
   */
  subscribeToSessions(callback: (sessions: Session[]) => void): () => void {
    return this.subscribe("sessions", (data) => {
      // Callback contains array of Sessions (like above), rather than raw object
      const sessionsArray = data ? Object.entries(data).map(([id, value]) => ({
            id,
            ...value,
          }))
        : [];

      callback(sessionsArray);
    });
  }

  /**
   * Subscribes a listener for one session
   * @param sessionId Current session to listen to
   * @param callback Function called when data changes, receiving updated session object
   * @returns Function that unsubscribes the listener
   */
  /**
   * Subscribes to a session's leaderboard
   *
   * Like getSessionLeaderboardEntries, but live: the callback runs right away
   * and again whenever a player's points change or a player joins or leaves.
   * - Listens only to sessions/{sessionId}/participants, not the whole session
   * - Looks up each player's display name once and reuses it
   * - Entries are ordered by points, highest first
   *
   * @param sessionId - Session to follow
   * @param callback - Receives the current entries after each change
   * @param onError - Optional; called if building the entries fails
   * @returns Function that stops listening
   */
  subscribeToLeaderboardEntries(
    sessionId: string,
    callback: (
      entries: Array<{ userId: string; displayName: string; points: number }>
    ) => void,
    onError?: (error: unknown) => void
  ): () => void {
    const displayNames = new Map<string, string>();
    let latestUpdate = 0;
    let active = true;

    const unsubscribe = this.subscribe<Record<string, { points?: number }>>(
      `sessions/${sessionId}/participants`,
      async (participants) => {
        // Name lookups are async, so an older update can finish after a newer
        // one. Only the newest update is reported.
        const update = ++latestUpdate;
        try {
          const entries = await Promise.all(
            Object.entries(participants ?? {}).map(async ([userId, participant]) => {
              if (!displayNames.has(userId)) {
                displayNames.set(
                  userId,
                  playerLabel(
                    userId,
                    await this.getData<string>(`users/${userId}/displayName`)
                  )
                );
              }
              return {
                userId,
                displayName: displayNames.get(userId) as string,
                points: participant?.points ?? 0,
              };
            })
          );
          if (!active || update !== latestUpdate) return;
          entries.sort((a, b) => b.points - a.points);
          callback(entries);
        } catch (error) {
          if (active && update === latestUpdate) onError?.(error);
        }
      }
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }

  subscribeToSession(sessionId: string, callback: (session: Session | null) => void) {
    return this.subscribe(`sessions/${sessionId}`, (data) => {
      if (!data) {
        callback(null);
        return;
      }

      callback(data as Session);
      
    });
  }

  /**
   
  Gets the leaderboard for a session, ordered by points (I did descending)*
  Returns all participants in the session with their display names and points.
  *
  @param sessionId - Unique identifier for the session
  @returns Array of leaderboard entries with userId, displayName, and points
  @throws Error if the session does not exist*/

  // Could throw this array block into a type alisas for readability
  async getSessionLeaderboardEntries(
    sessionId: string
  ): Promise<Array<{ userId: string; displayName: string; points: number }>> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error("Session not found");

    const entries: Array<{
      userId: string;
      displayName: string;
      points: number;
    }> = [];

    if (session.participants) {
      for (const [userId, participant] of Object.entries(session.participants)) {
        const displayName = playerLabel(
          userId,
          await this.getData<string>(`users/${userId}/displayName`)
        );

        // Points live on the session's participant record
        const points = participant?.points ?? 0;

        entries.push({ userId, displayName, points });
      }
    }

    // Selection sort — unchanged logic
    for (let i = 0; i < entries.length - 1; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i];
        const b = entries[j];

        if (b.points > a.points) {
          entries[i] = b;
          entries[j] = a;
        }
      }
    }

    return entries;
  }
}

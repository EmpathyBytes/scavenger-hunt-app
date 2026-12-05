import React, { useRef, useState, useEffect, useContext } from "react";
import {
  View,
  StyleSheet,
  Image,
  Button,
  Modal,
  Text,
  Dimensions,
  Alert,
} from "react-native";
import LocationsScreen from "./home_screens/LocationsScreen";
import ArtifactsScreen from "./home_screens/ArtifactsScreen";
import SettingsScreen from "./home_screens/SettingsScreen";
import { COLORS, SIZES } from "../components/theme"; //colors and font sizes
import {
  Figtree_400Regular,
  Figtree_600SemiBold,
  useFonts,
} from "@expo-google-fonts/figtree"; //font
import BottomSheet, {
  BottomSheetView,
  TouchableOpacity,
} from "@gorhom/bottom-sheet";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import MapView, { Marker } from "react-native-maps";
import Entypo from "@expo/vector-icons/Entypo";
import LeaderboardScreen from "./home_screens/LeaderboardScreen";
import { useAuth } from "../contexts/AuthContext";
import { useServices } from "../contexts/ServiceContext";
import { LocationsContext } from "../contexts/LocationsContext";
import {
  ArtifactsContext,
  useFoundLocationIds,
  hasDevTestArtifacts,
  remindDevTestCleanup,
} from "../contexts/ArtifactsContext";
import { UserService } from "../services/UserService";
import LocationModal from "../components/LocationModal";
import { useLiveLocation } from "../contexts/LiveLocationContext";
import EndGameModal from "../components/EndGameModal";
import BasicButton from "../components/BasicButton";

const { height, width } = Dimensions.get("window");

// Artifacts don't carry a points value in the schema, so every find is worth
// the same flat amount for now.
const POINTS_PER_ARTIFACT = 10;

// How close (in meters) a player must be to an artifact to find it.
const FIND_RADIUS_METERS = 50;

// A location reading is a fuzzy circle: "accuracy 30 m" means the player is
// probably within 30 m of the reported spot. When a reading is fuzzy, the
// player gets up to this much extra reach (in meters), so drifting GPS near or
// inside buildings doesn't turn someone away while they stand at an artifact.
// Sharp outdoor readings (5-15 m) barely change the radius.
const ACCURACY_ALLOWANCE_M = 20;

// Readings less accurate than this (in meters) are rejected as too vague to
// decide a find. iPhones indoors often report exactly 65 m (Wi-Fi
// positioning), so 65 still allows finds inside buildings.
const MAX_FIND_ACCURACY_M = 65;

// Size of the find button's magnifying-glass icon. In Entypo's
// magnifying-glass the lens hole spans about 20%–64% of the icon on both
// axes, so the solid lens fill (styles.findIconLens) is placed at 17% and
// sized at 50% of the icon: slightly larger than the hole so its edge tucks
// under the ring and no gap shows.
// At 42 the glass is about 33pt across, the same visible size as the About Us
// icon's circle, and its center lines up with that circle's.
const FIND_ICON_SIZE = 42;

// Bundled pictures for artifacts, keyed by catalog ID (see
// scripts/artifacts.json). Stand-in until the 3D model viewer is used for the
// reveal.
const LOCAL_ARTIFACT_IMAGES = {
  artifact4: require("../assets/Buzz_Statue.png"), // Buzz Diversity Statue
  artifact5: require("../assets/modelairplane.png"), // Model Plane
  artifact6: require("../assets/Bookend.png"), // Bookend
  artifact7: require("../assets/band_uniform.png"), // Band Uniform and Band Hat
  artifact8: require("../assets/football.png"), // Football
  artifact12: require("../assets/Ratcap.png"), // Rat Cap
  artifact14: require("../assets/center_street_north.jpg"), // CENTER STREET
};

/**
 * Returns the <Image> source for the picture shown in the "Artifact found!"
 * modal. Tries each option in order and uses the first one available:
 *   1. The artifact's imageUrl from the database (a remote image), if set.
 *   2. A picture bundled with the app for that artifact ID
 *      (LOCAL_ARTIFACT_IMAGES above).
 *   3. The bee placeholder, so the reveal always shows a picture even for
 *      artifacts that have neither.
 *
 * The fallback lives here rather than as a default in LocationModal because
 * LocationModal is also used for messages that shouldn't show a picture,
 * such as "No Artifact Nearby".
 */
function getArtifactImageSource(artifact) {
  if (typeof artifact?.imageUrl === "string" && artifact.imageUrl.trim()) {
    return { uri: artifact.imageUrl };
  }
  return (
    LOCAL_ARTIFACT_IMAGES[artifact?.id] ??
    require("../assets/bee_placeholder.png")
  );
}

// Add new helper to calculate distance
function getDistanceMeters(lat1, lon1, lat2, lon2) {
  function toRad(x) {
    return (x * Math.PI) / 180;
  }
  const R = 6371e3; // earth radius meters
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δφ = toRad(lat2 - lat1);
  const Δλ = toRad(lon2 - lon1);
  const a =
    Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c; // in meters
}

const HomeScreen = ({ navigation }) => {
  const location = useRef({});
  const { locations } = useContext(LocationsContext); // Always up-to-date
  const { artifacts, foundArtifactIds } = useContext(ArtifactsContext); // Access artifacts from context
  const { user } = useAuth();
  const { userService, sessionService  } = useServices();
  const [errorMsg, setErrorMsg] = useState({});
  const [currentSession, setCurrentSession] = useState(null);
  const foundLocationIds = useFoundLocationIds();

useEffect(() => {
    const fetchCurrentSession = async () => {
      if (user?.uid) {
        try {
          console.log("🔍 Fetching session for user:", user.uid);
          const session = await userService.getCurrentSession(user.uid);
          console.log("📦 Session returned:", session); 

          if (session) {
            const sessionData = await sessionService.getSession(session);
            setCurrentSession(sessionData ? {...sessionData, sessionId: session } : null);
          }
        } catch (error) {
          console.error("❌ Error fetching current session:", error);
        }
      } else {
        console.log("⚠️ No user UID available");
        setCurrentSession(null);
      }
    };

    fetchCurrentSession();
  }, [user, userService]);

  const [mapReady, setMapReady] = useState(false);
  const [forceReload, setForceReload] = useState(0);

  const [endGameModalVisible, setEndGameModalVisible] = useState(false);

  const [locationModalVisible, setLocationModalVisible] = useState(false);
  const [locationModalContent, setLocationModalContent] = useState({
    title: "",
    description: "",
  });
  // Blocks a second tap while a find is running.
  const findInProgress = useRef(false);
  // Same, for showing it: the find button is dimmed while a find runs.
  const [finding, setFinding] = useState(false);
  // The app-wide location stream, so a find can usually use a recent reading
  // instead of waiting for a fresh one. Asks for permission when the map
  // opens, if it hasn't been granted yet.
  const liveLocation = useLiveLocation({ prompt: true });

  // Dev only: remind to delete a test game when navigating away from it
  // (ending or leaving a game is reminded about in ArtifactsContext). Screens
  // opened on top of the game, like artifact details, don't count.
  const devTestGameRef = useRef(null);
  devTestGameRef.current =
    currentSession?.sessionId &&
    hasDevTestArtifacts((Array.isArray(artifacts) ? artifacts : []).map((a) => a?.id))
      ? currentSession.sessionId
      : null;
  useEffect(() => {
    if (!__DEV__) return;
    const IN_GAME_SCREENS = [
      "AboutUsScreen",
      "ArtifactInfoScreen",
      "LocationInfoScreen",
    ];
    const remind = () => {
      if (devTestGameRef.current) {
        remindDevTestCleanup(devTestGameRef.current, "navigated away");
      }
    };
    const unsubscribeBlur = navigation.addListener("blur", () => {
      const state = navigation.getState();
      const nextScreen = state?.routes?.[state.index]?.name;
      if (!IN_GAME_SCREENS.includes(nextScreen)) remind();
    });
    return () => {
      unsubscribeBlur();
      remind(); // this screen closed, e.g. replaced by another
    };
  }, [navigation]);
  // Load font
  const [fontsLoaded] = useFonts({
    Figtree_400Regular,
    Figtree_600SemiBold,
    // Icon font for the find button, loaded up front so the lens fill never
    // shows before the magnifying glass outline.
    ...Entypo.font,
  });

  const bottomSheetRef = useRef(null);
  const [screenIndex, setScreenIndex] = useState(1);
  const [selectedArtifactId, setSelectedArtifactId] = useState(null);

  const handlePress = (idx) => {
    setScreenIndex(idx);
  };

  // Initial region in the middle of Tech
  const INITIAL_REGION = {
    latitude: 33.778307260053026,
    longitude: -84.39842128239762,
    latitudeDelta: 0.02,
    longitudeDelta: 0.02,
  };

  if (!fontsLoaded) {
    return null;
  }

  // Filter locations to get only found ones with coordinates
  const foundLocations = locations.filter(
    (location) =>
      foundLocationIds.includes(location.id) &&
      typeof location.latitude === "number" &&
      typeof location.longitude === "number"
  );

  async function handleFindArtifact() {
    // Ignore taps while a find is already in flight, so a double-tap can't
    // award the same artifact twice.
    if (findInProgress.current) return;
    findInProgress.current = true;
    setFinding(true);
    try {
      const userId = user?.uid;
      const sessionId = currentSession?.sessionId;
      if (!userId || !sessionId) {
        Alert.alert("Error", "User or session not found.");
        return;
      }

      const findable = (Array.isArray(artifacts) ? artifacts : []).filter(
        (a) =>
          a &&
          typeof a.latitude === "number" &&
          typeof a.longitude === "number"
      );
      if (findable.length === 0) {
        Alert.alert(
          "Artifacts not loaded",
          "Please wait a moment for artifacts to load, then try again."
        );
        return;
      }

      // Usually immediate: the best recent reading from the stream. If none
      // is accurate enough yet, this waits a few seconds for a better one.
      const { fix, error } = await liveLocation.getBestFix();
      if (error === "denied") {
        Alert.alert(
          "Location permission required",
          "Please allow location access in app settings."
        );
        return;
      }
      if (error) {
        Alert.alert(
          "Couldn't get your location",
          "Make sure location services are on, then try again. Moving outdoors helps."
        );
        return;
      }
      const { latitude, longitude, accuracy } = fix;

      // Too vague to tell whether the player is at an artifact (e.g. iOS
      // "approximate location", or no GPS signal), so don't guess.
      if (accuracy > MAX_FIND_ACCURACY_M) {
        Alert.alert(
          "Location not precise enough",
          (Number.isFinite(accuracy)
            ? `Your location is only accurate to about ${Math.round(accuracy)} m. `
            : "Your phone didn't report how accurate your location is. ") +
            "Wait a few seconds or move to an open area, and make sure " +
            "Precise Location is turned on for this app, then try again."
        );
        return;
      }

      // The find radius, plus extra reach for a fuzzy reading (see
      // ACCURACY_ALLOWANCE_M). At most 50 + 20 = 70 m.
      const reach = FIND_RADIUS_METERS + Math.min(accuracy, ACCURACY_ALLOWANCE_M);

      // Every artifact within range, nearest first.
      const inRange = findable
        .map((a) => ({
          artifact: a,
          dist: getDistanceMeters(latitude, longitude, a.latitude, a.longitude),
        }))
        .filter(({ dist }) => dist <= reach)
        .sort((x, y) => x.dist - y.dist);

      const nearestUnfound = inRange.find(
        ({ artifact }) => !foundArtifactIds.includes(artifact.id)
      );

      if (!nearestUnfound) {
        if (inRange.length > 0) {
          const label = inRange[0].artifact.name || inRange[0].artifact.id;
          Alert.alert("Already Found", `You have already found: ${label}`);
        } else {
          setLocationModalContent({
            title: "No Artifact Nearby",
            description: "Keep looking!",
          });
          setLocationModalVisible(true);
        }
        return;
      }

      const { artifact } = nearestUnfound;
      // Marks it found and awards points in one atomic write.
      const recorded = await sessionService.recordFoundArtifact(
        sessionId,
        userId,
        artifact.id,
        POINTS_PER_ARTIFACT
      );
      if (!recorded) {
        Alert.alert(
          "Already Found",
          `You have already found: ${artifact.name || artifact.id}`
        );
        return;
      }

      // Picture reveal for now; may become the 3D model viewer later.
      setLocationModalContent({
        title: "Artifact found!",
        description: `${artifact.name || artifact.id}\n+${POINTS_PER_ARTIFACT} points`,
        image: getArtifactImageSource(artifact),
      });
      setLocationModalVisible(true);
    } catch (err) {
      Alert.alert("Error", `Failed to find artifact: ${err?.message ?? err}`);
    } finally {
      findInProgress.current = false;
      setFinding(false);
    }
  }

  return (
    <GestureHandlerRootView style={styles.container}>
      <MapView
        key={forceReload}
        style={styles.map}
        initialRegion={INITIAL_REGION}
        onMapReady={() => {
          setMapReady(true);
          console.log("Map loaded");
        }}
        showsBuildings
        showsUserLocation
      >
        {/* Render markers for found locations */}
        {foundLocations.map((location) => (
          <Marker
            key={location.id}
            coordinate={{
              latitude: location.latitude,
              longitude: location.longitude,
            }}
            title={location.name || location.id}
            description={location.description || ""}
          />
        ))}
      </MapView>
      {currentSession && currentSession?.creatorId === user?.uid && (<View style={styles.endGameButtonWrapper}>
        <BasicButton backgroundColor={COLORS.red} text={"End Game"} fontFamily={"Figtree_600SemiBold"} fontSize={SIZES.body_small} textColor={COLORS.white} onPress={()=> setEndGameModalVisible(true)}></BasicButton>
      </View>)}
      {/* Find and About Us buttons side by side in one row, so they stay
          aligned and evenly spaced on every screen size. */}
      <View style={styles.topRightButtons}>
        <TouchableOpacity onPress={handleFindArtifact} disabled={finding}>
          <View style={[styles.findIcon, finding && styles.findIconBusy]}>
            {/* Glass-colored fill behind the hollow lens so the icon stays
                visible over the map. Drawn first, so it sits under the
                glyph. */}
            <View style={styles.findIconLens} />
            <Entypo
              name="magnifying-glass"
              size={FIND_ICON_SIZE}
              color={COLORS.navy}
            />
          </View>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.navigate("AboutUsScreen")}>
          <Image
            style={styles.infoIcon}
            source={require("../assets/info-button.png")}
          />
        </TouchableOpacity>
      </View>

      <BottomSheet
        ref={bottomSheetRef}
        snapPoints={["13%", "90%"]}
        index={0}
        enableDynamicSizing={false}
        backgroundStyle={{ backgroundColor: "#FFF9D9" }}
      >
        <BottomSheetView style={styles.contentContainer}>
          {/*These are the buttons to switch between screens. */}
          <View style={styles.buttonNavigationContainer}>
            <TouchableOpacity
              style={[
                styles.touchableStyle,
                screenIndex == 0 && styles.selectedOption,
              ]}
              onPress={() => handlePress(0)}
            >
              <Image
                style={styles.icon}
                source={require("../assets/teams.png")}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.touchableStyle,
                screenIndex == 1 && styles.selectedOption,
              ]}
              onPress={() => handlePress(1)}
            >
              <Image
                style={styles.icon}
                source={require("../assets/locations.png")}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.touchableStyle,
                screenIndex == 2 && styles.selectedOption,
              ]}
              onPress={() => handlePress(2)}
            >
              <Image
                style={styles.icon}
                source={require("../assets/artifacts.png")}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.touchableStyle,
                screenIndex == 3 && styles.selectedOption,
              ]}
              onPress={() => handlePress(3)}
            >
              <Image
                style={styles.icon}
                source={require("../assets/settings.png")}
              />
            </TouchableOpacity>
          </View>
          {/*Object placed here is dependent on the screenIndex changed by buttons above*/}
          {screenIndex == 0 && currentSession && (
            <LeaderboardScreen
              navigation={navigation}
              route={{ params: { sessionId: currentSession.sessionId } }}
            />
          )}
          {screenIndex == 1 && (
            <LocationsScreen
              setScreenIndex={setScreenIndex}
              navigation={navigation}
            />
          )}
          {screenIndex == 2 && (
            <ArtifactsScreen
              setScreenIndex={setScreenIndex}
              navigation={navigation}
            />
          )}
          {screenIndex == 3 && <SettingsScreen />}
          {screenIndex == 5 && selectedArtifactId && (
              <ArtifactInfoScreen route={{ params: { id: selectedArtifactId } }} setScreenIndex={setScreenIndex} />
          )}  
        </BottomSheetView>
      </BottomSheet>
      <LocationModal
        visible={locationModalVisible}
        setModalVisible={setLocationModalVisible}
        title={locationModalContent.title}
        description={locationModalContent.description}
        image={locationModalContent.image}
      />
      <EndGameModal
        visible={endGameModalVisible}
        setModalVisible={setEndGameModalVisible}
        navigation={navigation}
        sessionId={currentSession?.sessionCode?? ""}
      />
    </GestureHandlerRootView>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  contentContainer: {
    flex: 1,
    padding: 5,
    alignItems: "center",
    zIndex: 1,
  },
  button: {
    height: "10%",
    alignItems: "center",
    justifyContent: "center",
  },
  touchableStyle: {
    padding: 5,
    borderRadius: 10,
  },
  buttonNavigationContainer: {
    width: "75%",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  selectedOption: {
    backgroundColor: "#EEB210",
  },
  map: {
    width: "100%",
    height: "100%",
  },
  infoIcon: {
    height: 50,
    width: 50,
    alignSelf: "center",
    //zIndex: 3,
    objectFit: "contain",
  },
  infoIconWrap: {
    alignSelf: "center",
    //zIndex: 3,
    //width: 10,
    marginTop: 40,
    paddingLeft: 300,
    objectFit: "contain",
    position: "absolute",
    top: 20,
    right: 20,
  },
  icon: {
    objectFit: "contain",
    height: 50,
    width: 50,
  },
  endGameButtonWrapper: {
    position: "absolute",
    top: "6%",
    left: "3%",
    zIndex: 5,
  },
  // Same spot the About Us button used before. The buttons need no gap: the
  // transparent margins inside both icons already leave about 13pt of space
  // between what you see.
  topRightButtons: {
    position: "absolute",
    top: "6%",
    right: "3%",
    zIndex: 5,
    flexDirection: "row",
    alignItems: "flex-start",
  },
  findIcon: {
    width: FIND_ICON_SIZE,
    height: FIND_ICON_SIZE,
  },
  // Dimmed while a find is running, so it's clear the tap registered.
  findIconBusy: {
    opacity: 0.4,
  },
  findIconLens: {
    position: "absolute",
    left: FIND_ICON_SIZE * 0.17,
    top: FIND_ICON_SIZE * 0.17,
    width: FIND_ICON_SIZE * 0.5,
    height: FIND_ICON_SIZE * 0.5,
    borderRadius: FIND_ICON_SIZE * 0.25,
    backgroundColor: "#B3DCEE",
  },
  modal: {
    flex: 1,
    alignSelf: "center",
    backgroundColor: COLORS.beige,
    zIndex: 2,
    width: "80%",
    marginLeft: width * 0.25,
    padding: 20,
    alignItems: "center",
    borderRadius: 20,
  },
});

export default HomeScreen;

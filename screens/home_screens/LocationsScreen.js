import React, { useContext } from "react";
import { Text, View, FlatList } from "react-native";
import { COLORS, SIZES } from "../../components/theme";
import {
  Figtree_400Regular,
  Figtree_600SemiBold,
  useFonts,
} from "@expo-google-fonts/figtree";
import LocationButton from "../../components/LocationButton";
import { LocationsContext } from "../../contexts/LocationsContext";
import { useFoundLocationIds } from "../../contexts/ArtifactsContext";

const LocationsScreen = ({ setScreenIndex, navigation }) => {
  const { locations } = useContext(LocationsContext);
  const foundLocations = useFoundLocationIds();
  const [fontsLoaded] = useFonts({
    Figtree_400Regular,
    Figtree_600SemiBold,
  });

  if (!fontsLoaded) {
    return null;
  }

  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        marginTop: "10%",
      }}
    >
      <FlatList
        data={locations}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => {
          const found = foundLocations.includes(item.id);
          if (found) {
            return (
              <View
                style={{
                  width: 90,
                  height: 90,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: "#e4ffd4",
                  margin: 4,
                }}
              >
                <Text
                  style={{ fontSize: 16, textAlign: "center" }}
                  onPress={() =>
                    navigation?.navigate &&
                    navigation.navigate("LocationInfoScreen", {
                      foundItem: item,
                    })
                  }
                >
                  {item.name || item.id}
                </Text>
              </View>
            );
          } else {
            return (
              <View style={{ margin: 4 }}>
                <LocationButton
                  image={require("../../assets/QuestionMark.png")}
                  onPress={() =>
                    navigation?.navigate &&
                    navigation.navigate("LocationInfoScreen", {
                      foundItem: {
                        name: "Location Hint",
                        id: item.id,
                        description:
                          item?.hint ||
                          item?.locationHint ||
                          "Hint coming soon.",
                      },
                    })
                  }
                />
              </View>
            );
          }
        }}
        numColumns={3}
        columnWrapperStyle={{ gap: "15%", marginBottom: "5%" }}
      />
    </View>
  );
};

export default LocationsScreen;

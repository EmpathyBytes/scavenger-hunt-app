import React, { useContext } from "react";
import {
  Text,
  View,
  StyleSheet,
  TouchableOpacity,
  FlatList,
} from "react-native";
import { COLORS, SIZES } from "../../components/theme";
import {
  Figtree_400Regular,
  Figtree_600SemiBold,
  useFonts,
} from "@expo-google-fonts/figtree";
import LocationButton from "../../components/LocationButton";
import { ArtifactsContext } from "../../contexts/ArtifactsContext";

const ArtifactsScreen = ({ setScreenIndex, navigation }) => {
  const { artifacts, foundArtifactIds } = useContext(ArtifactsContext);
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
        data={artifacts}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => {
          const found = foundArtifactIds.includes(item.id);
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
                    navigation.navigate("ArtifactInfoScreen", {
                      foundItem: item,
                    })
                  }
                >
                  {item.name}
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
                    navigation.navigate("ArtifactInfoScreen", {
                      foundItem: {
                        ...item,
                        name: "Artifact Hint",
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
        columnWrapperStyle={{ gap: "12%", marginBottom: "8%" }}
      />
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          paddingTop: 20,
        }}
      ></View>
    </View>
  );
};

export default ArtifactsScreen;

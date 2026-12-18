import React, { useEffect, useState } from "react";
import { Modal, View, StyleSheet, Text, Image } from "react-native";
import BasicButton from "./BasicButton";
import { SIZES, SPACING, COLORS } from "./theme";
import { ARTIFACT_FALLBACK_IMAGE } from "../contexts/ArtifactsContext";

// `image` is optional: an <Image> source shown above the description, e.g.
// the picture of an artifact the player just found. If it fails to load (for
// example a broken or unreachable imageUrl), the bee is shown instead.
export default function LocationModal({
  visible,
  setModalVisible,
  title = "Location found!",
  description = "More information about the location will appear here.",
  image,
}) {
  const [imageFailed, setImageFailed] = useState(false);

  // A new picture gets a fresh chance to load.
  useEffect(() => {
    setImageFailed(false);
  }, [image]);

  return (
    <Modal
      transparent
      visible={visible}
      onRequestClose={() => setModalVisible(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContainer}>
          <Text style={styles.modalTitle}>{title}</Text>
          {image && (
            <View style={styles.imageFrame}>
              <Image
                source={imageFailed ? ARTIFACT_FALLBACK_IMAGE : image}
                style={styles.image}
                resizeMode="contain"
                onError={() => setImageFailed(true)}
              />
            </View>
          )}
          <Text style={styles.modalDescription}>{description}</Text>
          <BasicButton text="Close" onPress={() => setModalVisible(false)} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalContainer: {
    backgroundColor: COLORS.beige,
    padding: SPACING.xl,
    borderRadius: SIZES.radius_container,
    width: "80%",
    alignItems: "center",
    shadowColor: COLORS.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  modalTitle: {
    fontSize: SIZES.heading,
    fontWeight: "600",
    marginBottom: SPACING.md,
  },
  // Fixed square frame so every picture is shown at the same size, centered,
  // whatever its original shape.
  imageFrame: {
    width: "75%",
    aspectRatio: 1,
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius_container / 2,
    padding: SPACING.md,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    marginBottom: SPACING.md,
  },
  image: {
    width: "100%",
    height: "100%",
  },
  modalDescription: {
    fontSize: SIZES.body,
    textAlign: "center",
    marginBottom: SPACING.xl,
  },
});

import React, { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import { COLORS } from "../components/theme";
import BackButton from "../components/BackButton";

// placeholder astronaut file
const DEFAULT_MODEL_URL = "https://cdn.tinyglb.com/models/9fcd353bf4be439ea2191fe37652835d.glb";

const buildHtml = (modelURL) => `
<!DOCTYPE html>
<html>
<head>
    <meta name="viewport" content="width-device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
    <script type="module" src="https://unpkg.com/@google/model-viewer@3.5.0/dist/model-viewer.min.js"></script>
    <style>
        body, html {
            margin: 0;
            padding: 0;
            width: 100%;
            height: 100%;
            overflow: hidden;
            background-color: transparent;
        }
        model-viewer {
            width: 100%;
            height: 100%;
        }
    </style>
</head>
<body>
    <model-viewer
        id="mv"
        src="${String(modelURL).replace(/"/g, "%22")}"
        camera-controls
        auto-rotate
        shadow-intensity="1"
        alt="3D model of the artifact">
    </model-viewer>
    <script>
        var mv = document.getElementById("mv");
        mv.addEventListener("load", function () {
            window.ReactNativeWebView.postMessage("loaded");
        });
        mv.addEventListener("error", function () {
            window.ReactNativeWebView.postMessage("error");
        });
    </script>
</body>
</html>
`;


const Viewer = ({ navigation, route }) => {
  // Optional params sent by the screen that navigates here.
  const modelUrl = route?.params?.modelUrl || DEFAULT_MODEL_URL;
  const title = route?.params?.title;
  const [status, setStatus] = useState("loading"); // loading | ready | error

  return (
    <View style={styles.container}>
      <BackButton
        style={styles.backButton}
        backgroundColor={COLORS.beige}
        onPress={() => navigation.goBack()}
      />
      {title ? <Text style={styles.title}>{title}</Text> : null}

      <View style={styles.viewerArea}>
        <WebView
          originWhitelist={["*"]}
          source={{ html: buildHtml(modelUrl) }}
          style={styles.webview}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          scrollEnabled={false}
          onMessage={(e) =>
            setStatus(e.nativeEvent.data === "error" ? "error" : "ready")
          }
          onError={() => setStatus("error")}
          onHttpError={() => setStatus("error")}
        />
        {status === "loading" && (
          <View style={styles.overlay} pointerEvents="none">
            <ActivityIndicator size="large" color={COLORS.navy} />
          </View>
        )}
        {status === "error" && (
          <View style={styles.overlay} pointerEvents="none">
            <Text style={styles.errorText}>3D model unavailable</Text>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.beige,
  },
  backButton: {
    marginTop: 50,
    marginLeft: 30,
    marginBottom: 10,
  },
  title: {
    fontSize: 32,
    textAlign: "center",
    color: COLORS.navy,
    marginBottom: 10,
  },
  viewerArea: {
    flex: 1,
  },
  webview: {
    flex: 1,
    backgroundColor: "transparent",
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  errorText: {
    fontSize: 16,
    color: COLORS.navy,
  },
});

export default Viewer;
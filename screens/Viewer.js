import { useRef } from "react";
import { View, StyleSheet } from "react-native";
import { WebView } from "react-native-webview";

const Viewer = () => {
    const webViewRef = useRef(null);

    const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
        <script type="module" src="https://unpkg.com/@google/model-viewer/dist/model-viewer.min.js"></script>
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
        src="https://cdn.tinyglb.com/models/9fcd353bf4be439ea2191fe37652835d.glb"
        camera-controls
        shadow-intensity="1">
        </model-viewer>
    </body>
    </html>
    `;

    return (
        <View style={styles.container}>
        <WebView
            ref={webViewRef}
            originWhitelist={["*"]}
            source={{ html: htmlContent }}
            style={styles.webview}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            scrollEnabled={false}
        />
        </View>
    );
    };

    const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: "#fff",
    },
    webview: {
        flex: 1,
    },
    });

export default Viewer;
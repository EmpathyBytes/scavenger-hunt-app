import { useEffect, useMemo, useRef, useState } from "react";
import { View, StyleSheet, ActivityIndicator } from "react-native";
import { WebView } from "react-native-webview";
import BasicButton from "../components/BasicButton";

const R2_BASE_URL = "https://pub-6bd37d191133487189e31783feee8b19.r2.dev";
const MODELS = [
    "Bookend2",
    "BuzzPlaque",
    "ashtray",
    "band_uniform",
    "football2",
    "left_converse",
    "modelairplane",
];

const Viewer = () => {
    const webViewRef = useRef(null);
    const [index, setIndex] = useState(0);
    const [isWebViewReady, setIsWebViewReady] = useState(false);
    const [isLoading, setIsLoading] = useState(true);

    const htmlContent = useMemo(() => {
        return `
        <!DOCTYPE html>
        <html>
        <head>
            <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
            <script type="module" src="https://cdn.jsdelivr.net/npm/@google/model-viewer/dist/model-viewer.min.js"></script>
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
                    display: block;
                }
            </style>
        </head>
        <body>
            <model-viewer
                id="mv"
                src="${R2_BASE_URL}/${MODELS[0]}.glb"
                loading="eager"
                reveal="auto"
                camera-controls
                shadow-intensity="1">
            </model-viewer>
            <script>
                const mv = document.getElementById("mv");

                function notifyRN(payload) {
                    window.ReactNativeWebView?.postMessage(JSON.stringify(payload));
                }

                mv.addEventListener("load", () => {
                    notifyRN({ type: "model-loaded" });
                });

                mv.addEventListener("error", () => {
                    notifyRN({ type: "model-error" });
                });

                window.setModelSrc = function(url) {
                    if (mv && mv.getAttribute("src") !== url) {
                        notifyRN({ type: "model-loading" });
                        mv.setAttribute("src", url);
                    }
                };
            </script>
        </body>
        </html>
        `;
    }, []);

    useEffect(() => {
        if (!isWebViewReady || !webViewRef.current) return;
        const nextUrl = `${R2_BASE_URL}/${MODELS[index]}.glb`;
        setIsLoading(true);
        webViewRef.current.injectJavaScript(`
            window.setModelSrc && window.setModelSrc(${JSON.stringify(nextUrl)});
            true;
        `);
    }, [index, isWebViewReady]);

    const handleWebViewMessage = (event) => {
        try {
            const data = JSON.parse(event.nativeEvent.data);
            if (data.type === "model-loading") {
                setIsLoading(true);
            } else if (data.type === "model-loaded" || data.type === "model-error") {
                setIsLoading(false);
            }
        } catch {
            // Ignore non-JSON messages
        }
    };

    return (
        <View style={styles.container}>
            <View style={styles.webview}>
                <WebView
                    ref={webViewRef}
                    originWhitelist={["*"]}
                    source={{ html: htmlContent }}
                    style={styles.webview}
                    javaScriptEnabled={true}
                    domStorageEnabled={true}
                    scrollEnabled={false}
                    onLoadEnd={() => setIsWebViewReady(true)}
                    onMessage={handleWebViewMessage}
                />

                {isLoading && (
                    <View style={styles.spinnerOverlay} pointerEvents="none">
                        <ActivityIndicator size="large" color="#000000" />
                    </View>
                )}
            </View>

            <View style={styles.view}>
                <BasicButton
                    text="<"
                    fontSize={32}
                    onPress={() =>
                        setIndex((prev) => (prev - 1 + MODELS.length) % MODELS.length)
                    }
                />
                <BasicButton
                    text=">"
                    fontSize={32}
                    onPress={() =>
                        setIndex((prev) => (prev + 1) % MODELS.length)
                    }
                />
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: "#fff",
    },
    webview: {
        flex: 4,
    },
    spinnerOverlay: {
        ...StyleSheet.absoluteFillObject,
        justifyContent: "center",
        alignItems: "center",
        backgroundColor: "rgba(255, 255, 255, 0.7)",
    },
    view: {
        flex: 1,
        flexDirection: "row",
        justifyContent: "center",
        alignItems: "center",
        gap: 50,
    },
});

export default Viewer;
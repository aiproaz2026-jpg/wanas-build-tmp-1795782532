import "@/lib/scroll-defaults";
import { initSfx } from "@/lib/sfx";
import { startQueueFlusher } from "@/lib/offline-queue";
import { UploadOverlay } from "@/components/upload-overlay";
import { initUiSounds } from "@/lib/ui-sounds";
import "@/global.css";
import { Stack } from "expo-router";
import { IncomingCallListener } from "@/components/incoming-call";
import { NotificationSoundListener } from "@/components/notification-sound";
import { CallHost } from "@/components/call-host";
import { LaunchSplash } from "@/components/launch-splash";
import { DownloadBar } from "@/components/download-bar";
import { KeyboardHeightListener } from "@/lib/keyboard-lift";
import { KbDebugBadge } from "@/components/kb-debug-badge";
import { RootOverlayHost } from "@/lib/root-overlay";
import { DialogHost } from "@/lib/dialog";
import { StatusBar } from "expo-status-bar";
import { reloadAppAsync } from "expo";
import { useCallback, useEffect, useMemo, useState } from "react";
import { I18nManager, Platform, View, useColorScheme } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import "react-native-reanimated";
import "@/lib/_core/nativewind-pressable";
import { ThemeProvider } from "@/lib/theme-provider";
import { ThemeScopeBridge } from "@/lib/theme-apply";
import { restoreLastRouteOnce } from "@/lib/last-route";
import { colors } from "@/constants/wanas";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { LanguageProvider, applyDirection } from "@/lib/i18n";
import {
  SafeAreaFrameContext,
  SafeAreaInsetsContext,
  SafeAreaProvider,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import type { EdgeInsets, Metrics, Rect } from "react-native-safe-area-context";
import { initManusRuntime, subscribeSafeAreaInsets } from "@/lib/_core/manus-runtime";
import { AuthGate } from "@/components/auth-gate";
import { MfaGate } from "@/components/mfa-gate";
import { WhatsNewSheet } from "@/components/whatsnew-sheet";
import { UpdateGate } from "@/components/update-gate";
import { WellbeingGuard } from "@/components/wellbeing-guard";
import { ErrorBoundary } from "@/components/error-boundary";
import { ScheduledMessageWorker } from "@/components/scheduled-message-worker";
import { applyCairoGlobally, useWanasFonts } from "@/lib/fonts";
import * as SecureStore from "expo-secure-store";
import { installGlobalCrashHandler, reportCrash, reportPreviousFatal } from "@/lib/crash-report";
import { markBoot, reportPreviousBoot } from "@/lib/boot-trace";
import Constants from "expo-constants";

import { friendlyError } from "@/lib/error-text";
try {
  installGlobalCrashHandler();
} catch {
  /* معالج الأخطاء اختياري — ما يمنعش الإقلاع */
}
try {
  applyCairoGlobally();
} catch {
  /* الخطوط على الويب بس */
}
try { void SplashScreen.preventAutoHideAsync().catch(() => undefined); setTimeout(() => { void SplashScreen.hideAsync().catch(() => undefined); }, 4000); } catch { /* اختياري */ }
markBoot("module");
let renderMarked = false;

/**
 * أول إطار مرسوم: أي شغل مش لازم للرسمة الأولى (شبكة/تخزين/أصوات/طابور مهام)
 * بيتأجّل لحد ما الواجهة تظهر — الإقلاع بيبقى أسرع والـJS thread ما بيتزاحمش على
 * أول رسمة. بيرجّع دالة إلغاء، وأي خطأ في الشغل المؤجّل ما يوقفش التطبيق.
 */
function afterFirstPaint(task: () => void | (() => void), delayMs = 0): () => void {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cleanup: void | (() => void);
  const frame = requestAnimationFrame(() => {
    if (cancelled) return;
    timer = setTimeout(() => {
      if (cancelled) return;
      try {
        cleanup = task();
      } catch {
        /* الشغل المؤجّل اختياري — ما يمنعش التطبيق */
      }
    }, delayMs);
  });
  return () => {
    cancelled = true;
    cancelAnimationFrame(frame);
    if (timer) clearTimeout(timer);
    if (typeof cleanup === "function") cleanup();
  };
}

const DEFAULT_WEB_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const DEFAULT_WEB_FRAME: Rect = { x: 0, y: 0, width: 0, height: 0 };

export const unstable_settings = {
  anchor: "(tabs)",
};

export default function RootLayout() {
  if (!renderMarked) {
    renderMarked = true;
    markBoot("render");
  }

  // Load Cairo in the background; app routing must not wait for font loading.
  useWanasFonts();
  const scheme = useColorScheme();

  // الاتجاه: بيتظبط حسب لغة الواجهة المحفوظة (الافتراضي عربي = RTL). على أندرويد التغيير بياخد أثره بعد إعادة فتح التطبيق.
  useEffect(() => {
    if (Platform.OS === "web") return;
    void (async () => {
      try {
        const stored = (await AsyncStorage.getItem("wanas.ui.lang")) || "ar";
        if (applyDirection(stored)) {
          // الاتجاه الأصلي اتغيّر دلوقتي: نعيد التشغيل مرة (بحد أقصى مرتين) عشان يتطبّق فورًا من غير ما المستخدم يقفل ويفتح
          const n = Number((await AsyncStorage.getItem("wanas.dir.fix")) || "0");
          if (n < 2) {
            await AsyncStorage.setItem("wanas.dir.fix", String(n + 1));
            await reloadAppAsync("layout direction");
          }
        }
      } catch {
        /* اختياري */
      }
    })();
  }, []);

  // علامة تشغيل: بتتسجل على السيرفر أول ما الـJS يشتغل، عشان نعرف من بعيد
  // لو التطبيق بيقفل قبل ما الـJS يبدأ (كراش نيتف) ولا بعده.
  // مؤجّلة بعد أول رسمة: طلب شبكة + قراءة SecureStore مش لازمین للواجهة.
  useEffect(() => afterFirstPaint(() => { try { require("@/lib/rt").initRt(); } catch { /* الريل تايم اختياري */ } }, 1500), []);
  useEffect(() => afterFirstPaint(() => { initSfx(); try { const m = require("@/lib/ui-sounds") as { isUiSoundsEnabled: () => boolean; isUiSoundQuiet: () => boolean }; require("@/lib/sfx").setSfxEnabled(m.isUiSoundsEnabled()); require("@/lib/sfx").setSfxQuiet(m.isUiSoundQuiet()); } catch { /* اختياري */ } }, 600), []);
  useEffect(() => afterFirstPaint(() => {
    void (async () => {
      try {
        const key = "wanas_boot_marker_v1";
        if ((await SecureStore.getItemAsync(key)) === "1") return;
        await SecureStore.setItemAsync(key, "1");
        await reportCrash({ phase: "launch", message: `boot-ok ${Constants.expoConfig?.version ?? ""}` });
      } catch {
        /* اختياري */
      }
    })();
  }, 500), []);
  const initialInsets = initialWindowMetrics?.insets ?? DEFAULT_WEB_INSETS;
  const initialFrame = initialWindowMetrics?.frame ?? DEFAULT_WEB_FRAME;
  const [insets, setInsets] = useState<EdgeInsets>(initialInsets);
  const [frame, setFrame] = useState<Rect>(initialFrame);

  // بلاغات التشغيل السابق: لو التطبيق قفل قبل ما يوصل «ready» أو سجّل خطأ قاتل،
  // بنبعته للسيرفر دلوقتي — التشغيل اللي بيموت مش بيلحق يبعت حاجة بنفسه.
  // البلاغات مؤجّلة بعد أول رسمة (طلبين شبكة) لكن علامة «mounted» فورًا.
  useEffect(() => {
    markBoot("mounted");
    const t = setTimeout(() => markBoot("ready"), 3000);
    const stopReports = afterFirstPaint(() => {
      void reportPreviousBoot();
      void reportPreviousFatal();
    }, 900);
    return () => {
      clearTimeout(t);
      stopReports();
    };
  }, []);

  // أصوات الواجهة وطابور المهام المؤجّلة: مش لازمین لأول رسمة، وطابور المهام
  // بيعمل قراءة تخزين وطلب شبكة — بيتأجّلوا لحظة بسيطة بعد ظهور الواجهة.
  useEffect(() => afterFirstPaint(() => {
    try {
      initUiSounds();
    } catch {
      /* الأصوات اختيارية */
    }
    try {
      return startQueueFlusher();
    } catch {
      return undefined;
    }
  }, 250), []);

  // استرجاع آخر تبويب: من غير هوكات جوه الجذر (كان بيعمل حلقة تحديث ويقفل التطبيق)
  useEffect(() => afterFirstPaint(() => {
    void restoreLastRouteOnce();
  }, 900), []);

  useEffect(() => afterFirstPaint(() => {
    try {
      initManusRuntime();
    } catch (error) {
      void reportCrash({
        phase: "launch",
        message: friendlyError(error, "initManusRuntime failed"),
        stack: error instanceof Error ? error.stack : null,
      });
    }
  }, 700), []);

  const handleSafeAreaUpdate = useCallback((metrics: Metrics) => {
    setInsets(metrics.insets);
    setFrame(metrics.frame);
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const unsubscribe = subscribeSafeAreaInsets(handleSafeAreaUpdate);
    return () => unsubscribe();
  }, [handleSafeAreaUpdate]);


  // Ensure minimum 8px padding for top and bottom on mobile
  const providerInitialMetrics = useMemo(() => {
    const metrics = initialWindowMetrics ?? { insets: initialInsets, frame: initialFrame };
    return {
      ...metrics,
      insets: {
        ...metrics.insets,
        top: Math.max(metrics.insets.top, 16),
        bottom: Math.max(metrics.insets.bottom, 12),
      },
    };
  }, [initialInsets, initialFrame]);

  const content = (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* KeyboardProvider: الطبقة الأصلية اللي بتوصل قياسات الكيبورد (بما فيها edge-to-edge على أندرويد ١٥+) */}
      <KeyboardProvider>
          <KeyboardHeightListener />
          <KbDebugBadge />
          <LaunchSplash />
          {/* Default to hiding native headers so raw route segments don't appear (e.g. "(tabs)", "products/[id]"). */}
          {/* If a screen needs the native header, explicitly enable it and set a human title via Stack.Screen options. */}
            <UpdateGate>
            <AuthGate>
              <MfaGate>
              <WellbeingGuard>
                <IncomingCallListener />
        <NotificationSoundListener />
                <CallHost />
                <Stack screenOptions={{ headerShown: false, animation: I18nManager.isRTL ? "slide_from_left" : "slide_from_right", animationDuration: 260, gestureEnabled: true }}>
                  <Stack.Screen name="(tabs)" />
                  <Stack.Screen name="auth" options={{ presentation: "fullScreenModal" }} />
                  <Stack.Screen name="verify-email" options={{ presentation: "fullScreenModal" }} />
                  <Stack.Screen name="forgot-password" options={{ presentation: "fullScreenModal" }} />
                  <Stack.Screen name="oauth/callback" />
                  <Stack.Screen name="auth-callback" />
                </Stack>
                <RootOverlayHost />
                <ScheduledMessageWorker />
              </WellbeingGuard>
              </MfaGate>
            </AuthGate>
            <UploadOverlay />
            </UpdateGate>
          <DownloadBar />
          <WhatsNewSheet />
          <DialogHost />
          <StatusBar style="auto" />
      </KeyboardProvider>
    </GestureHandlerRootView>
  );

  const shouldOverrideSafeArea = Platform.OS === "web";

  const tree = shouldOverrideSafeArea ? (
    <ThemeProvider>
      <ThemeScopeBridge />
      
      <LanguageProvider>
        <SafeAreaProvider initialMetrics={providerInitialMetrics}>
          <SafeAreaFrameContext.Provider value={frame}>
            <SafeAreaInsetsContext.Provider value={insets}>{content}</SafeAreaInsetsContext.Provider>
          </SafeAreaFrameContext.Provider>
        </SafeAreaProvider>
      </LanguageProvider>
    </ThemeProvider>
  ) : (
    <ThemeProvider>
      <ThemeScopeBridge />
      
      <LanguageProvider>
        <SafeAreaProvider initialMetrics={providerInitialMetrics}>{content}</SafeAreaProvider>
      </LanguageProvider>
    </ThemeProvider>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ErrorBoundary>{tree}</ErrorBoundary>
    </View>
  );
}

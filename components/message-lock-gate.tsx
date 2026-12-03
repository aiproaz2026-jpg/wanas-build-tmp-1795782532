import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, AppState, DeviceEventEmitter, Modal, Platform, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import * as LocalAuthentication from "expo-local-authentication";
import { supabase } from "@/lib/supabase";
import { loadMessageState } from "@/lib/chat-preferences";
import { hasPin } from "@/lib/app-pin";
import { PinEntry } from "@/components/pin-lock";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { isUnlockFresh, markUnlocked, resetUnlock } from "@/lib/lock-state";

/**
 * قفل الونسة: لما «قفل الونسة» يبقى مفعّل، شاشة المحادثات والمحادثة بيتقفلوا لما التطبيق يخرج للخلفية،
 * وبيفتحوا ببصمة الإصبع. لو الجهاز مفيهوش بصمة متسجّلة، أو البصمة فشلت، بيدخل رمز PIN على طول.
 */
export function MessageLockGate({ children }: { children: ReactNode }) {
  useThemeContext();
  const [enabled, setEnabled] = useState(false);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pinSet, setPinSet] = useState(false);
  const [bioReady, setBioReady] = useState<boolean | null>(null);
  const busyRef = useRef(false);
  const enabledRef = useRef(false);
  const lockedRef = useRef(false);
  const lastUserIdRef = useRef<string | null>(null);
  const autoTriedRef = useRef(false);

  const sync = useCallback(async (userId: string | null) => {
    if (!userId) {
      enabledRef.current = false;
      lockedRef.current = false;
      lastUserIdRef.current = null;
      setEnabled(false);
      setLocked(false);
      return;
    }
    setPinSet(await hasPin());
    const state = await loadMessageState(userId);
    enabledRef.current = state.global.appLock;
    setEnabled(state.global.appLock);
    if (!state.global.appLock) {
      lockedRef.current = false;
      setLocked(false);
    } else if (!isUnlockFresh() && !lockedRef.current) {
      lockedRef.current = true;
      setLocked(true);
    }
    lastUserIdRef.current = userId;
  }, []);

  const biometricReady = useCallback(async () => {
    try {
      const hw = await LocalAuthentication.hasHardwareAsync();
      const enrolled = hw && (await LocalAuthentication.isEnrolledAsync());
      setBioReady(!!enrolled);
      return !!enrolled;
    } catch {
      setBioReady(false);
      return false;
    }
  }, []);

  const openNow = useCallback(() => {
    markUnlocked();
    lockedRef.current = false;
    setLocked(false);
    setError("");
  }, []);

  const unlock = useCallback(async () => {
    if (Platform.OS === "web" || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      if (!(await biometricReady())) {
        setError("البصمة مش متاحة على الجهاز ده — افتح برمز PIN.");
        return;
      }
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: "افتح الونسة",
        cancelLabel: "إلغاء",
        fallbackLabel: "استخدم رمز الجهاز",
        disableDeviceFallback: false,
      });
      if (result.success) openNow();
      else if (result.error !== "user_cancel" && result.error !== "system_cancel" && result.error !== "app_cancel") {
        setError("ما قدرناش نتحقق من البصمة. افتح برمز PIN.");
      }
    } catch {
      setError("البصمة مش متاحة. افتح برمز PIN.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [biometricReady, openNow]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const { data } = await supabase.auth.getUser();
      if (active) await sync(data.user?.id ?? null);
    };
    void refresh();
    const auth = supabase.auth.onAuthStateChange((_event, session) => {
      void sync(session?.user?.id ?? null);
    });
    const stateSubscription = DeviceEventEmitter.addListener("wanas:messaging-state", (event: { userId?: string }) => {
      void sync(event?.userId ?? null);
    });
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        resetUnlock();
        autoTriedRef.current = false;
        if (enabledRef.current) {
          lockedRef.current = true;
          setLocked(true);
        }
      } else if (state === "active" && lockedRef.current) {
        void unlock();
      }
    });
    return () => {
      active = false;
      auth.data.subscription.unsubscribe();
      stateSubscription.remove();
      appState.remove();
    };
  }, [sync, unlock]);

  // أول ما القفل يظهر: جرّب البصمة مرة واحدة أوتوماتيك، ولو مش متاحة اسأل على PIN على طول.
  useEffect(() => {
    if (!enabled || !locked || autoTriedRef.current) return;
    autoTriedRef.current = true;
    void (async () => {
      const ready = await biometricReady();
      if (ready) void unlock();
    })();
  }, [biometricReady, enabled, locked, unlock]);

  const visible = enabled && locked && Platform.OS !== "web";
  const usePin = pinSet && bioReady === false;

  return (
    <>
      {children}
      <Modal visible={visible} animationType="fade" onRequestClose={() => undefined}>
        <View style={s.screen}>
          <View style={s.badge}>
            <Ionicons name="lock-closed" size={30} color={colors.goldText} />
          </View>
          <Text style={s.title}>الونسة مقفولة</Text>
          <Text style={s.subtitle}>
            {bioReady === false ? "افتحها برمز PIN." : pinSet ? "افتحها ببصمة الإصبع أو رمز PIN." : "افتحها ببصمة الإصبع أو رمز قفل الجهاز."}
          </Text>
          {!!error && <Text style={s.error}>{error}</Text>}
          {pinSet && (usePin || !!error) && <PinEntry onOk={openNow} />}
          {bioReady !== false && (
            <Pressable disabled={busy} onPress={() => void unlock()} style={s.button}>
              {busy ? <ActivityIndicator color={colors.ink} /> : (
                <View style={s.btnRow}>
                  <Ionicons name="finger-print" size={19} color={colors.ink} />
                  <Text style={s.buttonText}>افتح بالبصمة</Text>
                </View>
              )}
            </Pressable>
          )}
          {pinSet && !usePin && !error && <Text style={s.hint}>أو اكتب رمز PIN تحت</Text>}
        </View>
      </Modal>
    </>
  );
}

const s = themedStyles(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, alignItems: "center", justifyContent: "center", padding: 26 },
  badge: { width: 76, height: 76, borderRadius: 24, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.gold, alignItems: "center", justifyContent: "center", marginBottom: 22 },
  title: { color: colors.text, fontSize: 22, fontFamily: "Cairo_700Bold", fontWeight: "800", textAlign: "center" },
  subtitle: { color: colors.muted, fontSize: 14, textAlign: "center", marginTop: 8, lineHeight: 22 },
  error: { color: colors.red, fontSize: 12.5, textAlign: "center", marginTop: 14 },
  button: { marginTop: 22, minWidth: 200, minHeight: 50, borderRadius: 16, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center", padding: 12 },
  btnRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  buttonText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "800", fontSize: 15 },
  hint: { color: colors.muted, fontSize: 12, marginTop: 14 },
}));

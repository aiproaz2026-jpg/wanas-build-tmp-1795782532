import React, { useEffect, useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Pressable } from "@/components/sound-pressable";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { tr } from "@/lib/i18n-runtime";
import { installedVersion } from "@/lib/app-update";
import { themedStyles } from "@/lib/theme-runtime";

const KEY = "wanas.whatsnew.seen-version";
type IconName = React.ComponentProps<typeof Ionicons>["name"];
const ITEMS: { icon: IconName; title: string; text: string }[] = [
  { icon: "notifications-outline", title: "الإشعارات", text: "الإشعارات بتوصلك والتطبيق مقفول، وفيه زرار «ابعتلي إشعار تجربة» في الإعدادات." },
  { icon: "chatbubbles-outline", title: "الونسة لايف", text: "قايمة الرسايل بتتحدّث لوحدها، وبتشوف «يكتب الآن» وعدّادات جديدة على التبويبات." },
  { icon: "search-outline", title: "بحث جوه المحادثة", text: "دوّر على أي رسالة جوه الونسة." },
  { icon: "ellipse-outline", title: "حلقة القصة", text: "الحلقة حوالين الصورة بتظهر بس لما يكون عنده قصة، ولونها حسب الجمهور." },
  { icon: "arrow-up-circle-outline", title: "تحديث التطبيق", text: "من الإعدادات تعرف لو فيه نسخة جديدة وتنزّلها." },
];

/** شاشة «إيه الجديد» مرة واحدة بعد كل تحديث. */
export function WhatsNewSheet() {
  const insets = useSafeAreaInsets();
  const [show, setShow] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      const cur = installedVersion();
      const seen = await AsyncStorage.getItem(KEY).catch(() => null);
      if (seen === cur) return;
      if (!seen) {
        // تثبيت جديد: ما نعرضش. مستخدم قديم عنده جلسة: نعرض.
        const { data } = await supabase.auth.getSession();
        if (!data.session) { await AsyncStorage.setItem(KEY, cur).catch(() => undefined); return; }
      }
      if (live) setShow(true);
    })();
    return () => { live = false; };
  }, []);
  const close = () => { setShow(false); void AsyncStorage.setItem(KEY, installedVersion()).catch(() => undefined); };
  if (!show) return null;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <View style={s.backdrop}>
        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
          <View style={s.grab} />
          <Text style={s.title}>{tr("إيه الجديد في ونس")} {installedVersion()}</Text>
          <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: 12 }}>
            {ITEMS.map((it) => (
              <View key={it.title} style={s.row}>
                <View style={s.iconBox}><Ionicons name={it.icon} size={20} color={colors.goldText} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.rowTitle}>{tr(it.title)}</Text>
                  <Text style={s.rowText}>{tr(it.text)}</Text>
                </View>
              </View>
            ))}
          </ScrollView>
          <Pressable style={s.btn} onPress={close}><Text style={s.btnTx}>{tr("تمام")}</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}

const s = themedStyles(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, gap: 14 },
  grab: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border },
  title: { color: colors.text, fontSize: 18, fontFamily: "Cairo_900Black", textAlign: "center" },
  row: { flexDirection: "row-reverse", gap: 12, alignItems: "flex-start" },
  iconBox: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.goldSoft, alignItems: "center", justifyContent: "center" },
  rowTitle: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", textAlign: "right" },
  rowText: { color: colors.muted, fontSize: 12.5, lineHeight: 20, textAlign: "right" },
  btn: { backgroundColor: colors.gold, minHeight: 50, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  btnTx: { color: colors.ink, fontFamily: "Cairo_700Bold", fontSize: 15 },
}));

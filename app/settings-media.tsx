import React from "react";
import { useContentPrefs } from "@/lib/content-prefs";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { setMediaPrefs, useMediaPrefs } from "@/lib/media-prefs";
import { supabase } from "@/lib/supabase";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

/** إعدادات التشغيل والبيانات: تشغيل تلقائي (مفتاح رئيسي + واي فاي فقط)، توفير البيانات، جودة الصور والفيديو. */
export default function MediaSettingsScreen() {
  useThemeContext();
  const router = useRouter();
  const p = useMediaPrefs();
  const cm = useContentPrefs("messages");
  const ps = useContentPrefs("posts");
  const [wr, setWr] = React.useState(true);
  const [otd, setOtd] = React.useState(true);
  React.useEffect(() => {
    void (async () => {
      const uid = (await supabase.auth.getUser()).data.user?.id;
      if (!uid) return;
      const a = await supabase.from("weekly_recap_prefs").select("enabled").eq("user_id", uid).maybeSingle();
      const b = await supabase.from("on_this_day_prefs").select("enabled").eq("user_id", uid).maybeSingle();
      setWr(a.data?.enabled ?? true); setOtd(b.data?.enabled ?? true);
    })();
  }, []);
  const Sw = ({ value, onChange, disabled }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => (
    <Switch value={value} disabled={disabled} onValueChange={onChange} trackColor={{ true: colors.gold, false: colors.border }} thumbColor={value ? colors.ink : colors.text} />
  );
  return (
    <ScreenShell>
      <View style={styles.top}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)"))} hitSlop={12}>
          <Ionicons name="arrow-forward" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>التشغيل والبيانات</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }}>
        <Text style={styles.sec}>التشغيل التلقائي</Text>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>تشغيل الفيديو تلقائيًا</Text>
              <Text style={styles.hint}>بيشتغل كتم، والفيديو الأكثر ظهورًا بس، وضغطة = صوت أو ملء الشاشة.</Text>
            </View>
            <Sw value={p.autoplay && !p.dataSaver} disabled={p.dataSaver} onChange={(v) => void setMediaPrefs({ autoplay: v })} />
          </View>
          <View style={[styles.row, styles.sub, !p.autoplay && { opacity: 0.45 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>على الواي فاي بس</Text>
              <Text style={styles.hint}>مش هيشتغل تلقائي على بيانات الموبايل.</Text>
            </View>
            <Sw value={p.wifiOnly} disabled={!p.autoplay || p.dataSaver} onChange={(v) => void setMediaPrefs({ wifiOnly: v })} />
          </View>
        </View>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>الفيديو التالي تلقائيًا</Text>
              <Text style={styles.hint}>في تبويب الفيديو، لما فيديو يخلص بننزل للتالي. مقفول افتراضيًا، والفيديو بيقف في آخره.</Text>
            </View>
            <Sw value={p.autoNext} onChange={(v) => void setMediaPrefs({ autoNext: v })} />
          </View>
        </View>
        <Text style={styles.sec}>توفير البيانات</Text>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>وضع توفير البيانات</Text>
              <Text style={styles.hint}>من غير تشغيل تلقائي ولا تحميل مسبق، والصور بتتحمّل بضغطة «حمّل الأصلية». مفيش ضغط للجودة.</Text>
            </View>
            <Sw value={p.dataSaver} onChange={(v) => void setMediaPrefs({ dataSaver: v })} />
          </View>
        </View>
        <Text style={styles.sec}>جودة عرض الفيديو</Text>
        <View style={styles.card}>
          {([["auto", "تلقائي (الافتراضي)", "واي فاي = 720p، بيانات الموبايل = 480p. الصور بتتحمّل كاملة."], ["original", "الأصلي دايمًا", "أعلى جودة، بيستهلك نت أكتر."], ["720", "720p", "توازن بين الجودة والنت."], ["480", "480p", "الأخف — مناسب للبيانات الضعيفة."]] as const).map(([k, l, h]) => (
            <Pressable key={k} style={styles.row} onPress={() => void setMediaPrefs({ quality: k })} accessibilityRole="radio" accessibilityState={{ selected: p.quality === k }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{l}</Text>
                <Text style={styles.hint}>{h}</Text>
              </View>
              <Ionicons name={p.quality === k ? "radio-button-on" : "radio-button-off"} size={22} color={colors.goldText} />
            </Pressable>
          ))}
        </View>
        <Text style={styles.sec}>ترتيب الأخبار</Text>
        <View style={styles.card}>
          {([["recent", "الأحدث أولًا (الافتراضي)", "المنشورات بترتيب وقتها بالظبط."], ["suggested", "مقترح", "بنرفع المنشورات اللي عليها تفاعل أكتر وأحدث."]] as const).map(([k, l, h]) => (
            <Pressable key={k} style={styles.row} onPress={() => void setMediaPrefs({ feedOrder: k })} accessibilityRole="radio" accessibilityState={{ selected: p.feedOrder === k }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{l}</Text>
                <Text style={styles.hint}>{h}</Text>
              </View>
              <Ionicons name={p.feedOrder === k ? "radio-button-on" : "radio-button-off"} size={22} color={colors.goldText} />
            </Pressable>
          ))}
        </View>
        <Text style={styles.sec}>ملخصات وذكريات</Text>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}><Text style={styles.label}>ملخص أسبوعك</Text><Text style={styles.hint}>كارت في الإشعارات بأرقام آخر 7 أيام.</Text></View>
            <Sw value={wr} onChange={(v) => { setWr(v); void supabase.rpc("set_weekly_recap", { p_enabled: v }); }} />
          </View>
          <View style={[styles.row, styles.sub]}>
            <View style={{ flex: 1 }}><Text style={styles.label}>في مثل هذا اليوم</Text><Text style={styles.hint}>ذكريات منشوراتك وقصصك من نفس التاريخ.</Text></View>
            <Sw value={otd} onChange={(v) => { setOtd(v); void supabase.rpc("set_on_this_day", { p_enabled: v }); }} />
          </View>
          <View style={[styles.row, styles.sub]}>
            <View style={{ flex: 1 }}><Text style={styles.label}>أهم الونسات فوق</Text><Text style={styles.hint}>الونسات اللي فيها رسايل جديدة تطلع الأول (بعد المثبّتة).</Text></View>
            <Sw value={!!cm.vals.topChats} onChange={(v) => cm.set("topChats", v)} />
          </View>
          <View style={[styles.row, styles.sub]}>
            <View style={{ flex: 1 }}><Text style={styles.label}>أهم القصص الأول</Text><Text style={styles.hint}>الأصحاب اللي نازلين قصص أكتر يطلعوا الأول وسط الجديد.</Text></View>
            <Sw value={!!ps.vals.topStories} onChange={(v) => ps.set("topStories", v)} />
          </View>
        </View>
        <Text style={styles.hint}>ونس مفيهوش إعلانات خالص، لا في الأخبار ولا في أي مكان تاني.</Text>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    top: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    title: { color: colors.text, fontSize: 19, fontFamily: "Cairo_700Bold", flex: 1, textAlign: "right" },
    sec: { color: colors.muted, fontSize: 12, textAlign: "right" },
    card: { backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 6 },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, padding: 12 },
    sub: { borderTopWidth: 0.5, borderTopColor: colors.border },
    label: { color: colors.text, fontSize: 14, textAlign: "right", fontFamily: "Cairo_700Bold" },
    hint: { color: colors.muted, fontSize: 11.5, textAlign: "right", lineHeight: 17 },
  }),
);

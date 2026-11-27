import { unregisterCurrentDevice } from "@/lib/push";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ScreenShell, Avatar } from "@/components/wanas-ui";
import { VerificationBadge } from "@/components/verification-badge";
import { colors } from "@/constants/wanas";
import { cairoFonts } from "@/lib/fonts";
import { supabase } from "@/lib/supabase";
import { friendsCount, getProfile, myPages, myMedals, MEDAL_LABELS, type PageRow, type PublicProfile } from "@/lib/social";
import { signedMediaUrl } from "@/lib/media";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { UI_LANGS, useLang } from "@/lib/i18n";

/**
 * الدليل (☰) — القسم 31 من دليل الهوية، مقسّم زي ما المستخدم طلب:
 * كارت الحساب · مفاتيحك · الأصدقاء/المنشئ/المحفوظات/ذكريات ونس · الأوسمة ·
 * الإعدادات والخصوصية (مركز الأمان والبلاغات · بلّغ عن مشكلة · تواصل معنا · الخصوصية · الشروط) ·
 * المميزات الإضافية · مركز المساعدة في الآخر · تسجيل الخروج آخر الصفحة.
 * كل صف هنا بيفتح شاشة حقيقية — مفيش زر ميت.
 */
type Counts = { friends: number; saved: number; memories: number; pages: number };

export default function GuideScreen() {
  const { lang, setLang, t } = useLang();
  const router = useRouter();
  const { colorScheme, mode, setThemeMode } = useThemeContext();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [pages, setPages] = useState<PageRow[]>([]);
  const [medals, setMedals] = useState<string[]>([]);
  const [counts, setCounts] = useState<Counts>({ friends: 0, saved: 0, memories: 0, pages: 0 });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) return;
      const p = await getProfile(uid);
      setProfile(p);
      if (p?.avatar_url) setAvatarUrl(p.avatar_url.startsWith("http") ? p.avatar_url : await signedMediaUrl(p.avatar_url, 3600));
      const [friends, saved, memories, myPageList, medalList] = await Promise.all([
        friendsCount(uid),
        supabase.from("saves").select("post_id", { count: "exact", head: true }).eq("user_id", uid),
        supabase.rpc("wanas_memories", { p_limit: 50 }),
        myPages(uid),
        myMedals(uid),
      ]);
      setPages(myPageList);
      setMedals(medalList.map((m) => MEDAL_LABELS[m.medal] ?? m.medal));
      setCounts({
        friends,
        saved: saved.count ?? 0,
        memories: Array.isArray(memories.data) ? memories.data.length : 0,
        pages: myPageList.length,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function signOut() {
    Alert.alert("تسجيل الخروج", "متأكد إنك عايز تخرج؟", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "اخرج",
        style: "destructive",
        onPress: async () => {
          await unregisterCurrentDevice();
          await supabase.auth.signOut();
          router.replace("/auth");
        },
      },
    ]);
  }

  const name = profile?.display_name || profile?.username || "—";
  const go = (r: string) => () => router.push(r as never);

  const tiles: { icon: IconName; label: string; badge?: string; route: string }[] = [
    { icon: "people-outline", label: "الأصدقاء", badge: counts.friends ? String(counts.friends) : undefined, route: "/friends" },
    { icon: "bookmark-outline", label: "المحفوظات", badge: counts.saved ? String(counts.saved) : undefined, route: "/saved" },
    { icon: "time-outline", label: "ذكريات ونس", badge: counts.memories ? String(counts.memories) : undefined, route: "/memories" },
    { icon: "mic-outline", label: "المجالس", route: "/(tabs)/councils" },
    { icon: "albums-outline", label: "القصص", route: "/(tabs)/stories" },
    { icon: "people-circle-outline", label: "الشّلة", route: "/squad" },
    { icon: "ribbon-outline", label: "الأوسمة", badge: medals.length ? String(medals.length) : undefined, route: "/medals" },
    { icon: "pricetags-outline", label: "الأختام", route: "/stamps" },
    { icon: "compass-outline", label: "اكتشف", route: "/discover" },
    { icon: "stats-chart-outline", label: "لوحة المنشئ", route: "/creator" },
    { icon: "happy-outline", label: "الستيكرات", route: "/stickers" },
    { icon: "cloud-download-outline", label: "تنزيل محتواي", route: "/account" },
  ];
  const themeChips: { key: "system" | "light" | "dark"; label: string }[] = [
    { key: "system", label: "حسب الجهاز" },
    { key: "light", label: t("settings.light") },
    { key: "dark", label: t("settings.dark") },
  ];
  const extras: { icon: IconName; label: string; sub: string; route: string }[] = [
    { icon: "moon-outline", label: "هدوء الصلاة", sub: "مواقيت اليوم والتقويم الهجري", route: "/prayer" },
    { icon: "moon-outline", label: "رمضان", sub: "تذكير السحور والإفطار", route: "/ramadan" },
    { icon: "gift-outline", label: "كبسولة الذكرى", sub: "رسالة لنفسك بعد سنة", route: "/capsule" },
    { icon: "heart-outline", label: "بطاقة شكر", sub: "شكر صوتي قصير لصاحب منشور", route: "/thank-card" },
    { icon: "leaf-outline", label: "حدود صحية", sub: "«ارتاح شوية» بلطف", route: "/wellbeing" },
    { icon: "sunny-outline", label: "ونسة الصباح", sub: "سؤال يومي ترد عليه بصوتك", route: "/morning" },
  ];

  return (
    <ScreenShell>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 60 }}>
        <View style={styles.topBar}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.push("/(tabs)"))} hitSlop={12}>
            <Ionicons name="close" size={26} color={colors.text} />
          </Pressable>
          <Text style={styles.title}>الدليل والإعدادات</Text>
        </View>

        {loading && <ActivityIndicator color={colors.goldText} />}

        <Pressable style={styles.accountCard} onPress={go("/(tabs)/profile")}>
          {avatarUrl ? <Image source={{ uri: avatarUrl }} style={styles.avatarImg} /> : <Avatar initial={name[0]} color={colors.surface3} size={58} />}
          <View style={{ flex: 1 }}>
            <View style={styles.nameRow}>
              <Text style={styles.accountName}>{name}</Text>
              {profile?.is_verified ? <VerificationBadge tone={profile.verification_tone ?? "yellow"} size={16} /> : null}
            </View>
            <Text style={styles.accountHandle}>@{profile?.username ?? "—"}</Text>
          </View>
          <Ionicons name="chevron-back" size={18} color={colors.muted} />
        </Pressable>

        <Text style={styles.sectionLabel}>أقسام ونس</Text>
        <View style={styles.grid}>
          {tiles.map((x) => (
            <Pressable key={x.route + x.label} style={styles.tile} onPress={go(x.route)} accessibilityLabel={x.label}>
              <View style={styles.tileIcon}>
                <Ionicons name={x.icon} size={22} color={colors.goldText} />
                {!!x.badge && <View style={styles.tileBadge}><Text style={styles.tileBadgeText}>{x.badge}</Text></View>}
              </View>
              <Text numberOfLines={1} style={styles.tileLabel}>{x.label}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionLabel}>صفحاتي</Text>
        <Group>
          <Row icon="add-circle-outline" label="أنشئ صفحة على ونس" onPress={go("/page/new")} gold />
          {pages.map((pg) => (
            <Row key={pg.id} icon="flag-outline" label={`صفحة: ${pg.name}`} value={`@${pg.handle}`} onPress={go(`/page/${pg.id}`)} />
          ))}
        </Group>

        <Text style={styles.sectionLabel}>المظهر واللغة</Text>
        <Group>
          <View style={styles.block}>
            <View style={styles.blockHead}>
              <Ionicons name={colorScheme === "dark" ? "moon-outline" : "sunny-outline"} size={20} color={colors.goldText} />
              <Text style={styles.rowLabel}>{t("settings.appearance")}</Text>
            </View>
            <View style={styles.chipsRow}>
              {themeChips.map((c) => (
                <Pressable key={c.key} accessibilityRole="button" onPress={() => setThemeMode(c.key)} style={[styles.themeChip, mode === c.key && styles.themeChipActive]}>
                  <Text style={[styles.themeChipText, mode === c.key && { color: colors.ink }]}>{c.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View style={styles.block}>
            <View style={styles.blockHead}>
              <Ionicons name="language-outline" size={20} color={colors.goldText} />
              <Text style={styles.rowLabel}>{t("settings.language")}</Text>
            </View>
            <Text style={styles.langHint}>{t("settings.languageHint")}</Text>
            <View style={styles.chipsRow}>
              {UI_LANGS.map((l) => (
                <Pressable key={l.code} accessibilityRole="button" onPress={() => void setLang(l.code)} style={[styles.themeChip, lang === l.code && styles.themeChipActive]}>
                  <Text style={[styles.themeChipText, lang === l.code && { color: colors.ink }]}>{l.native}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          <Row icon="language-outline" label="فصحى ↔ عامية (اللغات والترجمة)" onPress={go("/dialect")} />
        </Group>

        <Text style={styles.sectionLabel}>الحساب والخصوصية</Text>
        <Group>
          <Row icon="lock-closed-outline" label="الخصوصية والأمان" onPress={go("/account")} />
          <Row icon="shield-checkmark-outline" label="التوثيق" onPress={go("/verification")} />
          <Row icon="key-outline" label="التحقق بخطوتين" onPress={go("/two-factor")} />
          <Row icon="ban-outline" label="المحظورون والمكتومون" onPress={go("/safety")} />
        </Group>

        <Text style={styles.sectionLabel}>الإشعارات والأصوات</Text>
        <Group>
          <Row icon="notifications-outline" label="الإشعارات" onPress={go("/notifications")} />
          <Row icon="volume-high-outline" label="الأصوات والاهتزاز" onPress={go("/sounds")} />
          <Row icon="moon-outline" label="الوضع الهادئ" onPress={go("/quiet-mode")} />
          <Row icon="call-outline" label="إعدادات المكالمات" onPress={go("/call-settings")} />
        </Group>

        <Text style={styles.sectionLabel}>الوسائط والبيانات</Text>
        <Group>
          <Row icon="play-circle-outline" label="التشغيل والجودة وتوفير البيانات" onPress={go("/settings-media")} />
          <Row icon="cloud-download-outline" label="تنزيل بياناتي ومحتواي" onPress={go("/account")} />
        </Group>

        <Text style={styles.sectionLabel}>مميزات إضافية</Text>
        <Group>
          {extras.map((x) => <Row key={x.route} icon={x.icon} label={x.label} sub={x.sub} onPress={go(x.route)} />)}
        </Group>

        <Text style={styles.sectionLabel}>المساعدة وعن ونس</Text>
        <Group>
          <Row icon="help-circle-outline" label="مركز المساعدة والأسئلة الشائعة" onPress={go("/help")} />
          <Row icon="book-outline" label="قاموس ونس" onPress={go("/glossary")} />
          <Row icon="shield-outline" label="مركز الأمان والبلاغات" onPress={go("/safety")} />
          <Row icon="flag-outline" label="بلّغ عن مشكلة" onPress={go("/support?mode=bug")} />
          <Row icon="mail-outline" label="تواصل معنا" onPress={go("/support?mode=contact")} />
          <Row icon="document-text-outline" label="الشروط والخصوصية" onPress={go("/legal")} />
          <Row icon="people-circle-outline" label="قواعد المجتمع" onPress={go("/community-rules")} />
          <Row icon="arrow-up-circle-outline" label="جديد ونس: تحديث البرنامج" onPress={go("/whatsnew")} />
          <Row icon="briefcase-outline" label="لوحة الإشراف" onPress={go("/moderation")} />
        </Group>

        <Text style={styles.version}>WANAS v1.0 · مساحة آمنة للونس</Text>
        <Pressable style={styles.signOut} onPress={signOut}>
          <Text style={styles.signOutText}>تسجيل الخروج</Text>
        </Pressable>
      </ScrollView>
    </ScreenShell>
  );
}

type IconName = React.ComponentProps<typeof Ionicons>["name"];

function Group({ children }: { children: React.ReactNode }) {
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.group}>
      {items.map((c, i) => (
        <View key={i} style={i < items.length - 1 ? styles.sep : undefined}>{c}</View>
      ))}
    </View>
  );
}

function Row({ icon, label, sub, value, onPress, gold }: { icon: IconName; label: string; sub?: string; value?: string; onPress: () => void; gold?: boolean }) {
  return (
    <Pressable style={styles.row} onPress={onPress} accessibilityLabel={label}>
      <View style={styles.rowIcon}><Ionicons name={icon} size={19} color={colors.goldText} /></View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowLabel, gold && { color: colors.goldText, fontFamily: "Cairo_700Bold" }]}>{label}</Text>
        {!!sub && <Text style={styles.rowSub}>{sub}</Text>}
      </View>
      {!!value && <Text style={styles.rowValue}>{value}</Text>}
      <Ionicons name="chevron-back" size={16} color={colors.muted} />
    </Pressable>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    themeChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
    themeChipActive: { backgroundColor: colors.gold, borderColor: colors.gold },
    themeChipText: { color: colors.text, fontSize: 12, fontFamily: cairoFonts.semibold },
    topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12 },
    title: { color: colors.text, fontSize: 22, fontFamily: "Cairo_900Black", fontWeight: "900" },
    accountCard: { flexDirection: "row-reverse", alignItems: "center", gap: 14, backgroundColor: colors.surface, borderRadius: 24, padding: 16, borderWidth: 1, borderColor: colors.border },
    avatarImg: { width: 58, height: 58, borderRadius: 29 },
    nameRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
    accountName: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    accountHandle: { color: colors.muted, fontSize: 12, textAlign: "right" },
    sectionLabel: { color: colors.goldText, fontSize: 12, fontFamily: "Cairo_700Bold", textAlign: "right", marginTop: 8, paddingHorizontal: 4 },
    grid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 10 },
    tile: { width: "31.3%", backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border, alignItems: "center", gap: 8, paddingVertical: 14, paddingHorizontal: 4 },
    tileIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
    tileBadge: { position: "absolute", top: -5, left: -5, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    tileBadgeText: { color: colors.ink, fontSize: 10.5, fontFamily: "Cairo_700Bold" },
    tileLabel: { color: colors.text, fontSize: 12, fontFamily: "Cairo_600SemiBold", textAlign: "center" },
    group: { backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
    sep: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    row: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 52 },
    rowIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
    rowLabel: { color: colors.text, fontSize: 14, textAlign: "right" },
    rowSub: { color: colors.muted, fontSize: 11, textAlign: "right", marginTop: 1 },
    rowValue: { color: colors.muted, fontSize: 11.5 },
    block: { gap: 8, paddingHorizontal: 14, paddingVertical: 12 },
    blockHead: { flexDirection: "row-reverse", alignItems: "center", gap: 12 },
    chipsRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
    langHint: { color: colors.muted, fontSize: 11, textAlign: "right" },
    version: { color: colors.muted, fontSize: 11, textAlign: "center", marginTop: 6 },
    signOut: { borderWidth: 1, borderColor: colors.red, borderRadius: 16, height: 50, alignItems: "center", justifyContent: "center" },
    signOutText: { color: colors.red, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
  }),
);

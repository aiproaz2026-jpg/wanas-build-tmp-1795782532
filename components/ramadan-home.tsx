import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, TextInput } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { AppIcon } from "@/components/app-icon";
import { colors } from "@/constants/wanas";
import { themedStyles } from "@/lib/theme-runtime";
import { supabase } from "@/lib/supabase";
import { hijriDate, formatClock, methodForCountry, prayerTimes, cityTzOffset, type MethodKey } from "@/lib/prayer";
import { loadRamadanCfg, ramadanInfo, ramadanTimes, RAMADAN_DEFAULTS, type RamadanCfg } from "@/lib/ramadan";
import { RamadanTools } from "@/components/ramadan-tools";
import { useRouter, useLocalSearchParams } from "expo-router";
import { HADITH, VERSE, type Hadith } from "@/lib/hadith-data";
import { RUQYA_CHAPTER } from "@/lib/ruqya-data";
import { ISM_CHAPTER } from "@/lib/ism-data";
import { DUA_HADITHS, QURAN_DUAS_ALL } from "@/lib/deen-corpus";
import { ADHKAR as HISN_BASE } from "@/lib/adhkar-data";
import { ADHKAR_EXTRA } from "@/lib/adhkar-extra";
import { HADITH_BOOK_CHAPTERS } from "@/lib/hadith-books";
import { NAMES_ALLAH } from "@/lib/names-allah";

/** أرقام عربية-هندية محسوبة من الكود (مفيش نص ثابت محتاج ترجمة). */
const arNum = (n: number) => String(n).replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d)));
const HISN_CH = HISN_BASE.length + ADHKAR_EXTRA.length;
const HISN_ITEMS = [...HISN_BASE, ...ADHKAR_EXTRA].reduce((n, c) => n + c.items.length, 0);
const SUNNAH_CH = HADITH_BOOK_CHAPTERS.length;
const SUNNAH_ITEMS = HADITH_BOOK_CHAPTERS.reduce((n, c) => n + c.items.length, 0);

/** الفهرس بيعدّ كل حاجة موجودة فعلًا: المنتقى القديم + كل أدعية الصحيحين والسنن. */
const ALL_HADITH: Hadith[] = [...HADITH, ...DUA_HADITHS];

const CATS: { key: Hadith["cat"]; label: string }[] = [
  { key: "ramadan", label: "رمضان والصيام" },
  { key: "prayer", label: "الصلاة" },
  { key: "zakat", label: "الزكاة والصدقة" },
  { key: "quran", label: "القرآن" },
  { key: "dua", label: "الدعاء والذكر" },
  { key: "adab", label: "الأخلاق" },
];

/** تطبيع عربي للبحث: يشيل التشكيل ويوحّد الهمزات والتاء المربوطة والياء */
function normAr(t: string): string {
  return t
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
    .replace(/[\u0622\u0623\u0625\u0671]/g, "\u0627")
    .replace(/\u0649/g, "\u064A")
    .replace(/\u0629/g, "\u0647")
    .replace(/\u0640/g, "")
    .toLowerCase()
    .trim();
}

/** عدد الأيام لحد أول رمضان الجاي (حساب هجري أوفلاين + تعديل اليوم). */
function daysToRamadan(from: Date, off: -1 | 0 | 1): number {
  for (let i = 1; i < 400; i++) {
    const d = new Date(from.getTime() + i * 86400000 + off * 86400000);
    const h = hijriDate(d);
    if (h.month === 9 && h.day === 1) return i;
  }
  return 0;
}

function vRef(keys: string[]): string {
  const first = VERSE[keys[0]]?.ref ?? "";
  if (keys.length === 1) return `سورة ${first}`;
  const same = keys.every((k) => VERSE[k].ref.split(" ")[0] === first.split(" ")[0]);
  return same ? `سورة ${first.split(" ")[0]} ${keys.map((k) => VERSE[k].ref.split(" ").slice(1).join(" ")).join(" - ")}` : keys.map((k) => `سورة ${VERSE[k].ref}`).join(" · ");
}

function pad(n: number) { return String(n).padStart(2, "0"); }

/** صفحة رمضان: عدّاد، الأيام المتبقية، السحور والإفطار، ومكتبة أحاديث صحيحة مع آيات. */
export function RamadanHome() {
  const router = useRouter();
  const [cfg, setCfg] = useState<RamadanCfg>(RAMADAN_DEFAULTS);
  const [now, setNow] = useState(new Date());
  const [loc, setLoc] = useState<{ lat: number; lng: number; country: string; method: MethodKey; hanafi: boolean } | null>(null);
  const [cat, setCat] = useState<Hadith["cat"]>("ramadan");
  const qp = useLocalSearchParams<{ q?: string }>();
  const [search, setSearch] = useState(typeof qp.q === "string" ? qp.q : "");
  // البحث بيبدأ جوه التبويب اللي انت فيه، وبزرار واحد بيتوسّع لكل الأبواب
  const [allTabs, setAllTabs] = useState(false);
  const [idxOpen, setIdxOpen] = useState(false);
  const [idxQ, setIdxQ] = useState("");
  const [idxExp, setIdxExp] = useState<Record<string, boolean>>({});
  useEffect(() => { void loadRamadanCfg().then(setCfg); const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => {
    (async () => {
      let lat = 30.0444, lng = 31.2357, country = "مصر", method: MethodKey = methodForCountry("مصر"), hanafi = false;
      try {
        const { data: u } = await supabase.auth.getUser();
        if (u.user) {
          const { data: ps } = await supabase.from("prayer_settings").select("*").eq("user_id", u.user.id).maybeSingle();
          if (ps) { lat = Number(ps.latitude ?? lat); lng = Number(ps.longitude ?? lng); country = String(ps.country ?? country); method = (ps.method as MethodKey | undefined) ?? methodForCountry(country); hanafi = Number(ps.asr_madhab) === 1; }
        }
      } catch { /* الافتراضي القاهرة */ }
      setLoc({ lat, lng, country, method, hanafi });
    })();
  }, []);

  const info = ramadanInfo(now, cfg.dayOffset);
  const toStart = useMemo(() => (info.active ? 0 : daysToRamadan(now, cfg.dayOffset)), [info.active, cfg.dayOffset, now.getDate()]);
  const midnight = new Date(now); midnight.setHours(24, 0, 0, 0);
  const left = Math.max(0, midnight.getTime() - now.getTime());
  const hh = Math.floor(left / 3600000), mm = Math.floor((left % 3600000) / 60000), ss = Math.floor((left % 60000) / 1000);
  const today = loc ? ramadanTimes(now, loc.lat, loc.lng, loc.country, loc.method, loc.hanafi, cfg) : null;
  const tz = loc ? cityTzOffset(loc.country, now) : 2;
  const five = loc ? prayerTimes(now, loc.lat, loc.lng, loc.method, loc.hanafi, tz) : null;
  // الحدث الجاي: السحور (الفجر) أو الإفطار (المغرب)
  const nxt = today ? (now < today.suhoor ? { name: "نهاية السحور (الفجر)", at: today.suhoor } : now < today.iftar ? { name: "الإفطار", at: today.iftar } : null) : null;
  const rem = nxt ? Math.max(0, nxt.at.getTime() - now.getTime()) : 0;
  const rh = Math.floor(rem / 3600000), rm = Math.floor((rem % 3600000) / 60000), rs = Math.floor((rem % 60000) / 1000);
  const startDate = info.active ? new Date(now.getTime() - (info.day - 1) * 86400000) : new Date(now.getTime() + toStart * 86400000);
  const sched = loc ? Array.from({ length: 30 }, (_, i) => {
    const d = new Date(startDate.getTime() + i * 86400000);
    const t = ramadanTimes(d, loc.lat, loc.lng, loc.country, loc.method, loc.hanafi, cfg);
    return { n: i + 1, date: d.toLocaleDateString("ar-EG-u-nu-latn", { day: "numeric", month: "short" }), suhoor: formatClock(t.suhoor), iftar: formatClock(t.iftar), cur: info.active && info.day === i + 1 };
  }) : [];
  const qn = normAr(search);
  // بحث أوفلاين في النص والراوي والمصدر ورقم الحديث — بيتجاهل التشكيل والهمزات
  const hit = (h: Hadith) => normAr(h.text).includes(qn) || normAr(h.rawi).includes(qn) || normAr(h.src).includes(qn) || String(h.num).includes(qn);
  const list = qn ? ALL_HADITH.filter((h) => (allTabs || h.cat === cat) && hit(h)) : ALL_HADITH.filter((h) => h.cat === cat);
  const catLabel = CATS.find((c) => c.key === cat)?.label ?? "";

  return (
    <View style={s.wrap}>
      <View style={s.hero}>
        <AppIcon name="lantern" size={64} />
        <Text style={s.heroTitle}>{info.active ? `اليوم ${info.day} من رمضان` : "رمضان جاي"}</Text>
        {info.active ? (
          <Text style={s.heroSub}>باقي {info.daysLeft} يوم على نهاية الشهر</Text>
        ) : (
          <Text style={s.heroSub}>باقي {toStart} يوم تقريبًا على أول رمضان · {pad(hh)}:{pad(mm)}:{pad(ss)} لحد بكرة</Text>
        )}
        {nxt && info.active && (
          <View style={s.countBox}>
            <Text style={s.timeLbl}>باقي على {nxt.name}</Text>
            <Text style={s.count}>{pad(rh)}:{pad(rm)}:{pad(rs)}</Text>
          </View>
        )}
        <View style={s.timesRow}>
          <View style={s.timeBox}><AppIcon name="fajr" size={30} /><Text style={s.timeLbl}>السحور</Text><Text style={s.timeVal}>{today ? formatClock(today.suhoor) : "—"}</Text></View>
          <View style={s.timeBox}><AppIcon name="sunset" size={30} /><Text style={s.timeLbl}>الإفطار</Text><Text style={s.timeVal}>{today ? formatClock(today.iftar) : "—"}</Text></View>
        </View>
      </View>

      <Text style={s.sec}>مواقيت الصلاة النهارده</Text>
      {five && (
        <View style={s.card}>
          {([["الفجر", five.fajr], ["الظهر", five.dhuhr], ["العصر", five.asr], ["المغرب", five.maghrib], ["العشاء", five.isha]] as [string, Date][]).map(([n, d]) => (
            <View key={n} style={s.pRow}><Text style={s.pTime}>{formatClock(d)}</Text><Text style={s.pName}>{n}</Text></View>
          ))}
        </View>
      )}

      <Text style={s.sec}>إمساكية رمضان</Text>
      <View style={s.card}>
        <View style={s.pRow}><Text style={s.sHead}>الإفطار</Text><Text style={s.sHead}>السحور</Text><Text style={s.sHead}>التاريخ</Text><Text style={s.sHeadN}>اليوم</Text></View>
        {sched.map((r) => (
          <View key={r.n} style={[s.pRow, r.cur && s.curRow]}><Text style={s.sCell}>{r.iftar}</Text><Text style={s.sCell}>{r.suhoor}</Text><Text style={s.sCell}>{r.date}</Text><Text style={s.sCellN}>{r.n}</Text></View>
        ))}
      </View>

      <Text style={s.sec}>مسبحة وختمة</Text>
      <RamadanTools />
      <Text style={s.sec}>الأذكار والأدعية</Text>
      <Pressable style={[s.card, { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }]} onPress={() => router.push("/adhkar" as never)} accessibilityLabel="الأذكار">
        <Text style={s.sec}>الأذكار — حصن المسلم</Text>
        <Text style={s.note}>{`${arNum(HISN_CH)} باب · ${arNum(HISN_ITEMS)} ذكر` /* i18n-ignore */}</Text>
      </Pressable>
      <Pressable style={[s.card, { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }]} onPress={() => router.push("/adhkar?sec=quran" as never)} accessibilityLabel="أدعية الأنبياء من القرآن">
        <Text style={s.sec}>أدعية الأنبياء من القرآن</Text>
        <Text style={s.note}>{`${arNum(QURAN_DUAS_ALL.length)} آية بسورة ورقم` /* i18n-ignore */}</Text>
      </Pressable>
      <Pressable style={[s.card, { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }]} onPress={() => router.push("/ruqya" as never)} accessibilityLabel="الرقية الشرعية">
        <Text style={s.sec}>الرقية الشرعية</Text>
        <Text style={s.note}>{`${arNum(RUQYA_CHAPTER.items.length)} ذكر بإسناد` /* i18n-ignore */}</Text>
      </Pressable>
      <Pressable style={[s.card, { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }]} onPress={() => router.push("/ism" as never)} accessibilityLabel="أحاديث اسم الله الأعظم">
        <Text style={s.sec}>أحاديث اسم الله الأعظم</Text>
        <Text style={s.note}>{`${arNum(ISM_CHAPTER.items.length)} حديث بإسناده ودرجته` /* i18n-ignore */}</Text>
      </Pressable>
      <Pressable style={[s.card, { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }]} onPress={() => router.push("/adhkar?sec=hadith" as never)} accessibilityLabel="أدعية من السنة النبوية">
        <Text style={s.sec}>أدعية من السنة النبوية</Text>
        <Text style={s.note}>{`${arNum(SUNNAH_ITEMS)} حديث · ${arNum(SUNNAH_CH)} باب` /* i18n-ignore */}</Text>
      </Pressable>

      <Pressable style={[s.card, { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }]} onPress={() => router.push("/names" as never)} accessibilityLabel="أسماء الله الحسنى">
        <Text style={s.sec}>أسماء الله الحسنى</Text>
        <Text style={s.note}>{`${arNum(NAMES_ALLAH.length)} اسم · ابن ماجه ٣٨٦١` /* i18n-ignore */}</Text>
      </Pressable>
      <Text style={s.sec}>مكتبة الأحاديث الصحيحة</Text>
      <Text style={s.note}>أحاديث صحيحة أو حسنة بس من صحيح البخاري ومسلم وأبي داود (بتصحيح الألباني)، متحقق منها في الدرر السنية مع الحكم.</Text>
      <Pressable onPress={() => setIdxOpen((v) => !v)} style={s.idxBtn} accessibilityRole="button" accessibilityLabel="فهرس الأحاديث">
        <AppIcon name="list" size={18} />
        <Text style={s.idxBtnTx}>{idxOpen ? "اقفل الفهرس" : "الفهرس · كل الأبواب والأحاديث بأرقامها"}</Text>
        <AppIcon name={idxOpen ? "chevron-up" : "chevron-down"} size={16} />
      </Pressable>
      {idxOpen && (
        <View style={s.idxWrap}>
          <View style={s.searchWrap}>
            <AppIcon name="search" size={18} />
            <TextInput
              value={idxQ}
              onChangeText={setIdxQ}
              placeholder="دوّر في الفهرس…"
              placeholderTextColor={colors.muted}
              style={s.searchInput}
              accessibilityLabel="بحث في فهرس الأحاديث"
            />
            {!!idxQ && (
              <Pressable onPress={() => setIdxQ("")} hitSlop={8} accessibilityLabel="مسح بحث الفهرس">
                <AppIcon name="close" size={16} />
              </Pressable>
            )}
          </View>
          {CATS.map((c) => {
            const all = ALL_HADITH.filter((h) => h.cat === c.key);
            const qq = normAr(idxQ.trim());
            const rows = qq ? all.map((h, i) => ({ h, i })).filter(({ h }) => normAr(h.text).includes(qq) || normAr(h.rawi).includes(qq) || normAr(h.src).includes(qq) || String(h.num).includes(qq)) : all.map((h, i) => ({ h, i }));
            if (qq && rows.length === 0) return null;
            const open = !!idxExp[c.key] || !!qq;
            return (
              <View key={c.key} style={s.idxGroup}>
                <Pressable style={s.idxHead} onPress={() => setIdxExp((e) => ({ ...e, [c.key]: !open }))} accessibilityLabel={`باب ${c.label}`}>
                  <View style={s.idxNum}><Text style={s.idxNumTx}>{CATS.findIndex((x) => x.key === c.key) + 1}</Text></View>
                  <Text style={s.idxTitle} numberOfLines={1}>{c.label}</Text>
                  <Text style={s.meta}>{all.length}</Text>
                  <AppIcon name={open ? "chevron-up" : "chevron-down"} size={16} />
                </Pressable>
                {open && rows.map(({ h, i }) => (
                  <Pressable key={h.src + h.num} style={s.idxRow} onPress={() => { setCat(c.key); setIdxOpen(false); }} accessibilityLabel={`${c.label} — حديث ${i + 1}`}>
                    <Text style={s.idxOrder}>{i + 1}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={s.idxRowTx} numberOfLines={2}>{h.text}</Text>
                      <Text style={s.idxRef}>{h.src} · رقم {h.num}</Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            );
          })}
        </View>
      )}
      <View style={s.searchWrap}>
        <AppIcon name="search" size={18} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="دوّر في الأحاديث بكلمة…"
          placeholderTextColor={colors.muted}
          style={s.searchInput}
          accessibilityLabel="بحث في الأحاديث"
        />
        {!!search && (
          <Pressable onPress={() => setSearch("")} hitSlop={8} accessibilityLabel="مسح البحث">
            <AppIcon name="close" size={16} />
          </Pressable>
        )}
      </View>
      <View style={s.tabs}>
        {CATS.map((c) => (
          <Pressable key={c.key} onPress={() => setCat(c.key)} style={[s.tab, cat === c.key && s.tabOn]}>
            <Text style={[s.tabTx, cat === c.key && { color: colors.ink }]}>{c.label}</Text>
          </Pressable>
        ))}
      </View>
      {!!qn && (
        <View style={s.resRow}>
          <Text style={[s.note, { flex: 1, textAlign: "right" }]}>{`${arNum(list.length)} نتيجة لـ «${search.trim()}» ${allTabs ? "في كل الأبواب" : `في باب ${catLabel}`}` /* i18n-ignore */}</Text>
          <Pressable onPress={() => setAllTabs((v) => !v)} style={[s.scopeChip, allTabs && s.scopeChipOn]} accessibilityRole="button" accessibilityLabel="البحث في كل الأبواب">
            <Text style={[s.scopeTx, allTabs && { color: colors.ink }]}>{allTabs ? "رجّع للباب" : "دوّر في كل الأبواب"}</Text>
          </Pressable>
        </View>
      )}
      {list.length === 0 && (
        <View style={s.emptyBox}>
          <AppIcon name="search" size={34} />
          <Text style={s.emptyTx}>مفيش نتائج لـ «{search.trim()}». جرّب كلمة تانية أو اقصر.</Text>
        </View>
      )}
      {list.map((h) => (
        <View key={h.src + h.num} style={s.card}>
          <Text style={s.hText}>«{h.text}»</Text>
          <Text style={s.meta}>الراوي: {h.rawi}</Text>
          {h.verses.length > 0 && (
            <View style={s.vBox}>
              <Text style={s.vText}>{h.verses.map((k) => VERSE[k]?.text).filter(Boolean).join(" ")}</Text>
              <Text style={s.src}>{vRef(h.verses)}</Text>
            </View>
          )}
          <View style={s.srcRow}>
            <View style={s.grade}><Text style={s.gradeTx}>{h.grade}</Text></View>
            <Text style={s.src}>{h.src} · رقم {h.num}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const s = themedStyles(() => StyleSheet.create({
  wrap: { padding: 16, gap: 10 },
  hero: { alignItems: "center", gap: 6, padding: 18, borderRadius: 24, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.gold },
  heroTitle: { color: colors.text, fontFamily: "Cairo_900Black", fontSize: 22 },
  heroSub: { color: colors.muted, fontFamily: "Cairo_600SemiBold", fontSize: 13, textAlign: "center" },
  countBox: { alignSelf: "stretch", alignItems: "center", padding: 10, borderRadius: 18, backgroundColor: colors.surface2 },
  count: { color: colors.goldText, fontFamily: "Cairo_900Black", fontSize: 34 },
  pRow: { flexDirection: "row-reverse", justifyContent: "space-between", paddingVertical: 6, borderRadius: 10, paddingHorizontal: 6 },
  curRow: { backgroundColor: colors.goldSoft },
  pName: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 14 },
  pTime: { color: colors.goldText, fontFamily: "Cairo_700Bold", fontSize: 14 },
  sHead: { flex: 1, color: colors.muted, fontSize: 12, textAlign: "center", fontFamily: "Cairo_700Bold" },
  sHeadN: { width: 40, color: colors.muted, fontSize: 12, textAlign: "center", fontFamily: "Cairo_700Bold" },
  sCell: { flex: 1, color: colors.text, fontSize: 12.5, textAlign: "center" },
  sCellN: { width: 40, color: colors.goldText, fontSize: 13, textAlign: "center", fontFamily: "Cairo_700Bold" },
  timesRow: { flexDirection: "row-reverse", gap: 12, marginTop: 8, alignSelf: "stretch" },
  timeBox: { flex: 1, alignItems: "center", gap: 2, padding: 12, borderRadius: 18, backgroundColor: colors.surface2 },
  timeLbl: { color: colors.muted, fontSize: 12, fontFamily: "Cairo_600SemiBold" },
  timeVal: { color: colors.goldText, fontSize: 20, fontFamily: "Cairo_800ExtraBold" },
  sec: { color: colors.text, fontFamily: "Cairo_800ExtraBold", fontSize: 17, textAlign: "right", marginTop: 8 },
  note: { color: colors.muted, fontSize: 12, textAlign: "right", lineHeight: 20 },
  idxBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginTop: 10, paddingHorizontal: 12, minHeight: 44, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.gold },
  idxBtnTx: { flex: 1, color: colors.text, fontSize: 12.5, textAlign: "right" },
  idxWrap: { marginTop: 8, gap: 8 },
  idxGroup: { borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  idxHead: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 10 },
  idxNum: { minWidth: 24, height: 24, borderRadius: 12, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
  idxNumTx: { color: colors.background, fontSize: 11, fontFamily: "Cairo_700Bold" },
  idxTitle: { flex: 1, color: colors.text, fontSize: 13.5, fontFamily: "Cairo_700Bold", textAlign: "right" },
  idxRow: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 8, paddingHorizontal: 10, paddingVertical: 8, borderTopWidth: 0.5, borderTopColor: colors.border },
  idxOrder: { minWidth: 20, color: colors.goldText, fontSize: 11.5, fontFamily: "Cairo_700Bold", textAlign: "center" },
  idxRowTx: { color: colors.text, fontSize: 12.5, lineHeight: 20, textAlign: "right" },
  idxRef: { color: colors.muted, fontSize: 10.5, marginTop: 3, textAlign: "right" },
  searchWrap: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginTop: 10, paddingHorizontal: 12, minHeight: 46, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, textAlign: "right", paddingVertical: 8 },
  resRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  scopeChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  scopeChipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  scopeTx: { color: colors.text, fontSize: 12 },
  emptyBox: { alignItems: "center", gap: 8, paddingVertical: 26 },
  emptyTx: { color: colors.muted, fontSize: 13, textAlign: "center", paddingHorizontal: 20, lineHeight: 20 },
  tabs: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, justifyContent: "space-between" },
  tab: { flexGrow: 1, flexBasis: "31%", alignItems: "center", paddingHorizontal: 10, paddingVertical: 7, borderRadius: 18, backgroundColor: colors.surface2 },
  tabOn: { backgroundColor: colors.gold },
  tabTx: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 13 },
  card: { gap: 8, padding: 14, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  hText: { color: colors.text, fontSize: 16, lineHeight: 28, textAlign: "right", fontFamily: "Cairo_600SemiBold" },
  meta: { color: colors.muted, fontSize: 12, textAlign: "right" },
  srcRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  grade: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: 10, backgroundColor: "#2E9C6A" },
  gradeTx: { color: "#fff", fontSize: 11.5, fontFamily: "Cairo_700Bold" },
  src: { color: colors.goldText, fontSize: 12.5, fontFamily: "Cairo_700Bold", textAlign: "right" },
  vBox: { gap: 4, padding: 10, borderRadius: 14, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.gold },
  verse: { borderColor: colors.gold },
  vText: { color: colors.text, fontSize: 18, lineHeight: 34, textAlign: "center", fontFamily: "Cairo_600SemiBold" },
}));

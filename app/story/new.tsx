import { AUDIENCE_COLOR } from "@/lib/audience-colors";
import { SchedulePicker, defaultSchedule, type ScheduleValue } from "@/components/schedule-picker";
import { AppIcon } from "@/components/app-icon";
import { formatLocal } from "@/lib/timezones";
import React, { useState } from "react";
import { View, Text, StyleSheet, TextInput, ActivityIndicator, Alert, Image, ScrollView, Platform } from "react-native";
import { KeyboardAvoid } from "@/components/keyboard-avoid";
import { Pressable } from "@/components/sound-pressable";
import { AudiencePicker, saveAudienceMembers } from "@/components/audience-picker";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useAudioRecorder, useAudioRecorderState, requestRecordingPermissionsAsync, RecordingPresets } from "expo-audio";
import { ScreenShell } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { playUiSound } from "@/lib/ui-sounds";
import { pickImage, pickVideo, uploadMedia, type PickedMedia } from "@/lib/media";
import { errorMessage } from "@/lib/errors";
import { cancelUploads, isUploadCancelled } from "@/lib/upload";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";
import { StoryEditor, type StoryOverlay } from "@/components/story-editor";
import type { MentionUser } from "@/components/mention-suggest";
import { FilterLayers, FilterPicker, type FilterStrength } from "@/components/media-filters";
import { MusicPicker, type Track } from "@/components/music-picker";

type StoryDuration = 6 | 12 | 24 | 36 | 48;
const DURATIONS: StoryDuration[] = [6, 12, 24, 36, 48];
const AUDIENCES = [
  { key: "private", label: "لي أنا بس" },
  { key: "friends", label: "للأصدقاء" },
  { key: "followers", label: "للمتابعين" },
  { key: "friends_followers", label: "للأصدقاء والمتابعين" },
  { key: "close_friends", label: "للدائرة القريبة" },
  { key: "friends_of_friends", label: "لأصدقاء الأصدقاء" },
  { key: "public", label: "للجميع" },
  { key: "except_friends", label: "للجميع ما عدا الأصدقاء" },
  { key: "specific", label: "ناس معيّنين" },
] as const;
const AUD_COLOR = AUDIENCE_COLOR;
type StoryAudience = (typeof AUDIENCES)[number]["key"];

/**
 * قصة جديدة — القسم 18 من دليل الهوية.
 * مدة البقاء 6/12/24/36/48 ساعة، فيديو بحد 90 ثانية، جمهور، ورفع حقيقي
 * لـ Supabase Storage ثم إدخال صف في `stories`. لا رسالة نجاح قبل نجاح الحفظ.
 */
export default function NewStoryScreen() {
  useThemeContext();
  const router = useRouter();
  const [media, setMedia] = useState<PickedMedia | null>(null);
  const [caption, setCaption] = useState("");
  const [duration, setDuration] = useState<StoryDuration>(24);
  const [sched, setSched] = useState<ScheduleValue>(defaultSchedule());
  const schedIso = sched.enabled && sched.utc ? sched.utc.toISOString() : null;
  const [audience, setAudience] = useState<StoryAudience>("friends");
  const [specificIds, setSpecificIds] = useState<string[]>([]);
  const [circleOpen, setCircleOpen] = useState(false);
  const [circle, setCircle] = useState<string[]>([]);
  const circleBase = React.useRef<string[]>([]);
  // الدائرة القريبة قايمة محفوظة (جدول close_circle) بتتعدّل من هنا ومن الخصوصية؛ بنقرأها ونحفظ الفرق لما يقفل الاختيار
  async function openCircle() {
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;
    if (!uid) return;
    const { data } = await supabase.from("close_circle").select("friend_id").eq("user_id", uid);
    const ids = (data ?? []).map((r) => String((r as { friend_id: string }).friend_id));
    setCircle(ids); circleBase.current = ids; setCircleOpen(true);
  }
  async function saveCircle() {
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;
    if (!uid) return;
    const base = circleBase.current;
    const add = circle.filter((x) => !base.includes(x));
    const del = base.filter((x) => !circle.includes(x));
    if (add.length) await supabase.from("close_circle").insert(add.map((f) => ({ user_id: uid, friend_id: f })) as never);
    if (del.length) await supabase.from("close_circle").delete().eq("user_id", uid).in("friend_id", del);
    circleBase.current = circle;
  }
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [overlays, setOverlays] = useState<StoryOverlay[]>([]);
  const [mentioned, setMentioned] = useState<MentionUser[]>([]);
  const [music, setMusic] = useState<Track | null>(null);
  const [musicOpen, setMusicOpen] = useState(false);
  const [filter, setFilter] = useState<string | null>(null);
  const [fxOpen, setFxOpen] = useState(false);
  const [strength, setStrength] = useState<FilterStrength>(2);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder, 250);

  /** قصة صوتية: بنسجّل صوتك (حد أقصى 60 ثانية) وتتنشر بنوع audio */
  async function toggleVoice() {
    try {
      if (recState.isRecording) {
        await recorder.stop();
        const uri = recorder.uri;
        if (uri) setMedia({ uri, name: `voice-story-${Date.now()}.m4a`, mime: "audio/mp4", kind: "audio" });
        return;
      }
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("الميكروفون مقفول", "لازم تسمح بالوصول للميكروفون عشان تسجل قصة صوتية.");
        return;
      }
      setMedia(null);
      await recorder.prepareToRecordAsync();
      recorder.record();
      setTimeout(() => {
        try {
          void recorder.stop();
        } catch {
          /* خلص */
        }
      }, 60000);
    } catch (e) {
      Alert.alert("التسجيل فشل", errorMessage(e));
    }
  }

  async function chooseImage() {
    const picked = await pickImage();
    if (picked) setMedia(picked);
  }

  async function chooseVideo() {
    const picked = await pickVideo();
    if (!picked) return;
    // حد المقطع في القصة: 90 ثانية
    if (picked.duration && picked.duration > 90) {
      Alert.alert("الفيديو طويل", "حد المقطع في القصة 90 ثانية. اختار مقطع أقصر.");
      return;
    }
    setMedia(picked);
  }

  async function publish() {
    if (busy) return;
    if (!media) {
      Alert.alert("محتاج محتوى", "اختار صورة أو فيديو أو سجّل صوتك للقصة الأول.");
      return;
    }
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("محتاج تسجيل دخول");

      const path = await uploadMedia(uid, media);
      const expires = new Date(Date.now() + duration * 3600 * 1000).toISOString();

      const isVideo = media.mime.startsWith("video");
      const isAudio = media.mime.startsWith("audio");
      const baseRow = {
        user_id: uid,
        media_url: path,
        media_type: isAudio ? "audio" : isVideo ? "video" : "image",
        caption: caption.trim(),
        audience,
        expires_at: expires,
      };
      const fullRow = {
        ...baseRow,
        // تبويب الفيديو بيعرض القصص العامة بس (بند 21 من الملاحظات)
        allow_in_video_tab: audience === "public",
        overlays: overlays as unknown as never,
        music: (music ? { ...music, filter, strength } : filter ? { filter, strength } : null) as unknown as never,
        mentions: mentioned.map((m) => ({ id: m.id, username: m.username, display_name: m.display_name })) as unknown as never,
      };
      if (schedIso) {
        const { user_id: _u, expires_at: _e, ...rest } = fullRow as Record<string, unknown>;
        void _u; void _e;
        const payload = { ...rest, duration_hours: duration }; // الانتهاء بيتحسب وقت النشر الفعلي
        const { error: sErr } = await supabase.rpc("schedule_item", { p_kind: "story", p_payload: payload as never, p_publish_at: schedIso, p_tz: sched.tz });
        if (sErr) throw sErr;
        Alert.alert("القصة اتجدولت", `هتتنشر ${formatLocal(schedIso)} بتوقيتك.`);
        router.replace("/(tabs)/stories");
        return;
      }
      let { data: story, error } = await supabase.from("stories").insert(fullRow).select("id").single();
      if (error && (error.code === "PGRST204" || error.code === "42703")) {
        // عمود ناقص في جدول stories على السيرفر — ننشر القصة بالأساسيات بدل ما النشر يفشل بالكامل
        ({ data: story, error } = await supabase.from("stories").insert(baseRow).select("id").single());
      }
      if (error) throw error;
      if (story?.id && audience === "specific") await saveAudienceMembers("story_audience_members", "story_id", story.id, specificIds);
      if (story?.id) {
        // المنشن في القصة: جدول story_mentions + إشعار لكل شخص
        const unique = Array.from(new Map(mentioned.map((m) => [m.id, m])).values());
        if (unique.length) {
          await supabase.from("story_mentions").insert(unique.map((m) => ({ story_id: story.id, mentioned_user_id: m.id })));
          await supabase.from("notifications").insert(
            unique
              .filter((m) => m.id !== uid)
              .map((m) => ({ recipient_id: m.id, actor_id: uid, kind: "mention", payload: { story: story.id, text: "ذكرك في قصة" } })),
          );
        }
      }

      playUiSound("success");
      Alert.alert("القصة اتنشرت", `هتفضل ظاهرة ${duration} ساعة.`);
      router.replace("/(tabs)/stories");
    } catch (e) {
      if (isUploadCancelled(e)) {
        // «تجاهل»: القصة اتلغت فعليًا — مفيش نشر ومفيش أثر
        setBusy(false);
        return;
      }
      playUiSound("error");
      Alert.alert("النشر مش تم", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScreenShell keyboardManaged>
      <KeyboardAvoid style={{ flex: 1 }} behavior="padding">
        <View style={styles.topBar}>
          <Pressable onPress={() => router.back()} hitSlop={12}>
            <Ionicons name="close" size={26} color={colors.text} />
          </Pressable>
          <Text style={styles.title}>قصة جديدة</Text>
          <Pressable onPress={publish} disabled={busy} hitSlop={10}>
            {busy ? (
              <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 8 }}>
                <ActivityIndicator color={colors.goldText} />
                <Pressable
                  onPress={() => { cancelUploads(); setBusy(false); }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="تجاهل نشر القصة"
                >
                  <Text style={{ color: colors.text, fontSize: 12.5 }}>تجاهل</Text>
                </Pressable>
              </View>
            ) : (
              <Text style={[styles.publish, !media && { opacity: 0.4 }]}>انشر</Text>
            )}
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 50 }}>
          <View style={styles.preview}>
            {recState.isRecording ? (
              <View style={styles.previewEmpty}>
                <Ionicons name="mic" size={44} color={colors.red} />
                <Text style={styles.previewText}>
                  بتسجل… {Math.floor((recState.durationMillis ?? 0) / 1000)} ث · دوس «صوت» لإيقاف التسجيل
                </Text>
              </View>
            ) : media?.mime.startsWith("audio") ? (
              <View style={styles.previewEmpty}>
                <Ionicons name="mic" size={44} color={colors.goldText} />
                <Text style={styles.previewText}>قصة صوتية جاهزة · {Math.max(1, Math.round((recState.durationMillis ?? 0) / 1000))} ث</Text>
              </View>
            ) : media ? (
              <View style={{ flex: 1 }}>
                <Image source={{ uri: media.uri }} style={styles.previewImg} resizeMode="cover" />
                <FilterLayers filter={filter} strength={strength} uri={media.mime.startsWith("image") ? media.uri : null} />
              </View>
            ) : (
              <View style={styles.previewEmpty}>
                <AppIcon name="camera" size={44} />
                <Text style={styles.previewText}>اختار صورة أو مقطع</Text>
              </View>
            )}
          </View>

          <StoryEditor
            overlays={overlays}
            setOverlays={setOverlays}
            onMention={(u) => setMentioned((prev) => [...prev, u])}
            musicTitle={music?.title ?? null}
            filter={filter}
            onMusic={() => setMusicOpen(true)}
            onEffects={() => setFxOpen(true)}
          />
          {!!media && !media.mime.startsWith("audio") && (
            fxOpen ? (
              <FilterPicker uri={media.mime.startsWith("image") ? media.uri : null} value={filter} strength={strength} onChange={setFilter} onStrength={setStrength} onClose={() => setFxOpen(false)} />
            ) : null
          )}
          <View style={styles.mediaRow}>
            <Pressable style={styles.mediaBtn} onPress={chooseImage}>
              <Ionicons name="image-outline" size={20} color={colors.goldText} />
              <Text style={styles.mediaBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>صورة</Text>
            </Pressable>
            <Pressable style={styles.mediaBtn} onPress={() => setMusicOpen(true)}>
              <Ionicons name="musical-notes-outline" size={20} color={colors.goldText} />
              <Text style={styles.mediaBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{music ? music.title.slice(0, 14) : "موسيقى"}</Text>
            </Pressable>
            <Pressable style={styles.mediaBtn} onPress={toggleVoice}>
              <Ionicons name={recState.isRecording ? "stop-circle" : "mic-outline"} size={20} color={recState.isRecording ? colors.red : colors.goldText} />
              <Text style={styles.mediaBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{recState.isRecording ? "إيقاف" : "صوت"}</Text>
            </Pressable>
            <Pressable style={styles.mediaBtn} onPress={chooseVideo}>
              <Ionicons name="videocam-outline" size={20} color={colors.goldText} />
              <Text style={styles.mediaBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>فيديو (٩٠ث)</Text>
            </Pressable>
          </View>

          <TextInput
            style={styles.caption}
            placeholder="اكتب حاجة على القصة…"
            placeholderTextColor={colors.muted}
            value={caption}
            onChangeText={setCaption}
            multiline
            maxLength={280}
          />

          <SchedulePicker value={sched} onChange={setSched} />
          <Text style={styles.label}>مدة البقاء</Text>
          <View style={styles.chips}>
            {DURATIONS.map((d) => (
              <Pressable
                key={d}
                onPress={() => setDuration(d)}
                style={[styles.chip, duration === d && styles.chipActive]}
              >
                <Text style={[styles.chipText, duration === d && styles.chipTextActive]}>
                  {d} ساعة
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>مين يشوفها</Text>
          <View style={styles.chips}>
            {AUDIENCES.map((a) => (
              <Pressable
                key={a.key}
                onPress={() => { setAudience(a.key); if (a.key === "specific") setPickerOpen(true); if (a.key === "close_friends") void openCircle(); }}
                style={[styles.chip, { flexDirection: "row-reverse", alignItems: "center", gap: 7, borderColor: AUD_COLOR[a.key] + "88" }, audience === a.key && { backgroundColor: AUD_COLOR[a.key], borderColor: AUD_COLOR[a.key] }]}
              >
                {audience !== a.key && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: AUD_COLOR[a.key] }} />}
                <Text style={[styles.chipText, audience === a.key && styles.chipTextActive]}>{a.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.hint}>
            القصة بتختفي لوحدها بعد المدة اللي اختارتها. عدد المشاهدين بيظهر ليك انت بس.
          </Text>
        </ScrollView>
        <AudiencePicker visible={pickerOpen} onClose={() => setPickerOpen(false)} selected={specificIds} onChange={setSpecificIds} />
        <AudiencePicker visible={circleOpen} onClose={() => { setCircleOpen(false); void saveCircle(); }} selected={circle} onChange={setCircle} title="الدائرة القريبة" accent="#C19A6B" />
        <MusicPicker visible={musicOpen} onClose={() => setMusicOpen(false)} onPick={(t) => { setMusic(t); setMusicOpen(false); }} />
      </KeyboardAvoid>
    </ScreenShell>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
    title: { color: colors.text, fontSize: 19, fontFamily: "Cairo_700Bold", fontWeight: "bold", flex: 1, textAlign: "right" },
    publish: { color: colors.goldText, fontSize: 15, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    preview: { height: 320, borderRadius: 22, overflow: "hidden", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    previewImg: { width: "100%", height: "100%" },
    previewEmpty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
    previewText: { color: colors.muted, fontSize: 13 },
    mediaRow: { flexDirection: "row-reverse", gap: 10 },
    mediaBtn: { flex: 1, minWidth: 0, flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, backgroundColor: colors.surface, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 4, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
    mediaBtnText: { color: colors.text, fontSize: 12, maxWidth: "100%", textAlign: "center" },
    caption: { backgroundColor: colors.surface, borderRadius: 16, padding: 14, color: colors.text, fontSize: 15, minHeight: 70, textAlignVertical: "top", textAlign: "right", borderWidth: 1, borderColor: colors.border },
    label: { color: colors.muted, fontSize: 12, textAlign: "right" },
    chips: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
    chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 14, backgroundColor: colors.surface3, borderWidth: 1, borderColor: colors.border },
    chipActive: { backgroundColor: colors.gold, borderColor: colors.goldText },
    chipText: { color: colors.text, fontSize: 13 },
    chipTextActive: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    hint: { color: colors.muted, fontSize: 11, textAlign: "right", lineHeight: 17 },
  }),
);

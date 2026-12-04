import { playSfx } from "@/lib/sfx";
import { SchedulePicker, defaultSchedule, type ScheduleValue } from "@/components/schedule-picker";
import { DrawnIcon } from "@/components/premium-ui";
import { Switch as PollSwitch } from "react-native";
import { KeyboardAvoid } from "@/components/keyboard-avoid";
import { formatLocal } from "@/lib/timezones";
import { VIDEO_CATEGORIES, type VideoCategory } from "@/lib/video-category";
import React, { useCallback, useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ActivityIndicator, Alert, Image, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { AudiencePicker, expiryToIso, saveAudienceMembers, type Expiry } from "@/components/audience-picker";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAudioRecorder, useAudioRecorderState, requestRecordingPermissionsAsync, RecordingPresets } from "expo-audio";
import { ScreenShell, Avatar } from "@/components/wanas-ui";
import { colors } from "@/constants/wanas";
import { supabase } from "@/lib/supabase";
import { playUiSound } from "@/lib/ui-sounds";
import { bigStorageAvailable } from "@/lib/storage-big";
import { fitAudio } from "@/lib/audio-fit";
import { pickAudio, pickFile, pickImage, pickMediaMulti, pickVideo, type PickedMedia } from "@/lib/media";
import { MAX_POST_MEDIA, postMediaItems, type PostMediaItem } from "@/lib/post-media-items";
import { AccountCard, TagPeopleSheet, type TaggedPerson } from "@/components/post-tags";
import { MentionSuggest, type MentionUser } from "@/components/mention-suggest";
import { MusicPicker, type Track } from "@/components/music-picker";
import { uploadWithProgress, cancelUploads, isUploadCancelled, UPLOAD_CANCELLED } from "@/lib/upload";
import { canMakeRenditions, makeRenditions } from "@/lib/video-renditions";
import { canComposeOnDevice, composeRemix, remixCredit } from "@/lib/remix";
import { VideoCoverPicker } from "@/components/video-cover-picker";
import { setUploadStatus } from "@/lib/upload-status";
import * as Notifications from "expo-notifications";
import { FilterLayers, FilterPicker, type FilterStrength } from "@/components/media-filters";
import { CardStylePicker, TextCard } from "@/components/text-cards";
import { TemplateStudio } from "@/components/post-templates";
import { FeelingsSheet } from "@/components/feelings-sheet";
import { errorMessage } from "@/lib/errors";
import { AiCaptionModal } from "@/components/ai-caption";
import { themedStyles } from "@/lib/theme-runtime";
import { useThemeContext } from "@/lib/theme-provider";

/** الجمهور — الدليل: الكل · المتابعين · الأصدقاء · أصدقاء الأصدقاء · الجميع ما عدا الأصدقاء · أنا بس. */
const AUDIENCES = [
  { key: "public", label: "الكل", icon: "earth-outline" },
  { key: "followers", label: "المتابعين", icon: "people-outline" },
  { key: "friends", label: "الأصدقاء", icon: "people-circle-outline" },
  { key: "close_friends", label: "الدائرة القريبة", icon: "heart-circle-outline" },
  { key: "friends_of_friends", label: "أصدقاء الأصدقاء", icon: "git-network-outline" },
  { key: "except_friends", label: "الجميع ما عدا الأصدقاء", icon: "person-remove-outline" },
  { key: "specific", label: "ناس معيّنين", icon: "person-add-outline" },
  { key: "private", label: "أنا بس", icon: "lock-closed-outline" },
] as const;
type AudienceKey = (typeof AUDIENCES)[number]["key"];

const MAX_CHARS = 5000;
const MAX_AUDIO_SECONDS = 300;

type Stage = "idle" | "uploading" | "saving" | "done";

/** أقل حجم يستاهل نبني له نسخ 720/480 (توفير للمساحة على الباقة المجانية). */
const RD_MIN_BYTES = 8 * 1024 * 1024;

function mediaKind(mime: string): string {
  if (mime.startsWith("video")) return "video";
  if (mime.startsWith("audio")) return "audio";
  if (mime.startsWith("image")) return "image";
  return "file";
}

/**
 * منشور جديد — القسم 17: نص لحد 5000 حرف، صورة/فيديو/PDF/صوت (رفع من الموبايل أو تسجيل مباشر)،
 * جمهور كامل، وتعليقات مفتوحة/مقفولة. الرفع بيوري نسبة مئوية فعلية، ورسالة «تم النشر» مش
 * بتظهر غير بعد ما الملف يتّرفع فعلًا والصف يتحفظ في `posts`.
 */
/** قوالب كتابة جاهزة للمنشورات (زي إنستجرام/فيسبوك) — المستخدم يقدر يعدّلها قبل النشر. */
const POST_TEMPLATES: { key: string; title: string; body: string }[] = [
  { key: "greet", title: "سلام الصبح", body: "صباح الونس\nالنهارده يوم جديد، ابدأه بضحكة." },
  { key: "ask", title: "سؤال للناس", body: "سؤال للونسة: إيه أحلى حاجة حصلتلك النهارده؟ 👇" },
  { key: "quote", title: "اقتباس", body: "«الونس مش كلام… الونس إن حد يسمعك.»" },
  { key: "celebrate", title: "مناسبة", body: "النهارده مناسبة حلوة 🎉 — شاركوني الفرحة بالدعاء." },
  { key: "thanks", title: "شكر", body: "شكرًا لكل واحد كان سبب في يوم أحسن 🤍" },
  { key: "idea", title: "فكرة", body: "عندي فكرة جديدة وعايز رأيكم فيها…" },
];
export default function NewPostScreen() {
  useThemeContext();
  const router = useRouter();
  const params = useLocalSearchParams<{ media?: string; mode?: string; focus?: string; prefill?: string; remixOf?: string; remixName?: string; remixHandle?: string }>();
  const remixOf = typeof params.remixOf === "string" ? params.remixOf : undefined;
  const remixHandle = typeof params.remixHandle === "string" && params.remixHandle ? params.remixHandle : null;
  const remixName = typeof params.remixName === "string" && params.remixName ? params.remixName : null;
  const [dlScope, setDlScope] = useState<"all" | "friends" | "me">("all");
  const [dlExtra, setDlExtra] = useState<{ dlt?: Record<string, string>; wm?: number }>({});
  useEffect(() => {
    void AsyncStorage.getItem("wanas.dlDefault").then((d) => {
      if (d === "friends" || d === "me") { setDlScope(d); return; }
      try { // الافتراضي الجديد: JSON فيه الدرجة العامة + استثناءات الأنواع + العلامة المائية
        const j = JSON.parse(d ?? "null") as { dl?: string; dlt?: Record<string, string>; wm?: number } | null;
        if (j?.dl === "friends" || j?.dl === "me" || j?.dl === "all") setDlScope(j.dl);
        if (j) setDlExtra({ dlt: j.dlt && Object.keys(j.dlt).length ? j.dlt : undefined, wm: j.wm ? 1 : undefined });
      } catch { /* قيمة قديمة/تالفة: نتجاهل */ }
    }).catch(() => undefined);
  }, []);
  const [cardStyle, setCardStyle] = useState<string | null>(null);
  const [mediaFilter, setMediaFilter] = useState<string | null>(null);
  const [filterStrength, setFilterStrength] = useState<FilterStrength>(2);
  const [feelingsOpen, setFeelingsOpen] = useState(false);
  const [feeling, setFeeling] = useState<string | null>(null);
  const [mentioned, setMentioned] = useState<MentionUser[]>([]);
  const [music, setMusic] = useState<Track | null>(null);
  const [musicOpen, setMusicOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [body, setBody] = useState("");
  const [pollOn, setPollOn] = useState(false);
  const [pollOpts, setPollOpts] = useState<string[]>(["", ""]);
  const [media, setMedia] = useState<PickedMedia | null>(null);
  /** ألبوم المنشور: صور وفيديو مع بعض في منشور واحد (حتى MAX_POST_MEDIA عنصر). */
  const [album, setAlbum] = useState<(PickedMedia & { tags?: TaggedPerson[] })[]>([]);
  /** العنصر اللي بنوسم عليه دلوقتي (مؤشر في الألبوم). */
  const [tagTarget, setTagTarget] = useState<number | null>(null);
  const [tagSheetOpen, setTagSheetOpen] = useState(false);
  const [cover, setCover] = useState<string | null>(null);
  const [audience, setAudience] = useState<AudienceKey>("public");
  const [allowComments, setAllowComments] = useState(true);
  const [commentsFriendsOnly, setCommentsFriendsOnly] = useState(false);
  const [aiMade, setAiMade] = useState(false);
  const [sched, setSched] = useState<ScheduleValue>(defaultSchedule());
  const schedIso = sched.enabled && sched.utc ? sched.utc.toISOString() : null;
  const [vcat, setVcat] = useState<VideoCategory>("other");
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [specificIds, setSpecificIds] = useState<string[]>([]);
  const [expiry, setExpiry] = useState<Expiry>("none");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [stage, setStage] = useState<Stage>("idle");
  const cancelRef = useRef(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<{ id: string; name: string } | null>(null);
  const [recOpen, setRecOpen] = useState(false);

  const mentionQuery = (body.match(/@([\p{L}\p{N}_]{0,20})$/u) ?? [])[1] ?? "";
  const showMentions = /@[\p{L}\p{N}_]{0,20}$/u.test(body) && stage === "idle";
  function pickMention(u: MentionUser) {
    setBody((b) => b.replace(/@([\p{L}\p{N}_]{0,20})$/u, `@${u.username} `));
    setMentioned((prev) => (prev.some((m) => m.id === u.id) ? prev : [...prev, u]));
  }
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder, 250);

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) return;
      const { data: p } = await supabase.from("profiles").select("username, display_name, default_audience").eq("id", uid).maybeSingle();
      setMe({ id: uid, name: p?.display_name ?? p?.username ?? "أنت" });
      const pref = p?.default_audience as AudienceKey | undefined;
      if (pref && AUDIENCES.some((a) => a.key === pref)) setAudience(pref);
    })();
  }, []);

  useEffect(() => {
    // الأزرار اللي جاية من الرئيسية: صورة (+) / لايف / منشن / شعور (بند 15)
    const t = setTimeout(() => {
      if (params.media === "image") void attach("image");
      if (params.mode === "live") {
        router.replace("/live/new" as never);
      }
      if (params.prefill) setBody(params.prefill);
      if (params.focus === "mention") setBody((b) => (b ? `${b} @` : "@"));
      if (params.focus === "feeling") {
        setFeelingsOpen(true);
      }
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.media, params.mode, params.focus, params.prefill]);
  async function attach(kind: "image" | "video" | "file" | "audio") {
    const picked =
      kind === "image" ? await pickImage()
      : kind === "video" ? await pickVideo()
      : kind === "audio" ? await pickAudio()
      : await pickFile();
    if (!picked) return;
    if (kind === "audio" && !picked.mime.startsWith("audio/")) {
      Alert.alert("مش ملف صوتي", "اختار ملف صوتي (mp3 أو m4a أو wav أو aac).");
      return;
    }
    setError(null);
    if (kind === "audio" && (picked.size ?? 0) > 48 * 1024 * 1024 && !(await bigStorageAvailable())) {
      setStage("uploading");
      setError("ملف كبير: بنضغطه على الجهاز عشان يتبعت… 0%");
      const r = await fitAudio(picked, (p) => setError(`ملف كبير: بنضغطه على الجهاز عشان يتبعت… ${p}%`));
      setStage("idle");
      if ("error" in r) { setError(r.error); return; }
      setError("اتضغط الصوت لـAAC عشان يدخل تحت 48 ميجا (الجودة أقل من الأصل شوية).");
      setMedia(r.media);
      return;
    }
    setMedia(picked);
  }

  /**
   * اختيار متعدد للألبوم: صور وفيديو مع بعض. لو فيه مرفق فردي (صورة/فيديو) موجود،
   * بيتحوّل لأول عنصر في الألبوم عشان المنشور يفضل منشور واحد.
   */
  async function addAlbum() {
    if (album.length >= MAX_POST_MEDIA) return;
    if (media && !media.mime.startsWith("image") && !media.mime.startsWith("video")) {
      setError("الألبوم للصور والفيديو بس. شيل الملف أو الصوت الأول لو عايز ألبوم.");
      return;
    }
    const picked = await pickMediaMulti(MAX_POST_MEDIA - album.length);
    if (!picked.length) return;
    const tooLong = picked.filter((m) => m.mime.startsWith("video") && (m.duration ?? 0) > 90);
    const tooBig = picked.filter((m) => (m.size ?? 0) > 50 * 1024 * 1024);
    const ok = picked.filter((m) => !tooLong.includes(m) && !tooBig.includes(m));
    if (tooLong.length) setError("فيه فيديو أطول من ٩٠ ثانية — بيتشال. قصّه وارفع تاني.");
    else if (tooBig.length) setError("فيه فيديو أكبر من ٥٠ ميجا — بيتشال.");
    if (!ok.length) return;
    setError(null);
    setAlbum((prev) => {
      const base = prev.length === 0 && media && (media.mime.startsWith("image") || media.mime.startsWith("video")) ? [media] : prev;
      return [...base, ...ok].slice(0, MAX_POST_MEDIA);
    });
    if (media && (media.mime.startsWith("image") || media.mime.startsWith("video"))) setMedia(null);
  }

  function openTagsFor(i: number) {
    setTagTarget(i);
    setTagSheetOpen(true);
  }

  function addTags(i: number, people: TaggedPerson[]) {
    setAlbum((prev) => prev.map((m, k) => (k === i ? { ...m, tags: [...(m.tags ?? []), ...people.filter((p) => !(m.tags ?? []).some((t) => t.id === p.id))] } : m)));
  }

  function removeTag(i: number, personId: string) {
    setAlbum((prev) => prev.map((m, k) => (k === i ? { ...m, tags: (m.tags ?? []).filter((t) => t.id !== personId) } : m)));
  }

  function removeAlbumAt(i: number) {
    setAlbum((prev) => prev.filter((_, k) => k !== i));
  }

  function moveAlbumEarlier(i: number) {
    setAlbum((prev) => {
      if (i <= 0 || i >= prev.length) return prev;
      const next = [...prev];
      [next[i - 1], next[i]] = [next[i], next[i - 1]];
      return next;
    });
  }

  function fmtDuration(sec: number): string {
    const m = Math.floor(sec / 60);
    const r = Math.max(0, Math.round(sec % 60));
    return `${m}:${String(r).padStart(2, "0")}`;
  }

  async function startRecording() {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("الميكروفون مقفول", "لازم تسمح بالوصول للميكروفون عشان تسجل صوتك.");
      return;
    }
    await recorder.prepareToRecordAsync();
    recorder.record();
  }

  async function stopRecording() {
    await recorder.stop();
    const uri = recorder.uri;
    if (!uri) return;
    setMedia({ uri, name: `voice-${Date.now()}.m4a`, mime: "audio/mp4", kind: "audio" });
    setRecOpen(false);
  }

  const publish = async () => {
    if (stage !== "idle" && stage !== "done") return;
    if (!body.trim() && !media && !album.length) {
      Alert.alert("المنشور فاضي", "اكتب حاجة أو ضيف مرفق الأول.");
      return;
    }
    playSfx("publish");
    if (!me) {
      Alert.alert("محتاج تسجيل دخول", "سجّل دخولك الأول عشان تنشر.");
      return;
    }
    setError(null);
    setProgress(0);
    try {
      let mediaUrl: string | null = null;
      let mediaType: string | null = null;
      let coverUrl: string | null = null;
      let rdPaths: { "720"?: string; "480"?: string } | null = null;
      if (media) {
        setStage("uploading");
        setUploadStatus({ state: "uploading", percent: 0, kind: mediaKind(media.mime) });
        // ريميكس: لو الاتنين فيديو، بنركّب الأصلي فوق وتصويري تحت على الجهاز (ffmpeg) قبل الرفع
        let uploadMedia = media;
        if (remixOf && media.mime.startsWith("video")) {
          try {
            const { data: src } = await supabase.from("posts").select("media_url, media_type").eq("id", remixOf).maybeSingle();
            if (src?.media_url && (src.media_type ?? "").startsWith("video")) {
              const composed = await composeRemix(src.media_url, media.uri);
              if (composed) uploadMedia = { ...media, uri: composed, name: `remix-${Date.now()}.mp4`, mime: "video/mp4" };
            }
          } catch { /* نكمّل بالتضمين لو التركيب فشل */ }
        }
        // نسخ 720/480 على الجهاز بالـffmpeg: بتبدأ في الخلفية بالتوازي مع رفع الأصل (اللي بيتفضل بدون أي ضغط)
        const videoUpload = mediaKind(uploadMedia.mime) === "video";
        const eligible = videoUpload && canMakeRenditions() && !(uploadMedia.size && uploadMedia.size < RD_MIN_BYTES);
        const rdTask = eligible ? makeRenditions(uploadMedia.uri).catch(() => null) : Promise.resolve(null);
        mediaUrl = await uploadWithProgress(me.id, uploadMedia, (p) => {
          setProgress(p);
          setUploadStatus({ percent: p });
        });
        mediaType = mediaKind(uploadMedia.mime);
        if (videoUpload) {
          // رفع النسخ بعد الأصل — ولو فشلت أي نسخة النشر بيكمّل بالأصلي
          const local = await rdTask;
          if (local) {
            const out: { "720"?: string; "480"?: string } = {};
            for (const q of ["720", "480"] as const) {
              const lu = local[q];
              if (!lu) continue;
              try {
                out[q] = await uploadWithProgress(me.id, { uri: lu, name: `rendition-${q}-${Date.now()}.mp4`, mime: "video/mp4", kind: "video" } as PickedMedia, () => undefined);
              } catch { /* نسخة اختيارية */ }
            }
            if (out["720"] || out["480"]) rdPaths = out;
          }
        }
        if (mediaType === "video" && cover) {
          try {
            coverUrl = await uploadWithProgress(me.id, { uri: cover, name: "cover.jpg", mime: "image/jpeg", kind: "image" } as PickedMedia, () => undefined);
          } catch { coverUrl = null; /* الغلاف اختياري — النشر يكمل */ }
        }
      }
      // ألبوم: كل عنصر بيترفع لوحده — فشل عنصر مش بيوقف الباقي
      let albumItems: PostMediaItem[] = [];
      if (album.length) {
        setStage("uploading");
        setUploadStatus({ state: "uploading", percent: 0, kind: album[0].mime.startsWith("video") ? "video" : "image" });
        const n = album.length;
        const done: PostMediaItem[] = [];
        const failed: string[] = [];
        for (let i = 0; i < n; i++) {
          const item = album[i];
          try {
            const url = await uploadWithProgress(me.id, item, (pc) => {
              const total = Math.round(((i + pc / 100) / n) * 100);
              setProgress(total);
              setUploadStatus({ percent: total });
            });
            done.push({
              url,
              type: item.mime.startsWith("video") ? "video" : "image",
              ...(item.duration ? { dur: item.duration } : {}),
              ...(item.w && item.h ? { w: item.w, h: item.h } : {}),
              ...(item.tags?.length ? { tags: item.tags.map((t) => ({ id: t.id, username: t.username, name: t.name ?? null })) } : {}),
            });
          } catch {
            failed.push(item.name);
          }
        }
        if (!done.length) throw new Error("مقدرناش نرفع أي عنصر من الألبوم — جرّب تاني");
        if (failed.length) setError(`اترفع ${done.length} من ${n}. اللي مشي: ${failed.slice(0, 3).join(" · ")}`);
        albumItems = done;
        mediaUrl = done[0].url;
        mediaType = done[0].type;
      }
      setStage("saving");
      setUploadStatus({ state: "saving", percent: 100 });
      const hasAnyMedia = !!media || albumItems.length > 0;
      const row = {
          author_id: me.id,
          body: feeling ? `— بيحس إنه ${feeling} —\n${body.trim()}`.trim() : body.trim() || (remixOf ? remixCredit(remixHandle) : ""),
          media_url: mediaUrl,
          media_type: mediaType,
          ...(albumItems.length ? { media: albumItems as unknown as never } : {}),
          ...(mediaType === "video" ? { category: vcat } : {}),
          audience,
          expires_at: expiryToIso(expiry),
          allow_comments: allowComments,
          music: (music || mediaFilter || (cardStyle && !media) || (hasAnyMedia && (dlScope !== "all" || dlExtra.dlt || dlExtra.wm)) || coverUrl || aiMade || commentsFriendsOnly || remixOf || rdPaths ? { ...(music ?? {}), ...(remixOf ? { remix_of: remixOf, remix_credit: remixHandle } : {}), ...(commentsFriendsOnly ? { cm: "friends" } : {}), ...(hasAnyMedia && dlScope !== "all" ? { dl: dlScope } : {}), ...(hasAnyMedia && dlExtra.dlt ? { dlt: dlExtra.dlt } : {}), ...(hasAnyMedia && dlExtra.wm ? { wm: 1 } : {}), ...(mediaFilter ? { filter: mediaFilter, strength: filterStrength } : {}), ...(cardStyle && !media ? { card: cardStyle } : {}), ...(coverUrl ? { vc: coverUrl } : {}), ...(aiMade ? { ai: 1 } : {}), ...(rdPaths ? { rd: rdPaths } : {}) } : null) as unknown as never,
          mentions: mentioned.map((m) => ({ id: m.id, username: m.username, display_name: m.display_name })) as unknown as never,
      };
      if (schedIso) {
        const { author_id: _a, ...payload } = row;
        void _a;
        const { error: sErr } = await supabase.rpc("schedule_item", { p_kind: "post", p_payload: payload as never, p_publish_at: schedIso, p_tz: sched.tz });
        if (sErr) throw sErr;
        void AsyncStorage.removeItem("wanas.postDraft").catch(() => undefined);
        setStage("done");
        setUploadStatus({ state: "done", percent: 100 });
        Alert.alert("اتجدول", `هيتنشر ${formatLocal(schedIso)} بتوقيتك.`);
        router.back();
        return;
      }
      if (cancelRef.current) throw new Error(UPLOAD_CANCELLED);
      const { data: inserted, error: insertError } = await supabase
        .from("posts")
        .insert(row)
        .select("id")
        .single();
      if (insertError) throw insertError;
      if (!inserted?.id) throw new Error("المنشور مش اتسجل");
      if (pollOn) {
        const opts = pollOpts.map((o) => o.trim()).filter(Boolean).slice(0, 4);
        if (opts.length >= 2) await (supabase.from as unknown as (n: string) => { insert: (r: object) => Promise<unknown> })("post_polls").insert({ post_id: inserted.id, options: opts });
      }
      if (audience === "specific") await saveAudienceMembers("post_audience_members", "post_id", inserted.id, specificIds);
      // إشعار واحد لكل شخص اتوسم على أي عنصر (من غير تكرار) — بنقرأ الوسوم المحفوظة فعليًا (تريجر tag_privacy بيشيل اللي مانع الوسم)
      const { data: storedRow } = await supabase.from("posts").select("media").eq("id", inserted.id).maybeSingle();
      const taggedIds = Array.from(new Set(postMediaItems(storedRow).flatMap((it) => (it.tags ?? []).map((t) => t.id)))).filter((id) => id !== me.id);
      if (taggedIds.length) {
        const rows = taggedIds.map((rid) => ({ recipient_id: rid, actor_id: me.id, kind: "tag", payload: { post: inserted.id, text: body.slice(0, 120) } }));
        const { tErr } = { tErr: (await supabase.from("notifications").insert(rows)).error };
        if (tErr) setError("المنشور اتنشر، بس إشعار الوسم ماوصلش: " + errorMessage(tErr));
      }
      if (mentioned.length) {
        // إشعار لكل شخص اتعمله منشن في العنوان
        const rows = mentioned
          .filter((m) => m.id !== me.id)
          .map((m) => ({ recipient_id: m.id, actor_id: me.id, kind: "mention", payload: { post: inserted.id, text: body.slice(0, 120) } }));
        if (rows.length) {
          const { error: nErr } = await supabase.from("notifications").insert(rows);
          if (nErr) Alert.alert("المنشور اتنشر", "بس إشعار المنشن ماوصلش لحد: " + errorMessage(nErr));
        }
      }
      void AsyncStorage.removeItem("wanas.postDraft").catch(() => undefined);
      playSfx("done");
      setStage("done");
      setUploadStatus({ state: "done", percent: 100 });
      // إشعار على الموبايل بعد النشر الفعلي (مش قبل الحفظ)
      void Notifications.scheduleNotificationAsync({
        content: {
          title: "تم النشر",
          body: albumItems.length
            ? `${albumItems.length} عناصر اترفعت وظهرت أول حاجة في آخر الأخبار.`
            : media
            ? media.mime.startsWith("video")
              ? "الفيديو اترفع وظهر أول حاجة في آخر الأخبار."
              : media.mime.startsWith("audio")
                ? "المنشور الصوتي اترفع وظهر أول حاجة في آخر الأخبار."
                : media.mime.startsWith("image")
                  ? "الصورة اترفعت وظهرت أول حاجة في آخر الأخبار."
                  : "الملف اترفع وظهر أول حاجة في آخر الأخبار."
            : "منشورك ظهر أول حاجة في آخر الأخبار.",
        },
        trigger: null,
      }).catch(() => undefined);
    } catch (e) {
      setStage("idle");
      setUploadStatus({ state: "idle", percent: 0 });
      if (isUploadCancelled(e)) {
        // «تجاهل»: الرفع اتلغى فعليًا — مفيش منشور ومفيش أثر
        setProgress(0);
        setError("اتلغى الرفع — مفيش حاجة اتنشرت.");
        return;
      }
      playUiSound("error");
      setError(errorMessage(e, "النشر مش تم — جرّب تاني"));
    }
  };

  const remaining = MAX_CHARS - body.length;
  const audienceLabel = AUDIENCES.find((a) => a.key === audience)?.label ?? "الكل";
  const busy = stage === "uploading" || stage === "saving";

  // مسودة: بنحفظ النص لو المستخدم قفل وفيه محتوى، ونرجّعه أول ما يفتح الشاشة
  useEffect(() => {
    void AsyncStorage.getItem("wanas.postDraft").then((d) => { if (d) { try { const j = JSON.parse(d) as { body?: string; audience?: AudienceKey }; setBody((b) => b || j.body || ""); if (j.audience && AUDIENCES.some((a) => a.key === j.audience)) setAudience(j.audience); } catch { setBody((b) => b || d); } } }).catch(() => undefined);
  }, []);
  const closeWithDraft = useCallback(() => {
    if (!body.trim() && !media) return router.back();
    Alert.alert("تحفظ كمسودة؟", "فيه محتوى لسه ما اتنشرش.", [
      { text: "إكمال الكتابة", style: "cancel" },
      { text: "تجاهل", style: "destructive", onPress: () => { void AsyncStorage.removeItem("wanas.postDraft").catch(() => undefined); router.back(); } },
      { text: "حفظ كمسودة", onPress: () => { void AsyncStorage.setItem("wanas.postDraft", JSON.stringify({ body, audience })).catch(() => undefined); router.back(); } },
    ]);
  }, [body, media, router]);

  if (stage === "done") {
    return (
      <ScreenShell keyboardManaged>
        <View style={styles.successWrap}>
          <View style={styles.successIcon}>
            <Ionicons name="checkmark" size={44} color={colors.ink} />
          </View>
          <Text style={styles.successTitle}>تم النشر</Text>
          <Text style={styles.successSub}>
            {media
              ? media.mime.startsWith("video")
                ? "الفيديو اترفع وظهر أول حاجة في آخر الأخبار."
                : media.mime.startsWith("audio")
                  ? "المنشور الصوتي اترفع وظهر أول حاجة في آخر الأخبار."
                  : media.mime.startsWith("image")
                    ? "الصورة اترفعت وظهرت أول حاجة في آخر الأخبار."
                    : "الملف اترفع وظهر أول حاجة في آخر الأخبار."
              : "المنشور ظهر أول حاجة في آخر الأخبار."}
          </Text>
          <Pressable style={styles.primary} onPress={() => router.replace("/(tabs)")}>
            <Text style={styles.primaryText}>روح للأخبار</Text>
          </Pressable>
        </View>
      </ScreenShell>
    );
  }

  return (
    <ScreenShell keyboardManaged>
      <KeyboardAvoid style={{ flex: 1 }} behavior="padding">
        <View style={styles.topBar}>
          <Pressable onPress={closeWithDraft} hitSlop={12} disabled={busy}>
            <Ionicons name="close" size={26} color={colors.text} />
          </Pressable>
          <Text style={styles.title}>منشور جديد</Text>
          <Pressable onPress={publish} disabled={busy} style={[styles.publishBtn, busy && { opacity: 0.6 }]}>
            {busy ? <ActivityIndicator size="small" color={colors.ink} /> : <Text style={styles.publishText}>{schedIso ? "جدوِل" : "انشر"}</Text>}
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          <View style={styles.authorRow}>
            <Avatar initial={(me?.name ?? "و")[0]} color={colors.surface3} size={40} userId={me?.id} />
            <View style={{ flex: 1 }}>
              <Text style={styles.authorName}>{me?.name ?? "—"}</Text>
              <Pressable style={styles.audienceBtn} onPress={() => setAudienceOpen(true)}>
                <Ionicons name="earth-outline" size={13} color={colors.goldText} />
                <Text style={styles.audienceBtnText}>{audienceLabel}</Text>
                <Ionicons name="chevron-down" size={13} color={colors.goldText} />
              </Pressable>
            </View>
          </View>

          {!!remixOf && (
            <View style={styles.remixBanner}>
              <Ionicons name="git-compare-outline" size={18} color={colors.goldText} />
              <View style={{ flex: 1 }}>
                <Text style={styles.remixTitle}>ريميكس مع {remixName ?? "صاحب الفيديو"}</Text>
                <Text style={styles.remixHint}>
                  {media && media.mime.startsWith("video") && canComposeOnDevice()
                    ? "هنركّب الأصلي فوق وتصويرك تحت في فيديو واحد، وباسمه كريدت."
                    : "منشورك هيعرض الفيديو الأصلي جنب كليبك، وباسمه كريدت."}
                </Text>
              </View>
              <Pressable onPress={() => router.push(`/post/${remixOf}` as never)} hitSlop={8} accessibilityLabel="شوف الأصل">
                <Ionicons name="open-outline" size={16} color={colors.muted} />
              </Pressable>
            </View>
          )}
          {!!feeling && (
            <View style={styles.feelingChip}>
              <Text style={styles.feelingText}>بيحس إنه {feeling}</Text>
              <Pressable onPress={() => setFeeling(null)} hitSlop={8}>
                <Ionicons name="close" size={14} color={colors.muted} />
              </Pressable>
            </View>
          )}
          {showMentions && (
            <MentionSuggest query={mentionQuery} visible title="منشن لحد في العنوان" onPick={pickMention} />
          )}
          <TextInput
            style={styles.input}
            placeholder="هتونسنا النهارده بإيه؟"
            placeholderTextColor={colors.muted}
            value={body}
            onChangeText={setBody}
            multiline
            maxLength={MAX_CHARS}
            textAlignVertical="top"
            editable={!busy}
          />
          <Text style={[styles.counter, remaining < 200 && { color: colors.red }]}>{remaining} حرف متبقي</Text>
          <View style={{ flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", marginTop: 6 }}>
            <Text style={{ color: colors.text, fontSize: 13.5, fontFamily: "Cairo_700Bold" }}>أضف استطلاع رأي</Text>
            <PollSwitch value={pollOn} onValueChange={setPollOn} trackColor={{ true: colors.gold, false: colors.border }} />
          </View>
          {pollOn && (
            <View style={{ gap: 8, marginTop: 6 }}>
              {pollOpts.map((o, i) => (
                <TextInput key={i} value={o} maxLength={40} placeholder={`الاختيار ${i + 1}`} placeholderTextColor={colors.muted}
                  onChangeText={(v) => setPollOpts((cur) => cur.map((x, j) => (j === i ? v : x)))}
                  style={{ color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, textAlign: "right" }} />
              ))}
              {pollOpts.length < 4 && <Pressable onPress={() => setPollOpts((c) => [...c, ""])}><Text style={{ color: colors.goldText, fontSize: 13, textAlign: "right" }}>+ اختيار تاني</Text></Pressable>}
            </View>
          )}
          <Text style={styles.groupLabel}>مساعدة للكتابة</Text>
          <View style={styles.extraRow}>
            <Pressable style={styles.extraChip} onPress={() => setTemplatesOpen((v) => !v)}>
              <Ionicons name="albums-outline" size={20} color={colors.goldText} />
              <Text style={styles.extraText} numberOfLines={2}>أفكار</Text>
            </Pressable>
            <Pressable style={styles.extraChip} onPress={() => setStudioOpen(true)} accessibilityLabel="قوالب كتابة">
              <Ionicons name="color-palette-outline" size={20} color={colors.goldText} />
              <Text style={styles.extraText} numberOfLines={2}>قوالب كتابة</Text>
            </Pressable>
            <Pressable style={styles.extraChip} onPress={() => setAiOpen(true)} accessibilityLabel="اكتبلي كابشن">
              <Ionicons name="sparkles-outline" size={20} color={colors.goldText} />
              <Text style={styles.extraText} numberOfLines={2}>كابشن ذكي</Text>
            </Pressable>
            <Pressable style={styles.extraChip} onPress={() => setMusicOpen(true)}>
              <Ionicons name="musical-notes-outline" size={20} color={colors.goldText} />
              <Text style={styles.extraText} numberOfLines={2}>{music ? music.title.slice(0, 16) : "موسيقى"}</Text>
            </Pressable>
            {!!music && (
              <Pressable style={styles.extraChip} onPress={() => setMusic(null)}>
                <Ionicons name="close" size={20} color={colors.muted} />
                <Text style={styles.extraText} numberOfLines={2}>شيل الموسيقى</Text>
              </Pressable>
            )}
          </View>
          {templatesOpen && (
            <View style={styles.templatesBox}>
              <Text style={[styles.templateTitle, { width: "100%", fontSize: 13 }]}>أفكار للمنشور</Text>
              {POST_TEMPLATES.map((tp) => (
                <Pressable
                  key={tp.key}
                  style={styles.templateCard}
                  onPress={() => {
                    setBody((b) => (b.trim() ? `${b}\n\n${tp.body}` : tp.body));
                    setTemplatesOpen(false);
                  }}
                >
                  <Text style={styles.templateTitle}>{tp.title}</Text>
                  <Text numberOfLines={2} style={styles.templatePreview}>{tp.body}</Text>
                </Pressable>
              ))}
            </View>
          )}

          {!media && (
            <View style={{ gap: 10 }}>
              <CardStylePicker value={cardStyle} onChange={setCardStyle} onOpenTemplates={() => setStudioOpen(true)} />
              {!!cardStyle && <TextCard text={body} styleKey={cardStyle} compact />}
            </View>
          )}

          <View style={{ marginHorizontal: 16, marginVertical: 8 }}><SchedulePicker value={sched} onChange={setSched} /></View>
          {!!media && (
            <View style={styles.mediaCard}>
              {media.mime.startsWith("image") ? (
                <View>
                  <Image source={{ uri: media.uri }} style={styles.mediaImg} resizeMode="cover" />
                  <FilterLayers filter={mediaFilter} strength={filterStrength} uri={media.uri} />
                </View>
              ) : (
                <View style={styles.fileRow}>
                  <Ionicons
                    name={media.mime.startsWith("video") ? "videocam" : media.mime.startsWith("audio") ? "mic" : "document-text"}
                    size={26}
                    color={colors.goldText}
                  />
                  <Text numberOfLines={1} style={styles.fileName}>{media.name}</Text>
                </View>
              )}
              <View style={{ paddingHorizontal: 10, paddingTop: 10, gap: 6 }}>
                <Text style={{ color: colors.muted, fontSize: 12, textAlign: "right" }}>مين يقدر ينزّل المحتوى ده؟</Text>
                <View style={{ flexDirection: "row-reverse", gap: 8 }}>
                  {([["all", "الجميع"], ["friends", "الأصدقاء"], ["me", "أنا بس"]] as const).map(([k, label]) => (
                    <Pressable key={k} onPress={() => setDlScope(k)} style={{ minHeight: 40, justifyContent: "center", paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: dlScope === k ? colors.goldText : colors.border, backgroundColor: dlScope === k ? colors.gold : colors.surface3 }}>
                      <Text style={{ color: dlScope === k ? colors.ink : colors.text, fontSize: 12, fontWeight: dlScope === k ? "bold" : "normal" }}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              {media.mime.startsWith("video") && <VideoCoverPicker uri={media.uri} durationSec={media.duration} value={cover} onChange={setCover} />}
              {(media.mime.startsWith("image") || media.mime.startsWith("video")) && (
                <View style={{ padding: 10, gap: 10 }}>
                  <FilterPicker uri={media.mime.startsWith("image") ? media.uri : (cover ?? null)} value={mediaFilter} strength={filterStrength} onChange={setMediaFilter} onStrength={setFilterStrength} />
                  <Text style={{ color: colors.muted, fontSize: 11.5, textAlign: "right" }}>الصور والفيديو بتترفع بجودتها الأصلية دايمًا، من غير أي ضغط.</Text>
                </View>
              )}
              {!busy && (
                <Pressable style={styles.removeMedia} onPress={() => { setMedia(null); setCover(null); }}>
                  <Ionicons name="close" size={16} color="#fff" />
                </Pressable>
              )}
            </View>
          )}

          {album.length > 0 && (
            <View style={styles.albumBox}>
              <View style={styles.albumHead}>
                <Text style={styles.albumTitle}>ألبوم المنشور</Text>
                <Text style={styles.albumCount}>{`${album.length}/${MAX_POST_MEDIA}`}</Text>
              </View>
              <View style={styles.albumGrid}>
                {album.map((m, i) => (
                  <View key={`${m.uri}-${i}`} style={styles.albumCell}>
                    {m.mime.startsWith("video") ? (
                      <View style={[styles.albumThumb, styles.albumVideoThumb]}>
                        <Ionicons name="videocam" size={22} color="#fff" />
                        {!!m.duration && <Text style={styles.albumDur}>{fmtDuration(m.duration)}</Text>}
                      </View>
                    ) : (
                      <Image source={{ uri: m.uri }} style={styles.albumThumb} resizeMode="cover" />
                    )}
                    <View style={styles.albumOrder}><Text style={styles.albumOrderText}>{i + 1}</Text></View>
                    {!busy && (
                      <Pressable style={styles.albumRemove} onPress={() => removeAlbumAt(i)} accessibilityLabel="شيل العنصر">
                        <Ionicons name="close" size={13} color="#fff" />
                      </Pressable>
                    )}
                    {i > 0 && !busy && (
                      <Pressable style={styles.albumMove} onPress={() => moveAlbumEarlier(i)} accessibilityLabel="قدّم العنصر">
                        <Text style={styles.albumMoveText}>رتّب</Text>
                      </Pressable>
                    )}
                    {!busy && (
                      <Pressable style={styles.albumTagBtn} onPress={() => openTagsFor(i)} accessibilityLabel="وسم أشخاص على العنصر">
                        <Ionicons name="pricetag" size={11} color={colors.ink} />
                        {!!(m.tags?.length) && <Text style={styles.albumTagCount}>{m.tags.length}</Text>}
                      </Pressable>
                    )}
                  </View>
                ))}
              </View>
              <Pressable style={[styles.albumAdd, (busy || album.length >= MAX_POST_MEDIA) && { opacity: 0.55 }]} onPress={() => void addAlbum()} disabled={busy || album.length >= MAX_POST_MEDIA}>
                <Ionicons name="add" size={18} color={colors.goldText} />
                <Text style={styles.albumAddText}>{album.length >= MAX_POST_MEDIA ? `وصلت للحد (${MAX_POST_MEDIA} عنصر)` : `زوّد صور أو فيديو (${album.length} من ${MAX_POST_MEDIA})`}</Text>
              </Pressable>
              {tagTarget != null && !!(album[tagTarget]?.tags?.length) && (
                <View style={styles.tagsBox}>
                  <Text style={styles.tagsTitle}>{`متوسمين على العنصر ${tagTarget + 1}`}</Text>
                  <View style={styles.tagsRow}>
                    {(album[tagTarget]?.tags ?? []).map((t) => (
                      <View key={t.id} style={styles.tagChip}>
                        <Text style={styles.tagChipText} numberOfLines={1}>{t.name || t.username}</Text>
                        <Pressable onPress={() => removeTag(tagTarget, t.id)} hitSlop={8} accessibilityLabel="شيل الوسم">
                          <Ionicons name="close" size={12} color={colors.ink} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                </View>
              )}
              <Text style={styles.hint}>الرقم = ترتيب الظهور في المنشور. «رتّب» بيقدّم العنصر خطوة، وزرار الإغلاق بيشيله. أيقونة الوسم بتحطّ أشخاص على العنصر ده لوحده. الصور والفيديو بيترفعوا بجودتهم الأصلية.</Text>
            </View>
          )}

          {busy && (
            <View style={styles.progressCard}>
              <View style={styles.progressHead}>
                <Text style={styles.progressLabel}>
                  {stage === "uploading" ? `جاري تحميل منشورك… ${progress}%` : "بنسجل المنشور…"}
                </Text>
                <ActivityIndicator size="small" color={colors.goldText} />
                <Pressable
                  onPress={() => { cancelRef.current = true; cancelUploads(); setStage("idle"); setUploadStatus({ state: "idle", percent: 0 }); setProgress(0); setError("اتلغى الرفع — مفيش حاجة اتنشرت."); }}
                  hitSlop={8}
                  style={styles.cancelBtn}
                  accessibilityRole="button"
                  accessibilityLabel="تجاهل الرفع"
                >
                  <Ionicons name="close" size={14} color={colors.text} />
                  <Text style={styles.cancelTx}>تجاهل</Text>
                </Pressable>
              </View>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${stage === "saving" ? 100 : progress}%` }]} />
              </View>
            </View>
          )}
          {!!error && <Text style={styles.error}>{error}</Text>}

          {!!media && mediaKind(media.mime) === "video" && (
            <>
              <Text style={styles.groupLabel}>قسم الفيديو</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: "row-reverse", gap: 8 }}>
                {VIDEO_CATEGORIES.map((c) => (
                  <Pressable key={c.key} onPress={() => setVcat(c.key)} style={[styles.catPick, vcat === c.key && styles.catPickOn]} accessibilityLabel={c.label}>
                    <Text style={[styles.catPickText, vcat === c.key && { color: colors.ink }]}>{c.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </>
          )}
          <Text style={styles.groupLabel}>أضف للمنشور</Text>
          <View style={styles.tools}>
            <Tool icon="image-outline" label="صورة" onPress={() => attach("image")} disabled={busy} />
            <Tool icon="videocam-outline" label="فيديو" onPress={() => attach("video")} disabled={busy} />
            <Tool icon="images-outline" label="ألبوم" onPress={() => void addAlbum()} disabled={busy} />
            <Tool icon="document-outline" label="ملف / PDF" onPress={() => attach("file")} disabled={busy} />
            <Tool icon="mic-outline" label="سجّل صوتك" onPress={() => setRecOpen(true)} disabled={busy} />
            <Tool icon="sparkles-outline" label={aiMade ? "ذكاء اصطناعي: نعم" : "اتعمل بـ AI؟"} onPress={() => setAiMade((v) => !v)} disabled={busy} />
            <Tool icon="musical-notes-outline" label="صوت جاهز" onPress={() => attach("audio")} disabled={busy} />
            <Tool
              icon={allowComments ? "chatbubbles-outline" : "chatbubble-ellipses-outline"}
              label={!allowComments ? "التعليقات مقفولة" : commentsFriendsOnly ? "التعليقات للأصدقاء" : "التعليقات مفتوحة"}
              onPress={() => {
                // مفتوحة → للأصدقاء → مقفولة → مفتوحة
                if (allowComments && !commentsFriendsOnly) setCommentsFriendsOnly(true);
                else if (allowComments) { setAllowComments(false); setCommentsFriendsOnly(false); }
                else setAllowComments(true);
              }}
              disabled={busy}
              active={allowComments}
            />
          </View>

          <Text style={styles.hint}>
            المرفق بيتّرفع فعليًا على التخزين الخاص قبل النشر، ورسالة النجاح بتظهر بس بعد حفظ المنشور.
          </Text>
        </ScrollView>
      </KeyboardAvoid>

      {/* اختيار الجمهور */}
      <MusicPicker visible={musicOpen} onClose={() => setMusicOpen(false)} onPick={(t) => { setMusic(t); setMusicOpen(false); }} />
      <AudiencePicker visible={pickerOpen} onClose={() => setPickerOpen(false)} selected={specificIds} onChange={setSpecificIds} expiry={expiry} onExpiry={setExpiry} />
      <Modal visible={audienceOpen} transparent animationType="fade" onRequestClose={() => setAudienceOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setAudienceOpen(false)}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>مين يشوف المنشور؟</Text>
            {AUDIENCES.map((a) => (
              <Pressable
                key={a.key}
                style={[styles.audienceRow, audience === a.key && styles.audienceRowActive]}
                onPress={() => {
                  setAudience(a.key);
                  setAudienceOpen(false);
                  if (a.key === "specific") setPickerOpen(true);
                }}
              >
                <Ionicons name={a.icon} size={20} color={audience === a.key ? colors.ink : colors.text} />
                <Text style={[styles.audienceRowText, audience === a.key && { color: colors.ink }]}>{a.label}</Text>
                {audience === a.key && <Ionicons name="checkmark" size={18} color={colors.ink} />}
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>

      {/* تسجيل صوتي مباشر */}
      <Modal visible={recOpen} transparent animationType="slide" onRequestClose={() => setRecOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>تسجيل صوتي</Text>
            <Text style={styles.recTimer}>
              {Math.floor((recState.durationMillis ?? 0) / 60000)}:
              {String(Math.floor(((recState.durationMillis ?? 0) % 60000) / 1000)).padStart(2, "0")}
              {" / 5:00"}
            </Text>
            <View style={styles.recRow}>
              {recState.isRecording ? (
                <Pressable style={styles.recStop} onPress={stopRecording}>
                  <Ionicons name="stop" size={30} color="#fff" />
                </Pressable>
              ) : (
                <Pressable style={styles.recStart} onPress={startRecording}>
                  <Ionicons name="mic" size={30} color={colors.ink} />
                </Pressable>
              )}
            </View>
            <Text style={styles.hint}>
              {recState.isRecording ? "بتسجل دلوقتي… دوس لإيقاف التسجيل" : `اضغط للميكروفون · أقصى مدة ${MAX_AUDIO_SECONDS / 60} دقايق`}
            </Text>
            <Pressable onPress={() => setRecOpen(false)}>
              <Text style={styles.cancel}>إلغاء</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <AiCaptionModal visible={aiOpen} seed={body} onClose={() => setAiOpen(false)} onPick={(t) => setBody(t)} />
      <TemplateStudio
        visible={studioOpen}
        initialText={body}
        initialGrad={cardStyle}
        onClose={() => setStudioOpen(false)}
        onDone={(m, t) => { setMedia(m); setCover(null); setCardStyle(null); setBody((b) => b.trim() || t); setStudioOpen(false); }}
      />
      <TagPeopleSheet
        visible={tagSheetOpen}
        onClose={() => setTagSheetOpen(false)}
        already={tagTarget != null ? (album[tagTarget]?.tags ?? []).map((t) => t.id) : []}
        onDone={(people) => { if (tagTarget != null) addTags(tagTarget, people); }}
      />
      <FeelingsSheet visible={feelingsOpen} onClose={() => setFeelingsOpen(false)} onSelect={setFeeling} />
    </ScreenShell>
  );
}

function Tool({
  icon,
  label,
  onPress,
  disabled,
  active,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <Pressable style={[styles.tool, disabled && { opacity: 0.5 }]} onPress={onPress} disabled={disabled}>
      <DrawnIcon name={icon} size={20} color={active === false ? colors.muted : colors.goldText} />
      <Text style={[styles.toolText, active === false && { color: colors.muted }]} numberOfLines={2}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    remixBanner: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: colors.surface2, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: colors.border },
    remixTitle: { color: colors.text, fontFamily: "Cairo_700Bold", fontSize: 13.5, textAlign: "right" },
    remixHint: { color: colors.muted, fontSize: 11.5, textAlign: "right", lineHeight: 17, marginTop: 2 },
    topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
    title: { color: colors.text, fontSize: 19, fontFamily: "Cairo_700Bold", fontWeight: "bold", flex: 1, textAlign: "right" },
    publishBtn: { backgroundColor: colors.gold, paddingHorizontal: 18, paddingVertical: 9, borderRadius: 999, minWidth: 72, alignItems: "center" },
    publishText: { color: colors.ink, fontSize: 14, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    authorRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
    authorName: { color: colors.text, fontSize: 14, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    audienceBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, alignSelf: "flex-end", borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, marginTop: 4 },
    audienceBtnText: { color: colors.goldText, fontSize: 11 },
    input: { color: colors.text, fontSize: 17, lineHeight: 26, minHeight: 72, textAlign: "right" },
    counter: { color: colors.text, opacity: 0.85, fontSize: 12.5, textAlign: "left", fontFamily: "Cairo_700Bold" },
    mediaCard: { borderRadius: 18, overflow: "hidden", backgroundColor: colors.surface2, minHeight: 120, justifyContent: "center" },
    mediaImg: { width: "100%", height: 220 },
    fileRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, padding: 16 },
    fileName: { color: colors.text, fontSize: 13, flex: 1, textAlign: "right" },
    removeMedia: { position: "absolute", top: 8, left: 8, backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 14, padding: 5 },
    albumBox: { gap: 10, padding: 12, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    albumHead: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
    albumTitle: { color: colors.text, fontSize: 13.5, fontFamily: "Cairo_700Bold", textAlign: "right" },
    albumCount: { color: colors.muted, fontSize: 11.5 },
    albumGrid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
    albumCell: { width: "31.2%", aspectRatio: 1, borderRadius: 12, overflow: "hidden", backgroundColor: colors.surface2 },
    albumThumb: { width: "100%", height: "100%" },
    albumVideoThumb: { alignItems: "center", justifyContent: "center", backgroundColor: "#1d1b26" },
    albumDur: { position: "absolute", bottom: 5, left: 6, color: "#fff", fontSize: 10, fontFamily: "Cairo_600SemiBold" },
    albumOrder: { position: "absolute", top: 5, right: 5, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center" },
    albumOrderText: { color: colors.ink, fontSize: 11, fontFamily: "Cairo_700Bold" },
    albumRemove: { position: "absolute", top: 4, left: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(0,0,0,0.62)", alignItems: "center", justifyContent: "center" },
    albumMove: { position: "absolute", bottom: 4, right: 4, paddingHorizontal: 8, height: 22, borderRadius: 8, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    albumMoveText: { color: colors.ink, fontSize: 10.5, fontFamily: "Cairo_700Bold" },
    albumTagBtn: { position: "absolute", bottom: 4, left: 4, flexDirection: "row-reverse", alignItems: "center", gap: 2, paddingHorizontal: 7, height: 22, borderRadius: 8, backgroundColor: colors.gold, justifyContent: "center" },
    albumTagCount: { color: colors.ink, fontSize: 10, fontFamily: "Cairo_700Bold" },
    tagsBox: { gap: 6, padding: 10, borderRadius: 14, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
    tagsTitle: { color: colors.goldText, fontSize: 12, fontFamily: "Cairo_700Bold", textAlign: "right" },
    tagsRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
    tagChip: { flexDirection: "row-reverse", alignItems: "center", gap: 5, backgroundColor: colors.surface, borderRadius: 14, paddingHorizontal: 9, paddingVertical: 5, borderWidth: 1, borderColor: colors.border },
    tagChipText: { color: colors.text, fontSize: 11.5, fontFamily: "Cairo_600SemiBold", maxWidth: 110 },
    albumAdd: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 46, borderRadius: 14, borderWidth: 1.5, borderColor: colors.goldText, backgroundColor: colors.background },
    albumAddText: { color: colors.goldText, fontSize: 13, fontFamily: "Cairo_700Bold" },
    progressCard: { backgroundColor: colors.surface, borderRadius: 24, padding: 12, gap: 8, borderWidth: 1, borderColor: colors.border },
    progressHead: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
    progressLabel: { color: colors.text, fontSize: 12.5 },
    cancelBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.surface2 },
  cancelTx: { color: colors.text, fontSize: 11.5 },
  progressTrack: { height: 7, borderRadius: 4, backgroundColor: colors.surface3, overflow: "hidden" },
    progressFill: { height: "100%", backgroundColor: colors.gold, borderRadius: 4 },
    error: { color: colors.red, fontSize: 12.5, textAlign: "right" },
    tools: { flexDirection: "row-reverse", gap: 8, flexWrap: "wrap" },
    catPick: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 16, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
    catPickOn: { backgroundColor: colors.gold, borderColor: colors.gold },
    catPickText: { color: colors.text, fontSize: 12.5, fontFamily: "Cairo_600SemiBold" },
    groupLabel: { color: colors.goldText, fontSize: 12, fontFamily: "Cairo_700Bold", textAlign: "right", marginTop: 6 },
    tool: { width: "22.8%", minHeight: 74, flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: colors.surface, borderRadius: 14, paddingHorizontal: 4, paddingVertical: 10, borderWidth: 1, borderColor: colors.border },
    toolText: { color: colors.text, fontSize: 11, textAlign: "center", lineHeight: 15 },
    hint: { color: colors.muted, fontSize: 10.5, textAlign: "right", lineHeight: 16 },
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.65)", justifyContent: "flex-end" },
    sheet: { backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, gap: 10 },
    sheetTitle: { color: colors.text, fontSize: 16, fontFamily: "Cairo_700Bold", fontWeight: "bold", textAlign: "right" },
    audienceRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, padding: 13, borderRadius: 12, backgroundColor: colors.surface },
    audienceRowActive: { backgroundColor: colors.gold },
    audienceRowText: { color: colors.text, fontSize: 13.5, flex: 1, textAlign: "right" },
    recTimer: { color: colors.text, fontSize: 22, textAlign: "center", fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    recRow: { alignItems: "center" },
    recStart: { width: 74, height: 74, borderRadius: 37, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    recStop: { width: 74, height: 74, borderRadius: 37, backgroundColor: colors.red, alignItems: "center", justifyContent: "center" },
    cancel: { color: colors.muted, fontSize: 13, textAlign: "center", paddingVertical: 6 },
    successWrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 30 },
    successIcon: { width: 92, height: 92, borderRadius: 46, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" },
    successTitle: { color: colors.text, fontSize: 24, fontFamily: "Cairo_900Black", fontWeight: "900" },
    successSub: { color: colors.muted, fontSize: 13, textAlign: "center", lineHeight: 21 },
    primary: { backgroundColor: colors.gold, borderRadius: 999, height: 52, paddingHorizontal: 28, alignItems: "center", justifyContent: "center", marginTop: 8 },
    primaryText: { color: colors.ink, fontFamily: "Cairo_700Bold", fontWeight: "bold" },
    feelingChip: { flexDirection: "row-reverse", alignItems: "center", gap: 8, alignSelf: "flex-end", backgroundColor: colors.background, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 8 },
    feelingText: { color: colors.goldText, fontSize: 12 },
    extraRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, marginTop: 6 },
    extraChip: { width: "22.8%", minHeight: 74, flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: colors.surface, borderRadius: 14, paddingHorizontal: 4, paddingVertical: 10, borderWidth: 1, borderColor: colors.border },
    extraText: { color: colors.text, fontSize: 11, textAlign: "center", lineHeight: 15 },
    templatesBox: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, marginTop: 8 },
    templateCard: { width: "47%", backgroundColor: colors.background, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 9, gap: 3 },
    templateTitle: { color: colors.goldText, fontSize: 12, fontWeight: "800", textAlign: "right" },
    templatePreview: { color: colors.muted, fontSize: 10.5, textAlign: "right", lineHeight: 15 },
  }),
);

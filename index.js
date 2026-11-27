/**
 * نقطة إقلاع التطبيق.
 *
 * الافتراضي في Expo إن `expo-router/entry` بيتحمّل على طول. المشكلة إن أي خطأ
 * بيحصل وقت تحميل أي موديول (module-eval) قبل كده بيموت التطبيق في نسخة
 * الـrelease من غير أي أثر — وده بالظبط اللي بيخلّي التطبيق يقفل بعد شاشة
 * البداية من غير ما نعرف السبب.
 *
 * هنا بنركّب معالج الأخطاء الأول، وبنحمّل الراوتر جوه try/catch، فلو أي موديول
 * وقع بنبعته للسيرفر (client_error_reports) بدل ما يختفي.
 */
const boot = (stage) => {
  try {
    global.__wanasBootStage = stage;
  } catch {
    /* مش مهم */
  }
};

boot("start");

let crash = null;
try {
  crash = require("./lib/crash-report");
  crash.installGlobalCrashHandler();
  boot("handler-ready");
} catch {
  crash = null;
}

// تشخيص: بنحمّل كل موديول لوحده عشان نعرف أنهي واحد بيرمي خطأ وقت التحميل
const __probe = [
  ["lib/_core/api", () => require("./lib/_core/api")],
  ["lib/_core/auth", () => require("./lib/_core/auth")],
  ["lib/_core/manus-runtime", () => require("./lib/_core/manus-runtime")],
  ["lib/_core/nativewind-pressable", () => require("./lib/_core/nativewind-pressable")],
  ["lib/_core/theme", () => require("./lib/_core/theme")],
  ["lib/active-call", () => require("./lib/active-call")],
  ["lib/app-config", () => require("./lib/app-config")],
  ["lib/auth-errors", () => require("./lib/auth-errors")],
  ["lib/boot-trace", () => require("./lib/boot-trace")],
  ["lib/call-settings", () => require("./lib/call-settings")],
  ["lib/calls", () => require("./lib/calls")],
  ["lib/chat-access", () => require("./lib/chat-access")],
  ["lib/chat-preferences", () => require("./lib/chat-preferences")],
  ["lib/councils", () => require("./lib/councils")],
  ["lib/crash-report", () => require("./lib/crash-report")],
  ["lib/download", () => require("./lib/download")],
  ["lib/errors", () => require("./lib/errors")],
  ["lib/excellence", () => require("./lib/excellence")],
  ["lib/fonts", () => require("./lib/fonts")],
  ["lib/i18n-extra", () => require("./lib/i18n-extra")],
  ["lib/i18n", () => require("./lib/i18n")],
  ["lib/jitsi", () => require("./lib/jitsi")],
  ["lib/media-quality", () => require("./lib/media-quality")],
  ["lib/media", () => require("./lib/media")],
  ["lib/motion", () => require("./lib/motion")],
  ["lib/oauth", () => require("./lib/oauth")],
  ["lib/offline-queue", () => require("./lib/offline-queue")],
  ["lib/prayer-alerts", () => require("./lib/prayer-alerts")],
  ["lib/prayer", () => require("./lib/prayer")],
  ["lib/push", () => require("./lib/push")],
  ["lib/reactions", () => require("./lib/reactions")],
  ["lib/share", () => require("./lib/share")],
  ["lib/social", () => require("./lib/social")],
  ["lib/supabase", () => require("./lib/supabase")],
  ["lib/theme-provider", () => require("./lib/theme-provider")],
  ["lib/theme-runtime", () => require("./lib/theme-runtime")],
  ["lib/translate", () => require("./lib/translate")],
  ["lib/trpc", () => require("./lib/trpc")],
  ["lib/ui-sounds", () => require("./lib/ui-sounds")],
  ["lib/upload-status", () => require("./lib/upload-status")],
  ["lib/upload", () => require("./lib/upload")],
  ["lib/user-state", () => require("./lib/user-state")],
  ["lib/utils", () => require("./lib/utils")],
  ["lib/video-process", () => require("./lib/video-process")],
  ["lib/voice-search", () => require("./lib/voice-search")],
  ["hooks/use-auth", () => require("./hooks/use-auth")],
  ["hooks/use-color-scheme", () => require("./hooks/use-color-scheme")],
  ["hooks/use-color-scheme.web", () => require("./hooks/use-color-scheme.web")],
  ["hooks/use-colors", () => require("./hooks/use-colors")],
  ["hooks/use-session", () => require("./hooks/use-session")],
  ["constants/brand", () => require("./constants/brand")],
  ["constants/const", () => require("./constants/const")],
  ["constants/oauth", () => require("./constants/oauth")],
  ["constants/theme", () => require("./constants/theme")],
  ["constants/wanas", () => require("./constants/wanas")],
  ["components/ReactionPicker", () => require("./components/ReactionPicker")],
  ["components/SafeAreaWrapper", () => require("./components/SafeAreaWrapper")],
  ["components/alert-seals", () => require("./components/alert-seals")],
  ["components/attachment-bag", () => require("./components/attachment-bag")],
  ["components/auth-gate", () => require("./components/auth-gate")],
  ["components/call-host", () => require("./components/call-host")],
  ["components/clip-player", () => require("./components/clip-player")],
  ["components/emoji-picker", () => require("./components/emoji-picker")],
  ["components/error-boundary", () => require("./components/error-boundary")],
  ["components/external-link", () => require("./components/external-link")],
  ["components/feelings-sheet", () => require("./components/feelings-sheet")],
  ["components/gif-picker", () => require("./components/gif-picker")],
  ["components/haptic-tab", () => require("./components/haptic-tab")],
  ["components/hello-wave", () => require("./components/hello-wave")],
  ["components/incoming-call", () => require("./components/incoming-call")],
  ["components/jitsi-room", () => require("./components/jitsi-room")],
  ["components/launch-screen", () => require("./components/launch-screen")],
  ["components/launch-splash", () => require("./components/launch-splash")],
  ["components/media-filters", () => require("./components/media-filters")],
  ["components/mention-suggest", () => require("./components/mention-suggest")],
  ["components/message-lock-gate", () => require("./components/message-lock-gate")],
  ["components/mfa-gate", () => require("./components/mfa-gate")],
  ["components/music-chip", () => require("./components/music-chip")],
  ["components/music-picker", () => require("./components/music-picker")],
  ["components/notification-sound", () => require("./components/notification-sound")],
  ["components/parallax-scroll-view", () => require("./components/parallax-scroll-view")],
  ["components/post-actions", () => require("./components/post-actions")],
  ["components/post-card", () => require("./components/post-card")],
  ["components/post-media", () => require("./components/post-media")],
  ["components/scheduled-message-worker", () => require("./components/scheduled-message-worker")],
  ["components/screen-container", () => require("./components/screen-container")],
  ["components/sound-pressable", () => require("./components/sound-pressable")],
  ["components/sound-refresh-control", () => require("./components/sound-refresh-control")],
  ["components/sticker-picker", () => require("./components/sticker-picker")],
  ["components/story-editor", () => require("./components/story-editor")],
  ["components/story-filters", () => require("./components/story-filters")],
  ["components/story-overlay-view", () => require("./components/story-overlay-view")],
  ["components/text-cards", () => require("./components/text-cards")],
  ["components/themed-view", () => require("./components/themed-view")],
  ["components/ui/collapsible", () => require("./components/ui/collapsible")],
  ["components/ui/icon-symbol.ios", () => require("./components/ui/icon-symbol.ios")],
  ["components/ui/icon-symbol", () => require("./components/ui/icon-symbol")],
  ["components/update-gate", () => require("./components/update-gate")],
  ["components/verification-badge", () => require("./components/verification-badge")],
  ["components/video-cover-picker", () => require("./components/video-cover-picker")],
  ["components/voice-note", () => require("./components/voice-note")],
  ["components/wanas-ui", () => require("./components/wanas-ui")],
  ["components/wellbeing-guard", () => require("./components/wellbeing-guard")],
];
const __fails = [];
for (const [name, load] of __probe) {
  try {
    load();
  } catch (e) {
    __fails.push(name + ": " + (e && e.message ? String(e.message).slice(0, 300) : String(e)));
  }
}
if (crash) {
  void crash.reportCrash({ phase: "launch", message: "probe: " + __fails.length + " failed of " + __probe.length, stack: __fails.join("\n") });
}

try {
  require("expo-router/entry");
  boot("entry-loaded");
  if (crash) {
    void crash.reportCrash({ phase: "launch", message: "boot: module graph loaded" });
  }
} catch (error) {
  boot("entry-failed");
  if (crash) {
    const message = error && error.message ? String(error.message) : String(error);
    const stack = error && error.stack ? String(error.stack) : null;
    void crash.reportCrash({ phase: "launch", message: `module-eval-failed: ${message}`, stack });
  }
  throw error;
}

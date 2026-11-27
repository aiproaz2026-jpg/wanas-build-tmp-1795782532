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

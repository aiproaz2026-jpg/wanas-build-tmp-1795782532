import AsyncStorage from "@react-native-async-storage/async-storage";
import { reportCrash } from "@/lib/crash-report";

/**
 * تتبّع مراحل الإقلاع: بنسجّل آخر مرحلة وصلها التطبيق على الجهاز نفسه.
 * لو التطبيق قفل قبل ما يوصل «ready»، التشغيل اللي بعده بيبلّغ السيرفر
 * بالمرحلة اللي وقف عندها — من غير adb ولا لوجكات، ومن غير ما نحتاج
 * إن التشغيل اللي بيموت يلحق يبعت أي حاجة.
 */
const STAGE_KEY = "wanas:boot-stage";
const REPORTED_KEY = "wanas:boot-reported";

export type BootStage = "module" | "render" | "mounted" | "ready";

let current: BootStage = "module";

export function markBoot(stage: BootStage) {
  current = stage;
  try {
    void AsyncStorage.setItem(STAGE_KEY, stage).catch(() => undefined);
  } catch {
    /* لو التخزين مش متاح، مش مشكلة */
  }
}

export function currentBootStage(): BootStage {
  return current;
}

/** بتتنادى مرة واحدة في بداية التشغيل، قبل أي حاجة تانية. */
export async function reportPreviousBoot(): Promise<void> {
  try {
    const prev = await AsyncStorage.getItem(STAGE_KEY);
    if (!prev || prev === "ready") return;
    const reported = await AsyncStorage.getItem(REPORTED_KEY);
    if (reported === prev) return;
    await AsyncStorage.setItem(REPORTED_KEY, prev);
    await reportCrash({
      phase: "launch",
      message: `prev-boot-stalled:${prev}`,
      extra: { stage: prev },
    });
  } catch {
    /* اختياري */
  }
}

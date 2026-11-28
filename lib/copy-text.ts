import * as Clipboard from "expo-clipboard";
import { showSnack } from "@/lib/dialog";
import { playUiSound } from "@/lib/ui-sounds";

/** نسخ نص للحافظة + صوت ونس + رسالة تأكيد قصيرة. */
export async function copyText(text: string | null | undefined): Promise<boolean> {
  const t = (text ?? "").trim();
  if (!t) return false;
  try {
    await Clipboard.setStringAsync(t);
  } catch {
    return false;
  }
  playUiSound("done");
  showSnack("اتنسخ");
  return true;
}

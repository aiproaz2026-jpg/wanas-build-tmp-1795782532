import { Share, type ShareContent, type ShareAction, type ShareOptions } from "react-native";
import { playUiSound } from "@/lib/ui-sounds";

/**
 * مشاركة ونس: نفس `Share.share` بالظبط، بس بتشغّل صوت «شير» الأول.
 */
export async function shareWanas(content: ShareContent, options?: ShareOptions): Promise<ShareAction> {
  playUiSound("share");
  return Share.share(content, options);
}

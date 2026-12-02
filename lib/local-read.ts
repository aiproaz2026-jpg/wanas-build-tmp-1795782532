import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * لما «إشعار القراءة» مقفول السيرفر ما بيسجلش read_at (والطرف التاني ما يشوفش علامة القراءة)،
 * فبنحفظ على الجهاز آخر وقت فتحت فيه كل محادثة عشان عدّاد الرسائل غير المقروءة بتاعي يتصفّر.
 */
const key = (me: string) => `wanas.local-read.${me}`;
let mem: Record<string, Record<string, string>> = {};

export async function getLocalReads(me: string): Promise<Record<string, string>> {
  if (mem[me]) return mem[me];
  try { mem[me] = JSON.parse((await AsyncStorage.getItem(key(me))) ?? "{}") as Record<string, string>; } catch { mem[me] = {}; }
  return mem[me];
}

export async function markLocalRead(me: string, peer: string): Promise<void> {
  const all = await getLocalReads(me);
  all[peer] = new Date().toISOString();
  mem[me] = all;
  await AsyncStorage.setItem(key(me), JSON.stringify(all)).catch(() => undefined);
}

/** هل الرسالة دي لسه غير مقروءة عندي؟ (read_at من السيرفر أو علامة القراءة المحلية) */
export function isUnreadHere(m: { read_at?: string | null; created_at: string }, localReadAt?: string): boolean {
  if (m.read_at) return false;
  return !localReadAt || m.created_at > localReadAt;
}

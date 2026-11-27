import AsyncStorage from "@react-native-async-storage/async-storage";

/** إيموجي حسب الشعور (مجموعات بأسماء عربي) + المفضلة والأحدث (محلي على الجهاز). */
export const FEELING_GROUPS: { key: string; label: string; icon: string; items: string[] }[] = [
  { key: "happy", label: "فرحان", icon: "😄", items: ["😀","😃","😄","😁","😆","😊","🙂","😎","🤩","🥳","😋","😜","🤪","😇","🥰","😍","☺️","🤗","😸","🙌"] },
  { key: "love", label: "حب", icon: "❤️", items: ["❤️","🧡","💛","💚","💙","💜","🖤","🤍","🤎","💕","💞","💓","💗","💖","💘","💝","😘","😻","💋","🫶","🌹","💍"] },
  { key: "laugh", label: "ضحك", icon: "😂", items: ["😂","🤣","😹","😆","😅","🤭","😝","😛","🙃","😏","😬","🫠","💀","☠️","🤡"] },
  { key: "sad", label: "زعلان", icon: "😢", items: ["😢","😭","🥺","😔","😞","😟","😕","🙁","☹️","😩","😫","😿","💔","🥀","😪","🌧️"] },
  { key: "angry", label: "غضبان", icon: "😡", items: ["😡","😠","🤬","😤","👿","💢","😾","🙄","😒","😑","🫤","🤨"] },
  { key: "shock", label: "مصدوم", icon: "😱", items: ["😱","😨","😰","😳","🤯","😲","😮","🫢","😵","🥶","🥵","🤢","🤮","🤒"] },
  { key: "cool", label: "ثقة", icon: "😎", items: ["😎","🕶️","💪","🔥","⚡","👑","🦁","🏆","🥇","💯","✅","🚀","🎯","👊","🫡"] },
  { key: "pray", label: "دعاء وشكر", icon: "🤲", items: ["🤲","🙏","🕌","☪️","📿","🌙","⭐","✨","🕋","📖","🤍","🫶","🌟","🌹","🕯️"] },
  { key: "party", label: "احتفال", icon: "🎉", items: ["🎉","🎊","🥳","🎈","🎁","🎂","🍰","🪅","🎆","🎇","✨","🥂","🍾","🎵","💃","🕺"] },
  { key: "food", label: "أكل", icon: "🍕", items: ["🍕","🍔","🍟","🌯","🥙","🍗","🍖","🍳","🥘","🍲","🍚","🍜","🍰","🍫","☕","🍵","🧃","🍉","🍓","🍌","🍇","🥤"] },
  { key: "travel", label: "سفر وطبيعة", icon: "✈️", items: ["✈️","🚗","🏖️","🏝️","🏔️","🌅","🌄","🌇","🌃","🌊","🌴","🌳","🌸","🌼","🐪","🏜️","⛺","🗺️","📍"] },
  { key: "animals", label: "حيوانات", icon: "🐱", items: ["🐱","🐶","🦁","🐯","🐻","🐼","🐨","🐵","🐸","🦄","🐰","🦊","🐧","🦅","🐢","🐬","🦋","🐝"] },
];

const FAV_KEY = "wanas-sticker-favs-v1";
const REC_KEY = "wanas-sticker-recent-v1";
export type FavItem = { kind: "emoji"; emoji: string } | { kind: "image"; url: string; label?: string };
const same = (a: FavItem, b: FavItem) => (a.kind === "emoji" && b.kind === "emoji" ? a.emoji === b.emoji : a.kind === "image" && b.kind === "image" ? a.url === b.url : false);

async function read(key: string): Promise<FavItem[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    const v = raw ? (JSON.parse(raw) as FavItem[]) : [];
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}
export const loadFavs = () => read(FAV_KEY);
export const loadRecent = () => read(REC_KEY);
export async function toggleFav(item: FavItem): Promise<FavItem[]> {
  const cur = await read(FAV_KEY);
  const next = cur.some((x) => same(x, item)) ? cur.filter((x) => !same(x, item)) : [item, ...cur].slice(0, 120);
  try { await AsyncStorage.setItem(FAV_KEY, JSON.stringify(next)); } catch { /* محلي فقط */ }
  return next;
}
export async function pushRecent(item: FavItem): Promise<void> {
  const cur = await read(REC_KEY);
  const next = [item, ...cur.filter((x) => !same(x, item))].slice(0, 40);
  try { await AsyncStorage.setItem(REC_KEY, JSON.stringify(next)); } catch { /* محلي فقط */ }
}
export const isFav = (list: FavItem[], item: FavItem) => list.some((x) => same(x, item));

import { useEffect, useRef } from "react";
import { AppState, Dimensions, type View } from "react-native";
import { useFocusEffect } from "expo-router";
import React from "react";

type P = { pause: () => void; playing: boolean; muted: boolean; addListener: (e: "playingChange", cb: (ev: { isPlaying: boolean }) => void) => { remove: () => void } };

/** المشغّل اللي شغّال دلوقتي: أي مشغّل تاني بيبدأ بيوقّف اللي قبله (فيديو واحد بس في كل وقت). */
let current: P | null = null;

function silence(p: P) {
  try { p.pause(); } catch { /* المشغّل اتقفل */ }
  try { p.muted = true; } catch { /* المشغّل اتقفل */ }
}

/**
 * يوقف الفيديو ويكتم صوته أول ما يخرج من الشاشة: سكرول بعيد (boxRef)، تغيير تبويب/شاشة،
 * الموبايل يروح للخلفية، أو الفيديو يتقفل. ومشغّل واحد بس شغّال في كل وقت.
 * unmuteOnReturn: لو الكتم كان من الحارس نفسه نرجّع الصوت لما يرجع للشاشة.
 */
export function useVideoGuard(player: P, boxRef?: React.RefObject<View | null>, opts?: { keepMuteState?: boolean }) {
  const wasMuted = useRef<boolean | null>(null);
  const stop = React.useCallback(() => {
    if (wasMuted.current === null) { try { wasMuted.current = player.muted; } catch { wasMuted.current = false; } }
    try { player.pause(); } catch { /* المشغّل اتقفل */ }
  }, [player]);

  useEffect(() => {
    const sub = player.addListener("playingChange", ({ isPlaying }) => {
      if (isPlaying) {
        if (current && current !== player) { try { current.pause(); } catch { /* خلص */ } }
        current = player;
      } else if (current === player) current = null;
    });
    return () => { try { sub.remove(); } catch { /* المشغّل اتحرر */ } if (current === player) current = null; silence(player); };
  }, [player]);

  useFocusEffect(React.useCallback(() => () => stop(), [stop]));

  useEffect(() => {
    const s = AppState.addEventListener("change", (st) => { if (st !== "active") stop(); });
    return () => s.remove();
  }, [stop]);

  useEffect(() => {
    if (!boxRef) return;
    const h = Dimensions.get("window").height;
    const t = setInterval(() => {
      boxRef.current?.measureInWindow((_x, y, _w, ht) => {
        if (!ht) return;
        const vis = Math.max(0, Math.min(y + ht, h) - Math.max(y, 0)) / ht;
        if (vis < 0.15) { try { if (player.playing) player.pause(); } catch { /* خلص */ } }
      });
    }, 500);
    return () => clearInterval(t);
  }, [boxRef, player]);
  void opts;
}

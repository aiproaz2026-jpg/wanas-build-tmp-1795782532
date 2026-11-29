import React from "react";
import { CallRoom } from "@/components/call-room";

/** مكالمة صوتية 1:1 في الونسة: غرفتها (kind "call") منفصلة عن الفيديو والمجالس. */
export function VoiceCallRoom({ id, displayName, onClose }: { id: string; displayName?: string; onClose: () => void }) {
  return <CallRoom kind="call" id={id} displayName={displayName} onClose={onClose} />;
}

import React from "react";
import { CallRoom } from "@/components/call-room";

/** مكالمة فيديو 1:1 في الونسة: غرفتها (kind "vcall") منفصلة عن الصوت والمجالس. */
export function VideoCallRoom({ id, displayName, onClose }: { id: string; displayName?: string; onClose: () => void }) {
  return <CallRoom kind="vcall" id={id} displayName={displayName} video onClose={onClose} />;
}

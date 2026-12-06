import React from "react";
import { Modal, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Pressable } from "@/components/sound-pressable";
import { Image } from "@/components/fast-image";
import { ActionSheet, type SheetItem, type SheetSection } from "@/components/action-sheet";

/**
 * الضغط المطوّل على الصورة الشخصية أو صورة الغلاف — زي فيسبوك بس بشكلنا:
 * شيت إجراءات فيه (تغيير / فتح الصورة / حذف) لصاحب البروفايل، و(فتح الصورة / فتح القصة) عند أي حد تاني.
 * وفتح الصورة نفسه مودال أسود بملء الشاشة، والضغط في أي مكان بيقفل.
 */
export type PhotoKind = "avatar" | "cover";

export function PhotoViewer({ url, onClose }: { url: string | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!url} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={s.wrap} onPress={onClose} accessibilityRole="button" accessibilityLabel="اقفل الصورة">
        {!!url && <Image source={{ uri: url }} style={s.img} resizeMode="contain" />}
        <View style={[s.close, { top: insets.top + 14 }]}>
          <Ionicons name="close" size={22} color="#fff" />
        </View>
      </Pressable>
    </Modal>
  );
}

export function PhotoMenu({
  kind,
  open,
  hasPhoto,
  hasStory,
  canEdit,
  onClose,
  onChange,
  onOpenPhoto,
  onOpenStory,
  onDelete,
}: {
  kind: PhotoKind;
  open: boolean;
  hasPhoto: boolean;
  hasStory: boolean;
  /** صاحب البروفايل: يقدر يغيّر ويحذف. أي حد تاني: يفتح بس. */
  canEdit: boolean;
  onClose: () => void;
  onChange: () => void;
  onOpenPhoto: () => void;
  onOpenStory: () => void;
  onDelete: () => void;
}) {
  const main: SheetItem[] = [];
  if (canEdit) main.push({ key: "change", label: kind === "cover" ? "تغيير صورة الغلاف" : "تغيير صورة الملف الشخصي", icon: "camera-outline", onPress: onChange });
  if (hasStory) main.push({ key: "story", label: "فتح القصة", icon: "play-circle-outline", onPress: onOpenStory });
  if (hasPhoto) main.push({ key: "open", label: "فتح الصورة", icon: "expand-outline", onPress: onOpenPhoto });
  const sections: SheetSection[] = [];
  if (main.length) sections.push({ key: "main", items: main });
  if (canEdit && hasPhoto) {
    sections.push({
      key: "danger",
      items: [{ key: "delete", label: kind === "cover" ? "حذف صورة الغلاف" : "حذف الصورة الشخصية", icon: "trash-outline", danger: true, onPress: onDelete }],
    });
  }
  return (
    <ActionSheet
      visible={open}
      onClose={onClose}
      title={kind === "cover" ? "صورة الغلاف" : "الصورة الشخصية"}
      subtitle={canEdit ? "اختار اللي تحبه" : null}
      sections={sections}
    />
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: "rgba(0,0,0,0.94)", alignItems: "center", justifyContent: "center" },
  img: { width: "100%", height: "100%" },
  close: { position: "absolute", right: 16, width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" },
});

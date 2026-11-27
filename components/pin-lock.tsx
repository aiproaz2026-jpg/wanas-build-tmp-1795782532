import React, { useEffect, useState } from "react";
import { View, Text, TextInput, StyleSheet, Alert } from "react-native";
import { Pressable } from "@/components/sound-pressable";
import { clearPin, hasPin, setPin, validPin, verifyPin } from "@/lib/app-pin";

/** إدخال PIN داخل شاشة القفل. onOk بتتنادى لما الرمز يطلع صح. */
export function PinEntry({ onOk }: { onOk: () => void }) {
  const [pin, setValue] = useState("");
  const [msg, setMsg] = useState("");
  async function submit() {
    const r = await verifyPin(pin);
    setValue("");
    if (r.ok) { setMsg(""); onOk(); return; }
    setMsg(r.waitMs ? `استنى ${Math.ceil(r.waitMs / 1000)} ثانية وجرّب تاني` : "الرمز غلط");
  }
  return (
    <View style={s.box}>
      <TextInput value={pin} onChangeText={(t) => setValue(t.replace(/\D/g, "").slice(0, 8))} keyboardType="number-pad" secureTextEntry
        placeholder="رمز PIN" placeholderTextColor="#888" style={s.input} onSubmitEditing={() => void submit()} maxLength={8} />
      {!!msg && <Text style={s.err}>{msg}</Text>}
      <Pressable onPress={() => void submit()} disabled={!validPin(pin)} style={[s.btn, !validPin(pin) && { opacity: 0.5 }]}><Text style={s.btnTx}>افتح بالرمز</Text></Pressable>
    </View>
  );
}

/** صف في الإعدادات: تعيين / تغيير / حذف الـPIN (بيتطلب اللي يغيّره يعرف الرمز القديم). */
export function PinSettingsRow({ onChanged }: { onChanged?: (has: boolean) => void }) {
  const [has, setHas] = useState(false);
  const [step, setStep] = useState<"idle" | "old" | "new" | "confirm">("idle");
  const [oldOk, setOldOk] = useState(false);
  const [first, setFirst] = useState("");
  const [val, setVal] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => { void hasPin().then(setHas); }, []);
  const reset = () => { setStep("idle"); setVal(""); setFirst(""); setMsg(""); setOldOk(false); };
  async function next() {
    if (step === "old") { const r = await verifyPin(val); if (!r.ok) { setMsg(r.waitMs ? `استنى ${Math.ceil(r.waitMs / 1000)} ثانية` : "الرمز القديم غلط"); setVal(""); return; } setOldOk(true); setStep("new"); setVal(""); setMsg(""); return; }
    if (step === "new") { if (!validPin(val)) { setMsg("الرمز من 4 لـ 8 أرقام"); return; } setFirst(val); setVal(""); setStep("confirm"); setMsg(""); return; }
    if (step === "confirm") {
      if (val !== first) { setMsg("الرمزين مش متطابقين"); setVal(""); setStep("new"); return; }
      if (has && !oldOk) { setMsg("لازم الرمز القديم الأول"); return; }
      await setPin(val); setHas(true); onChanged?.(true); reset();
    }
  }
  if (step !== "idle") {
    return (
      <View style={s.row}>
        <Text style={s.label}>{step === "old" ? "الرمز الحالي" : step === "new" ? "رمز جديد (4-8 أرقام)" : "أكّد الرمز"}</Text>
        <TextInput value={val} onChangeText={(t) => setVal(t.replace(/\D/g, "").slice(0, 8))} keyboardType="number-pad" secureTextEntry style={s.input} maxLength={8} />
        {!!msg && <Text style={s.err}>{msg}</Text>}
        <View style={{ flexDirection: "row-reverse", gap: 10, marginTop: 8 }}>
          <Pressable onPress={() => void next()} style={s.btn}><Text style={s.btnTx}>تم</Text></Pressable>
          <Pressable onPress={reset} style={[s.btn, { backgroundColor: "#444" }]}><Text style={[s.btnTx, { color: "#fff" }]}>إلغاء</Text></Pressable>
        </View>
      </View>
    );
  }
  return (
    <View style={s.row}>
      <Text style={s.label}>رمز PIN للتطبيق {has ? "(مفعّل)" : ""}</Text>
      <View style={{ flexDirection: "row-reverse", gap: 10 }}>
        <Pressable onPress={() => { setStep(has ? "old" : "new"); setMsg(""); }} style={s.btn}><Text style={s.btnTx}>{has ? "غيّر الرمز" : "عيّن رمز"}</Text></Pressable>
        {has && <Pressable onPress={async () => { const ok = await new Promise<boolean>((res) => Alert.alert("حذف الرمز", "تحب تحذف الـPIN؟ هتفضل البصمة/رمز الجهاز.", [{ text: "لأ", onPress: () => res(false), style: "cancel" }, { text: "احذف", style: "destructive", onPress: () => res(true) }])); if (ok) { await clearPin(); setHas(false); onChanged?.(false); } }} style={[s.btn, { backgroundColor: "#444" }]}><Text style={[s.btnTx, { color: "#fff" }]}>احذف</Text></Pressable>}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  box: { marginTop: 18, alignItems: "center", gap: 8 },
  row: { paddingVertical: 10, gap: 6 },
  label: { color: "#EEE", fontSize: 15, textAlign: "right" },
  input: { minWidth: 180, minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: "#555", color: "#FFF", textAlign: "center", fontSize: 20, letterSpacing: 6, paddingHorizontal: 12 },
  err: { color: "#FF7373", fontSize: 12, textAlign: "center" },
  btn: { minHeight: 42, borderRadius: 13, backgroundColor: "#FFD54A", paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  btnTx: { color: "#000", fontWeight: "800", fontSize: 14 },
});

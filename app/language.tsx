import React from "react";
import { useRouter } from "expo-router";
import { ScreenShell, Header } from "@/components/wanas-ui";
import { LanguageList } from "@/components/language-list";
import { UI_LANGS, useLang } from "@/lib/i18n";
import { useThemeContext } from "@/lib/theme-provider";

/** لغة التطبيق: اختيار واحد بيبدّل الواجهة كلها. */
export default function LanguageScreen() {
  useThemeContext();
  const router = useRouter();
  const { lang, setLang } = useLang();
  return (
    <ScreenShell>
      <Header title="اللغة" />
      <LanguageList items={UI_LANGS} selected={lang} uiLang={lang} onSelect={(c) => { void setLang(c).then(() => router.back()); }} />
    </ScreenShell>
  );
}

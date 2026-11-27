import { Redirect } from "expo-router";

/** أي مسار مش معروف (رابط قديم، فتح التطبيق برابط فاضي...) يرجّع للرئيسية بدل شاشة «Unmatched Route». */
export default function NotFound() {
  return <Redirect href="/(tabs)" />;
}

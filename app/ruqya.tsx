import { Redirect } from "expo-router";

/** شاشة الرقية الشرعية — نفس شاشة الأذكار (عدّاد وتصفير وبحث وفهرس) بفلتر الرقية. */
export default function RuqyaScreen() {
  return <Redirect href={{ pathname: "/adhkar", params: { sec: "ruqya" } }} />;
}

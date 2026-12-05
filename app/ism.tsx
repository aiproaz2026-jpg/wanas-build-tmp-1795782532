import { Redirect } from "expo-router";

export default function IsmScreen() {
  return <Redirect href={{ pathname: "/adhkar", params: { sec: "ism" } }} />;
}

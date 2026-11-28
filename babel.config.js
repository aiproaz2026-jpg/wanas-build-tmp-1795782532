module.exports = function (api) {
  api.cache(true);
  const plugins = [];

  // لازم يكون آخر بلاجن في القايمة (شرط react-native-worklets / reanimated).
  plugins.push("react-native-worklets/plugin");

  // قياس الإقلاع (28/11): كل عناصر JSX في المشروع بتتجمّع على
  // react-native-css-interop/jsx-runtime (بسبب jsxImportSource: "nativewind")،
  // مش على react/jsx-runtime. يعني أي shim بيباتش react/jsx-runtime لوحده مش
  // هيشوف عناصر الواجهة. متعمّدش إضافة lazyImports هنا: Metro inlineRequires
  // (في metro.config.js) بيعمل نفس الحاجة على مستوى الحزمة، وتشغيل الاتنين مع
  // بعض بيغيّر ترتيب تقييم الموديولات من غير فايدة.
  return {
    presets: [["babel-preset-expo", { jsxImportSource: "nativewind" }], "nativewind/babel"],
    plugins,
  };
};

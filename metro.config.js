const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");

const config = getDefaultConfig(__dirname);

/**
 * inline requires: كل import بيتحوّل لـrequire وقت أول استخدام للقيمة بدل ما كل
 * موديول في الشجرة يتقيّم مع بعض عند فتح التطبيق. Expo SDK 57 بيحطّها false
 * افتراضيًا، فبنثبّتها هنا صراحةً (أسرع بدء + ذاكرة أقل على الموبايل).
 * لو ظهر أي مشكلة ترتيب تحميل على الجهاز، ارجعها false من هنا وبس — مفيش حاجة
 * تانية في المشروع معتمدة عليها.
 */
const baseTransformOptions = config.transformer.getTransformOptions;
config.transformer.getTransformOptions = async function getTransformOptions(...args) {
  const base = baseTransformOptions ? await baseTransformOptions.apply(this, args) : {};
  return {
    ...base,
    transform: {
      ...(base && base.transform),
      inlineRequires: true,
    },
  };
};

module.exports = withNativeWind(config, {
  input: "./global.css",
});

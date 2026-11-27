/** خريطة إيموجي → اسم أيقونة مرسومة (lib/icon-art.ts). الباكات ولوحة الإيموجي مش بتستخدمها. */
export const EMOJI_ICON: Record<string, string> = {
  "❤️": "heart", "♥": "heart", "🤍": "heart", "💛": "heart", "💌": "card_heart", "🌙": "moon", "🎁": "gift", "🎧": "headphones", "🎙": "mic", "🎙️": "mic", "🎤": "mic",
  "👏": "clap", "✋": "hand", "🎬": "clapper", "🏷": "tag", "📷": "camera", "📸": "camera", "📞": "phone", "📍": "pin", "👤": "user", "🎒": "bag", "💬": "chat",
  "🔇": "mute", "🔊": "speaker", "⭐": "star", "🌿": "leaf", "☀️": "sun", "☀": "sun", "🌞": "sun", "👥": "users", "🔗": "link", "📌": "pushpin", "🌐": "globe", "🌍": "globe",
  "🛡": "shield", "🛡️": "shield", "🫂": "hug", "💧": "drop", "🎥": "videocam", "📖": "book", "🔒": "lock", "👑": "crown", "🔥": "fire", "🤝": "handshake",
  "🏛": "mosque", "🏠": "users", "🕌": "mosque", "🎉": "party", "☕": "tea", "🍵": "tea", "🖼": "camera", "📄": "doc", "📎": "clip", "📊": "chart", "🗝": "key",
  "🕰": "clock", "🕒": "clock", "💯": "hundred", "🌹": "rose", "🪶": "feather", "🪑": "seat", "🪧": "sign", "🥇": "gold_medal", "🥈": "silver_medal", "🥉": "bronze_medal",
  "🎓": "cap", "⚽": "ball", "✂️": "scissors", "💼": "briefcase", "📅": "calendar", "🐞": "bug", "✉": "envelope", "🎵": "music", "⚙": "gear", "🔖": "tag",
  "👋": "wave", "🌸": "flower", "💐": "flower", "🏆": "trophy", "⚡": "lightning", "🎈": "balloon", "🍀": "lucky", "🤲": "hands", "🫶": "heart", "🚪": "door", "🔴": "record",
  "🌤️": "cloudsun", "🌇": "sunset", "👎": "thumbdown", "🆕": "new", "✨": "sparkle", "✦": "sparkle", "✧": "sparkle", "▲": "up", "🟢": "check", "✅": "check", "✓": "check", "✔": "check", "✕": "close", "✍️": "pencil",
  "😂": "laugh", "🤣": "laugh", "😮": "shock", "😢": "cry", "😭": "cry", "😡": "angry", "🤩": "excited", "🥺": "sad", "🥹": "sad", "😍": "love", "🥰": "love", "😄": "happy", "😀": "happy", "🙂": "happy", "😎": "cool", "🙏": "hands", "👇": "up",
  "🇪🇬": "flag_eg", "🇸🇦": "flag_sa", "🇸🇾": "flag_sy", "🌈": "rainbow", "💡": "lightbulb", "💪": "muscle", "🚀": "rocket", "🧘": "meditate", "🍽️": "meal", "😵": "dizzy", "🔍": "search", "🔔": "bell",
};
export const iconForEmoji = (e: string): string | undefined => EMOJI_ICON[e];

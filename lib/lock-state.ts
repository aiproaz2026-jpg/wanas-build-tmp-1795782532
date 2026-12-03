/** حالة فتح مشتركة بين شاشة الونسة وشاشة المحادثة.
 *  لو المستخدم فتح القفل من شاشة، مش بنسأله تاني وهو داخل نفس الجلسة (أقل من دقيقة)،
 *  وأي خروج من التطبيق للخلفية بيصفّر الحالة عشان القفل يرجع. */
const FRESH_MS = 60000;
let unlockedAt = 0;

export function markUnlocked() {
  unlockedAt = Date.now();
}

export function resetUnlock() {
  unlockedAt = 0;
}

export function isUnlockFresh(ms = FRESH_MS) {
  return unlockedAt > 0 && Date.now() - unlockedAt < ms;
}

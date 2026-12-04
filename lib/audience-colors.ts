/** لون كل جمهور للقصة: حلقة القصة في الصف وإطارها في العارض. */
export const AUDIENCE_COLOR: Record<string, string> = {
  close_friends: "#C19A6B",
  friends: "#3FB67A",
  followers: "#4A90E2",
  friends_followers: "#2FA89A",
  private: "#FFFFFF",
  friends_of_friends: "#8E6BE8",
  public: "#F5C842",
  except_friends: "#E5586E",
  specific: "#2CB5B0",
};

/** لون الحلقة لمجموعة قصص: لو كلها نفس الجمهور ناخد لونه، غير كده الذهبي. */
export function ringColorFor(audiences: (string | null | undefined)[]): string | undefined {
  const set = new Set(audiences.map((a) => a ?? "public"));
  if (set.size !== 1) return undefined;
  return AUDIENCE_COLOR[[...set][0]];
}

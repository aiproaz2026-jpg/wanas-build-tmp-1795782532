/**
 * بيلفّ أي وعد بمهلة زمنية. الغرض: أي زرار بيكلّم السيرفر مايفضلش «بيحمّل» للأبد
 * لو الشبكة علّقت، ويرجّع خطأ مفهوم بدل ما يبان إن الزرار مش شغال.
 */
export type TimeoutResult<T> = T | { error: { message: string } };

export function withTimeout<T>(p: PromiseLike<T>, ms = 12000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      reject(new Error("الاتصال بالسيرفر بطيء، جرّب تاني"));
    }, ms);
    Promise.resolve(p).then(
      (v) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

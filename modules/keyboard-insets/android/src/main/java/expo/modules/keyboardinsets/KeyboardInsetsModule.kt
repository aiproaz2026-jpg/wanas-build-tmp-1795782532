package expo.modules.keyboardinsets

import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * ارتفاع الكيبورد من WindowInsets.Type.ime الحقيقية.
 *
 * ليه موديول native؟ لأن قياس الكيبورد من JS على أندرويد edge-to-edge (15+) مش موثوق:
 * أحداث Keyboard بتاعة react-native بترجع صفر، ومكتبات بتعتمد على WindowInsetsAnimation
 * اللي مش بيتبعت على كل الأجهزة.
 *
 * وفيه كمان قراءة دورية (polling) من getRootWindowInsets: بعض الأجهزة بتمتص الـinsets
 * قبل ما توصل للـlistener (خصوصًا مع adjustResize + edge-to-edge على أندرويد 15)،
 * فبنسأل النظام نفسه كل ٣٠٠ مللي ونبعت التغيير.
 */
class KeyboardInsetsModule : Module() {
  private var probe: View? = null
  private var nativePad = false
  private var lastPadPx = -1
  private var lastDp = 0
  private val main = Handler(Looper.getMainLooper())
  private var polling = false

  private val pollRunnable = object : Runnable {
    override fun run() {
      if (!polling) return
      try {
        readNow()
      } catch (_: Throwable) {
        // القياس مش سبب يوقف أي حاجة
      }
      main.postDelayed(this, 300)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("KeyboardInsets")
    Events("onInsets")

    OnCreate {
      attach()
      startPolling()
    }

    OnDestroy {
      stopPolling()
      detach()
    }

    Function("getInset") {
      if (probe == null) attach()
      readNow()
      lastDp
    }

    /**
     * وضع «الوسادة الأصلية»: بنقصّر جذر React Native نفسه بمقدار الكيبورد بدل ما
     * نعتمد على أي حساب في JS. ده بيشتغل مهما كانت الشاشة أو الليوت، ومابيتأثرش
     * بأرقام Dimensions اللي بتختلف من روم لروم على أندرويد ١٦+.
     */
    Function("setNativePad") { enabled: Boolean ->
      nativePad = enabled
      lastPadPx = -1
      if (enabled) readNow() else applyPad(0)
    }
  }

  private fun startPolling() {
    if (polling) return
    polling = true
    main.postDelayed(pollRunnable, 300)
  }

  private fun stopPolling() {
    polling = false
    main.removeCallbacks(pollRunnable)
  }

  private fun attach() {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread { attachOnUi(activity) }
  }

  private fun attachOnUi(activity: android.app.Activity) {
    if (probe != null) return
    val root = activity.findViewById<View>(android.R.id.content) as? ViewGroup ?: return
    val v = View(activity)
    root.addView(v, ViewGroup.LayoutParams(0, 0))
    // مهم: من غير ما نعيد توزيع الـinsets جوه الـlistener (كان بيعمل استدعاء ذاتي لا نهائي
    // وبيوقّع التطبيق عند الإطلاق). نرجّع نفس الـinsets والنظام بيوصّلها للعيال لوحده.
    ViewCompat.setOnApplyWindowInsetsListener(v) { view, insets ->
      val imePx = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      emit(imePx, view)
      insets
    }
    ViewCompat.requestApplyInsets(v)
    probe = v
  }

  /**
   * قراءة مباشرة من النظام — بتشتغل حتى لو الـlistener ماوصلوش الـinsets.
   *
   * بنقرا من مصدرين وبناخد الأكبر: عرضنا الصغير جوه المحتوى، والـdecorView نفسه.
   * على أندرويد ١٦+ (edge-to-edge إجباري) بعض الرومات بتستهلك ime insets قبل ما توصل
   * للمحتوى، فالقراءة من الـdecorView هي اللي بترجّع الرقم الحقيقي.
   */
  private fun readNow() {
    val v = probe ?: return
    var imePx = 0
    val act = appContext.currentActivity
    val decor = act?.window?.decorView
    if (decor != null) {
      val dIns = ViewCompat.getRootWindowInsets(decor)
      if (dIns != null) imePx = Math.max(imePx, dIns.getInsets(WindowInsetsCompat.Type.ime()).bottom)
    }
    val insets = ViewCompat.getRootWindowInsets(v)
    if (insets != null) imePx = Math.max(imePx, insets.getInsets(WindowInsetsCompat.Type.ime()).bottom)
    emit(imePx, v)
  }

  /** بيقصّر جذر RN بمقدار ارتفاع الكيبورد بالبكسل. */
  private fun applyPad(imePx: Int) {
    if (!nativePad) return
    // من أندرويد ١٥ (API 35) النظام بيفرض edge-to-edge فالويندو مابتتصغّرش، والوسادة
    // هي الحل الصح. قبل كده adjustResize بيصغّر الويندو فعلاً، فلو زوّدنا وسادة كمان
    // هنرفع المحتوى مرتين — فبنسيب الرفع لـJS هناك.
    if (android.os.Build.VERSION.SDK_INT < 35) return
    if (imePx == lastPadPx) return
    val activity = appContext.currentActivity ?: return
    val root = activity.findViewById<ViewGroup>(android.R.id.content)?.getChildAt(0) ?: return
    lastPadPx = imePx
    activity.runOnUiThread {
      root.setPadding(root.paddingLeft, root.paddingTop, root.paddingRight, Math.max(0, imePx))
      root.requestLayout()
    }
  }

  private fun emit(imePx: Int, view: View) {
    applyPad(imePx)
    val density = view.resources.displayMetrics.density
    val dp = Math.round(imePx / (if (density > 0f) density else 1f))
    if (dp != lastDp) {
      lastDp = dp
      sendEvent("onInsets", mapOf("height" to dp))
    }
  }

  private fun detach() {
    val v = probe ?: return
    ViewCompat.setOnApplyWindowInsetsListener(v, null)
    (v.parent as? ViewGroup)?.removeView(v)
    probe = null
  }
}

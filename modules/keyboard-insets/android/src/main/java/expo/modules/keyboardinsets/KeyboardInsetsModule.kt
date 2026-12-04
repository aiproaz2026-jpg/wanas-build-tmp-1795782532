package expo.modules.keyboardinsets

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
 * اللي مش بيتبعت على كل الأجهزة. هنا بنحط View صغير جوه شجرة الشاشة وبنسجّل insets listener
 * عليه، فبناخد القيمة من النظام نفسه على أي إصدار (24 لحد 17) من غير أي شرط نسخة.
 */
class KeyboardInsetsModule : Module() {
  private var probe: View? = null
  private var lastDp = 0

  override fun definition() = ModuleDefinition {
    Name("KeyboardInsets")
    Events("onInsets")

    OnCreate {
      attach()
    }

    OnDestroy {
      detach()
    }

    Function("getInset") {
      if (probe == null) attach()
      lastDp
    }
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
    ViewCompat.setOnApplyWindowInsetsListener(v) { view, insets ->
      val imePx = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      val dp = Math.round(imePx / (view.resources.displayMetrics.density))
      if (dp != lastDp) {
        lastDp = dp
        sendEvent("onInsets", mapOf("height" to dp))
      }
      ViewCompat.onApplyWindowInsets(view, insets)
    }
    ViewCompat.requestApplyInsets(v)
    probe = v
  }

  private fun detach() {
    val v = probe ?: return
    ViewCompat.setOnApplyWindowInsetsListener(v, null)
    (v.parent as? ViewGroup)?.removeView(v)
    probe = null
  }
}

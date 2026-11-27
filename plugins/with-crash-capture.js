/**
 * Config plugin: بيلتقط كراش أندرويد النيتف (قبل ما الـJS يشتغل) ويبعته لجدول
 * client_error_reports. بيستخدم (1) معالج أخطاء Java/Kotlin، و(2) ApplicationExitInfo
 * (أندرويد 11+) في التشغيل التالي عشان يقرا سبب إنهاء العملية السابقة، ومنها tombstone
 * الكراشات النيتف (SIGSEGV/SIGABRT).
 */
const { withMainApplication, withDangerousMod } = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const URL = "https://jsahypfghttityckdkpu.supabase.co/rest/v1/client_error_reports";

function kotlin(pkg, anon) {
  return `package ${pkg}

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

object WanasCrashCapture {
  private const val ENDPOINT = "${URL}"
  private const val ANON = "${anon}"

  private fun post(message: String, stack: String) {
    try {
      val c = URL(ENDPOINT).openConnection() as HttpURLConnection
      c.requestMethod = "POST"
      c.connectTimeout = 4000
      c.readTimeout = 4000
      c.doOutput = true
      c.setRequestProperty("content-type", "application/json")
      c.setRequestProperty("apikey", ANON)
      c.setRequestProperty("authorization", "Bearer $ANON")
      c.setRequestProperty("prefer", "return=minimal")
      val body = JSONObject()
      body.put("phase", "launch")
      body.put("message", message.take(3900))
      body.put("stack", stack.take(7900))
      body.put("platform", "android")
      body.put("os_version", Build.VERSION.SDK_INT.toString())
      body.put("app_version", "native")
      body.put("extra", JSONObject().put("device", Build.MANUFACTURER + " " + Build.MODEL).put("abis", Build.SUPPORTED_ABIS.joinToString(",")))
      c.outputStream.use { it.write(body.toString().toByteArray()) }
      c.responseCode
      c.disconnect()
    } catch (e: Throwable) {
    }
  }

  fun install(ctx: Context) {
    val pending = File(ctx.filesDir, "wanas-native-crash.txt")
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { t, e ->
      try {
        val sw = java.io.StringWriter()
        e.printStackTrace(java.io.PrintWriter(sw))
        pending.writeText((e.javaClass.name + ": " + e.message) + "\\n" + sw.toString())
        val th = Thread { post("java-crash: " + e.javaClass.name + ": " + e.message, sw.toString()) }
        th.start()
        th.join(4000)
      } catch (x: Throwable) {
      }
      previous?.uncaughtException(t, e)
    }
    Thread {
      try {
        post("native-boot: process started", "sdk=" + Build.VERSION.SDK_INT)
        if (pending.exists()) {
          val s = pending.readText()
          pending.delete()
          post("prev-java-crash", s)
        }
        if (Build.VERSION.SDK_INT >= 30) {
          val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
          val list = am.getHistoricalProcessExitReasons(ctx.packageName, 0, 3)
          for (i in list) {
            var trace = ""
            try {
              i.traceInputStream?.use { trace = it.readBytes().toString(Charsets.UTF_8) }
            } catch (x: Throwable) {
            }
            val label = "exit reason=" + i.reason + " status=" + i.status + " importance=" + i.importance + " desc=" + i.description
            post("prev-exit: " + label, trace)
          }
        }
      } catch (e: Throwable) {
      }
    }.start()
  }
}
`;
}

module.exports = function withCrashCapture(config, { anonKey }) {
  config = withMainApplication(config, (c) => {
    let src = c.modResults.contents;
    if (!src.includes("WanasCrashCapture.install")) {
      src = src.replace("super.onCreate()", "super.onCreate()\n    WanasCrashCapture.install(this)");
    }
    c.modResults.contents = src;
    return c;
  });
  config = withDangerousMod(config, [
    "android",
    (c) => {
      const pkg = c.android.package;
      const dir = path.join(c.modRequest.platformProjectRoot, "app/src/main/java", ...pkg.split("."));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "WanasCrashCapture.kt"), kotlin(pkg, anonKey));
      return c;
    },
  ]);
  return config;
};

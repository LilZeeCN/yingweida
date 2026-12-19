package dev.lilzee.cet6listening;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.graphics.Insets;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.view.Display;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

public class MainActivity extends Activity {
    private static final int WARM_PAPER = Color.parseColor("#FAF9F7");
    private static final int WARM_INK = Color.parseColor("#1F1E1D");

    private static final int OPEN_PACK = 701;
    private static final int SAVE_PACK = 702;
    private static final int OPEN_CET_PRACTICE = 703;
    private static final int OPEN_IMPORT_AUDIO = 704;
    private static final int REQ_INSTALL_UNKNOWN_APPS = 2005;
    private static final List<String> KV_KEYS = Arrays.asList(
            "sparkread_cet6_app_v2", "sparkread_pen_config_v1", "sparkread_reading_marks_v1",
            "sparkread_coach_attempts_v1", "sparkread_pack_migration_v1",
            "sparkread_custom_sources_v1", "sparkread_cet6_source_v1", "sparkread_practice_canvas_v1",
            "sparkread_chat_sessions_v1");
    private final ExecutorService fileWriter = Executors.newSingleThreadExecutor();
    private PrivateStore privateStore;
    private CetPracticeSource cetPractice;
    private ValueCallback<Uri[]> packPicker;
    private String exportPayload;
    private String importAudioSection;
    private FrameLayout rootContainer;
    private WebView webView;
    private LocalAssetServer assetServer;
    private OtaUpdater otaUpdater;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable otaWatchdog = () -> {
        if (isFinishing() || isDestroyed() || otaUpdater == null || webView == null || assetServer == null) return;
        if (otaUpdater.checkWatchdogAndRollback()) {
            webView.clearCache(true);
            Toast.makeText(MainActivity.this, "增量更新启动异常，已自动回滚", Toast.LENGTH_LONG).show();
            webView.loadUrl(assetServer.getOrigin() + "/index.html");
        }
    };
    private OnBackInvokedCallback backCallback;
    private TextToSpeech nativeTts;
    private volatile boolean nativeTtsReady = false;
    private volatile String currentThemeMode = "light";
    private volatile boolean immersiveReader = false;
    private volatile int immersiveBgColor = WARM_PAPER;
    private volatile boolean immersiveDark = false;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // 阅读与精听练习期间保持屏幕常亮，退出应用即自动恢复系统熄屏策略
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        rootContainer = new FrameLayout(this);
        rootContainer.setBackgroundColor(WARM_PAPER);

        // 仅内测 / 预览验证包开启 WebView 调试，便于真机排查导入、手写与性能问题；正式包不开启
        if ((getPackageName().endsWith(".beta") || getPackageName().endsWith(".qa")) && Build.VERSION.SDK_INT >= 19) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        webView = new WebView(this);
        webView.setBackgroundColor(WARM_PAPER);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        if (Build.VERSION.SDK_INT >= 34) {
            webView.setAutoHandwritingEnabled(false);
        }

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(true);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        privateStore = new PrivateStore(this);
        cetPractice = new CetPracticeSource(this);
        webView.addJavascriptInterface(new AndroidBridge(), "AndroidApp");
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (!isAppUrl(view.getUrl())) return false;
                if (packPicker != null) packPicker.onReceiveValue(null);
                packPicker = callback;
                String mime = "*/*";
                if (params != null && params.getAcceptTypes() != null && params.getAcceptTypes().length > 0) {
                    String firstType = params.getAcceptTypes()[0];
                    if (firstType != null && firstType.startsWith("image/")) mime = "image/*";
                }
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(mime);
                if (params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(intent, OPEN_PACK);
                } catch (ActivityNotFoundException ex) {
                    packPicker = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (isAppUrl(url.toString())) return false;
                if (isAppUrl(view.getUrl()) && request.isForMainFrame() && request.hasGesture()
                        && "https".equalsIgnoreCase(url.getScheme())
                        && url.getHost() != null && url.getUserInfo() == null) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
                    } catch (ActivityNotFoundException ex) {
                        Toast.makeText(MainActivity.this, "没有可用的浏览器", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }
        });

        rootContainer.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        setContentView(rootContainer);

        setupEdgeToEdgeInsets();
        applySystemTheme("light");
        setupPredictiveBack();
        applyPreferredRefreshMode();

        try {
            int nativeCode = 1;
            String apkVer = "1.9.8";
            try {
                PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                nativeCode = Build.VERSION.SDK_INT >= 28 ? (int) pi.getLongVersionCode() : pi.versionCode;
                if (pi.versionName != null && !pi.versionName.isEmpty()) apkVer = pi.versionName;
            } catch (Exception ignored) {}
            otaUpdater = new OtaUpdater(getApplicationContext(), nativeCode, apkVer, (stateJson, shouldInstallApk) ->
                    runOnUiThread(() -> {
                        if (isFinishing() || isDestroyed()) return;
                        dispatchUpdateState(stateJson);
                        if (shouldInstallApk) launchPendingApkInstall();
                    }));
            assetServer = new LocalAssetServer(getAssets(), privateStore, cetPractice, getCacheDir(), otaUpdater);
            webView.loadUrl(assetServer.getOrigin() + "/index.html");
            armOtaWatchdog();
        } catch (IOException e) {
            webView.loadData("<html><body style='padding:24px;font-family:sans-serif'>本地资源服务启动失败：" + e.getMessage() + "</body></html>", "text/html", "UTF-8");
        }
        try {
            nativeTts = new TextToSpeech(getApplicationContext(), status -> {
                nativeTtsReady = (status == TextToSpeech.SUCCESS);
            });
        } catch (Throwable ignored) {
            nativeTts = null;
            nativeTtsReady = false;
        }
    }

    private void armOtaWatchdog() {
        mainHandler.removeCallbacks(otaWatchdog);
        if (otaUpdater != null && otaUpdater.hasBootPending()) {
            mainHandler.postDelayed(otaWatchdog, 8000L);
        }
    }

    private void dispatchUpdateState(String stateJson) {
        if (webView != null && isAppUrl(webView.getUrl()) && stateJson != null && !stateJson.isEmpty()) {
            webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('ywd-update-state',{detail:" + stateJson + "}))",
                    null);
        }
    }

    private void launchPendingApkInstall() {
        File file = otaUpdater == null ? null : otaUpdater.getPendingApkFile();
        if (file == null || !file.isFile()) {
            Toast.makeText(this, "未找到待安装的安装包", Toast.LENGTH_SHORT).show();
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
            try {
                JSONObject st = new JSONObject();
                st.put("mode", "apk");
                st.put("phase", "need_permission");
                st.put("version", otaUpdater.getEffectiveVersionName());
                st.put("percent", 100);
                st.put("message", "请允许「英味达」安装应用更新");
                dispatchUpdateState(st.toString());
            } catch (Exception ignored) {}
            try {
                Intent permIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName()));
                startActivityForResult(permIntent, REQ_INSTALL_UNKNOWN_APPS);
            } catch (Exception ex) {
                Toast.makeText(this, "请在系统设置中允许本应用安装未知来源应用", Toast.LENGTH_LONG).show();
            }
            return;
        }
        try {
            Uri apkUri = ApkFileProvider.uriForApk(this, file.getName());
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(installIntent);
        } catch (Exception ex) {
            Toast.makeText(this, "无法调起系统安装器，将打开下载页", Toast.LENGTH_SHORT).show();
            try {
                if (!YwdBuildEnv.CLOUD_BASE.isEmpty()) {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(YwdBuildEnv.CLOUD_BASE + "/dl")));
                }
            } catch (Exception ignored) {}
        }
    }

    private boolean isAppUrl(String url) {
        return assetServer != null && url != null && url.startsWith(assetServer.getOrigin() + "/");
    }

    private void notifyWeb(String event, boolean success) {
        if (webView != null && isAppUrl(webView.getUrl())) {
            webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('" + event
                    + "', {detail: " + success + "}))", null);
        }
    }

    private void pauseWebAudio() {
        if (webView != null && isAppUrl(webView.getUrl())) {
            webView.evaluateJavascript("window.__pauseSparkReadAudio?.()", null);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
        if (requestCode == OPEN_PACK && packPicker != null) {
            ValueCallback<Uri[]> callback = packPicker;
            packPicker = null;
            LinkedHashSet<Uri> selected = new LinkedHashSet<>();
            if (resultCode == RESULT_OK && data != null) {
                ClipData clips = data.getClipData();
                if (clips != null) {
                    for (int i = 0; i < clips.getItemCount(); i++) {
                        Uri item = clips.getItemAt(i).getUri();
                        if (item != null && "content".equals(item.getScheme())) selected.add(item);
                    }
                }
                if (uri != null && "content".equals(uri.getScheme())) selected.add(uri);
            }
            callback.onReceiveValue(selected.isEmpty() ? null : selected.toArray(new Uri[0]));
            return;
        }
        if (requestCode == OPEN_CET_PRACTICE) {
            if (uri == null || !"content".equals(uri.getScheme())) {
                notifyWeb("sparkread-cet-practice", false);
                return;
            }
            fileWriter.execute(() -> {
                boolean ok;
                try { cetPractice.install(uri); ok = true; }
                catch (Exception ex) { ok = false; }
                boolean result = ok;
                runOnUiThread(() -> notifyWeb("sparkread-cet-practice", result));
            });
        }
        if (requestCode == SAVE_PACK && exportPayload != null) {
            String payload = exportPayload;
            exportPayload = null;
            if (uri == null || !"content".equals(uri.getScheme())) {
                notifyWeb("sparkread-export", false);
                return;
            }
            fileWriter.execute(() -> {
                boolean success;
                try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                    if (out == null) throw new IOException("Document unavailable");
                    out.write(payload.getBytes(StandardCharsets.UTF_8));
                    success = true;
                } catch (IOException | SecurityException ex) {
                    success = false;
                }
                boolean result = success;
                runOnUiThread(() -> notifyWeb("sparkread-export", result));
            });
        }
        if (requestCode == REQ_INSTALL_UNKNOWN_APPS) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls()) {
                launchPendingApkInstall();
            } else {
                Toast.makeText(this, "未开启安装权限，授权后可点击继续安装", Toast.LENGTH_LONG).show();
            }
            return;
        }
        if (requestCode == OPEN_IMPORT_AUDIO) {
            String sectionKey = importAudioSection;
            importAudioSection = null;
            if (sectionKey == null) return;
            if (uri == null || !"content".equals(uri.getScheme())) {
                notifyImportAudio(sectionKey, false, "");
                return;
            }
            fileWriter.execute(() -> {
                String copied = null;
                try { copied = privateStore.importAudio(uri, sectionKey); } catch (Exception ignored) {}
                final String name = copied;
                final String url = name == null ? "" : "imports/pdf/" + name;
                runOnUiThread(() -> notifyImportAudio(sectionKey, name != null, url));
            });
        }
    }

    private void notifyImportAudio(String sectionKey, boolean success, String url) {
        if (webView != null && isAppUrl(webView.getUrl())) {
            String script = "window.dispatchEvent(new CustomEvent('sparkread-import-audio',{detail:{sectionKey:"
                    + JSONObject.quote(sectionKey) + ",ok:" + success + ",url:" + JSONObject.quote(url) + "}}))";
            webView.evaluateJavascript(script, null);
        }
    }

    private void setupEdgeToEdgeInsets() {
        rootContainer.setOnApplyWindowInsetsListener((v, windowInsets) -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                if (immersiveReader) {
                    Insets ime = windowInsets.getInsets(WindowInsets.Type.ime());
                    v.setPadding(0, 0, 0, ime.bottom);
                } else {
                    Insets bars = windowInsets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    Insets ime = windowInsets.getInsets(WindowInsets.Type.ime());
                    v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                }
                return WindowInsets.CONSUMED;
            } else {
                if (immersiveReader) {
                    v.setPadding(0, 0, 0, 0);
                } else {
                    v.setPadding(
                            windowInsets.getSystemWindowInsetLeft(),
                            windowInsets.getSystemWindowInsetTop(),
                            windowInsets.getSystemWindowInsetRight(),
                            windowInsets.getSystemWindowInsetBottom()
                    );
                }
                return windowInsets.consumeSystemWindowInsets();
            }
        });
        rootContainer.requestApplyInsets();
    }

    @SuppressWarnings("deprecation")
    private void applySystemTheme(String mode) {
        // 这两个方法从 JavaBridge 线程 runOnUiThread 投递进来：投递与 Activity 销毁竞争时，
        // 队列里的 Runnable 可能在 onDestroy 之后才执行，而那时 webView 已被置 null。
        // 同文件其它 webView 使用点都有 null 保护，这里补齐，避免主线程 NPE。
        if (webView == null) return;
        currentThemeMode = "dark".equalsIgnoreCase(mode) ? "dark" : "light";
        if (immersiveReader) return;

        final boolean isDark = "dark".equals(currentThemeMode);
        final int bgColor = isDark ? WARM_INK : WARM_PAPER;

        rootContainer.setBackgroundColor(bgColor);
        webView.setBackgroundColor(bgColor);

        Window win = getWindow();
        win.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        win.setStatusBarColor(bgColor);
        win.setNavigationBarColor(bgColor);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController ctrl = win.getInsetsController();
            if (ctrl != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                ctrl.setSystemBarsAppearance(isDark ? 0 : mask, mask);
            }
        } else {
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            View decor = win.getDecorView();
            int cur = decor.getSystemUiVisibility();
            decor.setSystemUiVisibility(isDark ? (cur & ~flags) : (cur | flags));
        }
    }

    private static int parseHexColor(String hex, int fallback) {
        if (hex == null) return fallback;
        String clean = hex.trim();
        if (!clean.matches("^#[0-9a-fA-F]{6}$")) return fallback;
        try {
            return Color.parseColor(clean);
        } catch (IllegalArgumentException ex) {
            return fallback;
        }
    }

    @SuppressWarnings("deprecation")
    private void applyImmersiveReader(boolean enabled, String bgHex, boolean isDark) {
        // 同 applySystemTheme：投递的 Runnable 可能在 onDestroy 之后到达
        if (webView == null) return;
        int fallback = isDark ? WARM_INK : WARM_PAPER;
        int parsedBg = parseHexColor(bgHex, fallback);
        immersiveReader = enabled;
        immersiveBgColor = parsedBg;
        immersiveDark = isDark;

        Window win = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = win.getAttributes();
            lp.layoutInDisplayCutoutMode = enabled
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
            win.setAttributes(lp);
        }

        if (enabled) {
            rootContainer.setBackgroundColor(parsedBg);
            webView.setBackgroundColor(parsedBg);
            reapplyImmersiveBars();
            rootContainer.requestApplyInsets();
        } else {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                win.setDecorFitsSystemWindows(true);
                WindowInsetsController ctrl = win.getInsetsController();
                if (ctrl != null) {
                    ctrl.show(WindowInsets.Type.systemBars());
                }
            } else {
                View decor = win.getDecorView();
                int legacyFull = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
                decor.setSystemUiVisibility(decor.getSystemUiVisibility() & ~legacyFull);
            }
            applySystemTheme(currentThemeMode);
            rootContainer.requestApplyInsets();
        }
    }

    @SuppressWarnings("deprecation")
    private void reapplyImmersiveBars() {
        if (!immersiveReader) return;
        Window win = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            win.setDecorFitsSystemWindows(false);
            win.setStatusBarColor(Color.TRANSPARENT);
            win.setNavigationBarColor(Color.TRANSPARENT);
            WindowInsetsController ctrl = win.getInsetsController();
            if (ctrl != null) {
                ctrl.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                ctrl.setSystemBarsAppearance(immersiveDark ? 0 : mask, mask);
                ctrl.hide(WindowInsets.Type.systemBars());
            }
        } else {
            win.setStatusBarColor(Color.TRANSPARENT);
            win.setNavigationBarColor(Color.TRANSPARENT);
            int flags = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
            if (!immersiveDark) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
            }
            win.getDecorView().setSystemUiVisibility(flags);
        }
    }

    private void setupPredictiveBack() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backCallback = this::dispatchBackToWeb;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    backCallback
            );
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        dispatchBackToWeb();
    }

    private void dispatchBackToWeb() {
        if (webView == null) {
            finish();
            return;
        }
        webView.evaluateJavascript(
                "(function(){ return window.__handleAndroidBack ? Boolean(window.__handleAndroidBack()) : false; })()",
                value -> {
                    if (!"true".equals(value)) {
                        finish();
                    }
                }
        );
    }

    private void stopNativeTtsInternal() {
        TextToSpeech tts = nativeTts;
        if (tts != null) {
            try {
                tts.stop();
            } catch (Throwable ignored) {}
        }
    }

    @Override
    protected void onPause() {
        pauseWebAudio();
        stopNativeTtsInternal();
        super.onPause();
        if (webView != null) {
            webView.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyPreferredRefreshMode();
        if (immersiveReader) {
            reapplyImmersiveBars();
        }
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && immersiveReader) {
            reapplyImmersiveBars();
        }
    }

    // 请求面板支持的最高刷新率（本机面板支持 60/90/120/144Hz；144Hz 每帧预算 6.94ms，
    // 手写笔迹的呈现延迟比 120Hz 再降约 17%）。preferredDisplayModeId 是窗口级强请求：
    // 应用前台生效、退后台自动回落系统策略；代价是前台常驻高刷略增功耗。
    private void applyPreferredRefreshMode() {
        try {
            Display display = getWindowManager().getDefaultDisplay();
            Display.Mode current = display.getMode();
            Display.Mode best = current;
            for (Display.Mode mode : display.getSupportedModes()) {
                if (mode.getPhysicalWidth() == current.getPhysicalWidth()
                        && mode.getPhysicalHeight() == current.getPhysicalHeight()
                        && mode.getRefreshRate() > best.getRefreshRate()) {
                    best = mode;
                }
            }
            if (best.getModeId() != current.getModeId()) {
                Window win = getWindow();
                WindowManager.LayoutParams lp = win.getAttributes();
                if (lp.preferredDisplayModeId != best.getModeId()) {
                    lp.preferredDisplayModeId = best.getModeId();
                    win.setAttributes(lp);
                }
            }
        } catch (Throwable t) {
            // 刷新率请求失败不影响主功能
        }
    }

    /**
     * 文件选择器打开期间若进程被回收、或用户改了系统字号（configChanges 未覆盖 fontScale）
     * 导致 Activity 重建，这几个待定字段会丢失，回来时 onActivityResult 拿不到上下文，
     * 前端就一直停在「正在导入」。这里把它们随实例状态存起来。
     * packPicker 是 WebView 的回调对象，无法序列化，只能随着重建一起放弃（原有行为不变）。
     */
    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (exportPayload != null) outState.putString("ywd_export_payload", exportPayload);
        if (importAudioSection != null) outState.putString("ywd_import_audio_section", importAudioSection);
    }

    @Override
    protected void onRestoreInstanceState(Bundle savedInstanceState) {
        super.onRestoreInstanceState(savedInstanceState);
        if (savedInstanceState == null) return;
        String payload = savedInstanceState.getString("ywd_export_payload");
        if (payload != null) exportPayload = payload;
        String section = savedInstanceState.getString("ywd_import_audio_section");
        if (section != null) importAudioSection = section;
    }

    @Override
    protected void onDestroy() {
        mainHandler.removeCallbacks(otaWatchdog);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backCallback != null) {
            try {
                getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
            } catch (Exception ignored) {
            }
        }
        if (assetServer != null) {
            assetServer.stop();
        }
        if (nativeTts != null) {
            try {
                nativeTts.stop();
                nativeTts.shutdown();
            } catch (Throwable ignored) {}
            nativeTts = null;
            nativeTtsReady = false;
        }
        if (packPicker != null) packPicker.onReceiveValue(null);
        fileWriter.shutdown();
        if (webView != null) {
            rootContainer.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    public class AndroidBridge {
        private static final String KV_PREFS = "sparkread_persistent_kv";

        @JavascriptInterface
        public String sessionToken() { return assetServer == null ? "" : assetServer.getToken(); }

        @JavascriptInterface
        public String getDeviceId() {
            String raw = null;
            try {
                raw = Settings.Secure.getString(getContentResolver(), Settings.Secure.ANDROID_ID);
            } catch (Exception ignored) {}
            if (raw == null || raw.trim().isEmpty() || "9774d56d682e549c".equalsIgnoreCase(raw)) {
                SharedPreferences prefs = getSharedPreferences(KV_PREFS, Context.MODE_PRIVATE);
                raw = prefs.getString("ywd_fallback_device_uuid", "");
                if (raw == null || raw.isEmpty()) {
                    raw = UUID.randomUUID().toString();
                    prefs.edit().putString("ywd_fallback_device_uuid", raw).apply();
                }
            }
            try {
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                byte[] digest = md.digest(("ywd-device-v1:" + raw.trim()).getBytes(StandardCharsets.UTF_8));
                StringBuilder sb = new StringBuilder("and_");
                for (int i = 0; i < 12 && i < digest.length; i++) {
                    sb.append(String.format("%02x", digest[i] & 0xff));
                }
                return sb.toString();
            } catch (Exception ex) {
                return "and_" + Math.abs(raw.hashCode());
            }
        }

        @JavascriptInterface
        public boolean storeSecret(String name, String url, String value) {
            return privateStore.setSecret(name, url, value);
        }

        @JavascriptInterface
        public boolean hasSecret(String name, String url) {
            return !privateStore.secretFor(name, url).isEmpty();
        }

        @JavascriptInterface
        public String listPacks() { return privateStore.listPacks(); }

        @JavascriptInterface
        public boolean putPack(String id, String json) { return id != null && privateStore.putPack(id, json); }

        @JavascriptInterface
        public boolean removePack(String id) { return id != null && privateStore.removePack(id); }

        @JavascriptInterface
        public String listPdfImportJobs() { return privateStore.listPdfImportJobs(); }

        @JavascriptInterface
        public String readPdfImportJob(String id) { return privateStore.readPdfImportJob(id); }

        @JavascriptInterface
        public boolean savePdfImportJob(String id, String json) { return privateStore.savePdfImportJob(id, json); }

        @JavascriptInterface
        public boolean removePdfImportJob(String id) { return privateStore.removePdfImportJob(id); }

        @JavascriptInterface
        public void removePdfSource(String name) { privateStore.removePdfSource(name); }

        @JavascriptInterface
        public void openCetPracticeRelease(boolean download) {
            runOnUiThread(() -> {
                Intent intent = download
                        ? new Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/o-Sakurajimamai-o/cet-practice/releases/latest"))
                        : new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    if (download) startActivity(intent);
                    else startActivityForResult(intent, OPEN_CET_PRACTICE);
                } catch (ActivityNotFoundException ex) { notifyWeb("sparkread-cet-practice", false); }
            });
        }

        /** 让用户为某一听力节挑选音频；完成/取消通过 sparkread-import-audio 事件回传。 */
        @JavascriptInterface
        public void pickImportAudio(String sectionKey) {
            runOnUiThread(() -> {
                if (sectionKey == null || !sectionKey.matches("[a-zA-Z0-9_-]{1,96}")) {
                    notifyImportAudio(sectionKey == null ? "" : sectionKey, false, "");
                    return;
                }
                if (importAudioSection != null) notifyImportAudio(importAudioSection, false, "");
                importAudioSection = sectionKey;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*");
                try {
                    startActivityForResult(intent, OPEN_IMPORT_AUDIO);
                } catch (ActivityNotFoundException ex) {
                    importAudioSection = null;
                    notifyImportAudio(sectionKey, false, "");
                }
            });
        }

        @JavascriptInterface
        public String cetPracticeCatalog() { return cetPractice.catalog(); }

        @JavascriptInterface
        public String cetPracticePaper(String key) { return cetPractice.readPaper(key); }

        @JavascriptInterface
        public void saveDocument(String filename, String json) {
            runOnUiThread(() -> {
                if (filename == null || json == null || json.length() > 16 * 1024 * 1024 || exportPayload != null) {
                    notifyWeb("sparkread-export", false);
                    return;
                }
                exportPayload = json;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("application/json")
                        .putExtra(Intent.EXTRA_TITLE, filename.replaceAll("[^a-zA-Z0-9_.-]", "_"));
                try {
                    startActivityForResult(intent, SAVE_PACK);
                } catch (ActivityNotFoundException ex) {
                    exportPayload = null;
                    notifyWeb("sparkread-export", false);
                }
            });
        }

        @JavascriptInterface
        public boolean isAndroidApp() {
            return true;
        }

        @JavascriptInterface
        public boolean isMediaMutedOrZero() {
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return false;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && am.isStreamMute(AudioManager.STREAM_MUSIC)) {
                    return true;
                }
                return am.getStreamVolume(AudioManager.STREAM_MUSIC) <= 0;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public int getMediaVolumePercent() {
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return 100;
                int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                int cur = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                if (max <= 0) return 100;
                return Math.max(0, Math.min(100, Math.round(cur * 100f / max)));
            } catch (Throwable ignored) {
                return 100;
            }
        }

        @JavascriptInterface
        public boolean speakNativeTts(String text, String lang) {
            if (text == null || text.trim().isEmpty()) return false;
            TextToSpeech tts = nativeTts;
            if (tts == null || !nativeTtsReady) return false;
            try {
                Locale target;
                String lower = lang == null ? "" : lang.toLowerCase(Locale.ROOT);
                if (lower.startsWith("zh")) {
                    target = Locale.SIMPLIFIED_CHINESE;
                } else if (lower.contains("gb") || lower.contains("uk")) {
                    target = Locale.UK;
                } else {
                    target = Locale.US;
                }
                int avail = tts.isLanguageAvailable(target);
                if (avail < TextToSpeech.LANG_AVAILABLE) {
                    if (lower.startsWith("en")) {
                        avail = tts.isLanguageAvailable(Locale.ENGLISH);
                        if (avail >= TextToSpeech.LANG_AVAILABLE) target = Locale.ENGLISH;
                    }
                    if (avail < TextToSpeech.LANG_AVAILABLE) return false;
                }
                tts.setLanguage(target);
                int rc = tts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, null, "ywd_" + System.currentTimeMillis());
                return rc == TextToSpeech.SUCCESS;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void stopNativeTts() {
            stopNativeTtsInternal();
        }

        @JavascriptInterface
        public String getEffectiveVersionName() {
            return otaUpdater != null ? otaUpdater.getEffectiveVersionName() : "";
        }

        @JavascriptInterface
        public int getNativeVersionCode() {
            return otaUpdater != null ? otaUpdater.getNativeVersionCode() : 0;
        }

        @JavascriptInterface
        public String getUpdateStateJson() {
            return otaUpdater != null ? otaUpdater.getStatusJson() : "{\"phase\":\"idle\"}";
        }

        @JavascriptInterface
        public void startOtaUpdate() {
            if (otaUpdater != null) otaUpdater.startOtaUpdate();
        }

        @JavascriptInterface
        public void startApkUpdate(String version, String sha256) {
            if (otaUpdater != null) otaUpdater.startApkUpdate(version, sha256);
        }

        @JavascriptInterface
        public void resumeApkInstall() {
            runOnUiThread(() -> {
                if (!isFinishing() && !isDestroyed()) launchPendingApkInstall();
            });
        }

        @JavascriptInterface
        public void applyOtaAndReload() {
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || webView == null || assetServer == null) return;
                webView.clearCache(true);
                webView.loadUrl(assetServer.getOrigin() + "/index.html");
                armOtaWatchdog();
            });
        }

        @JavascriptInterface
        public void markOtaHealthy() {
            mainHandler.removeCallbacks(otaWatchdog);
            if (otaUpdater != null) otaUpdater.markBootHealthy();
        }

        @JavascriptInterface
        public void openBetaDownloadPage() {
            runOnUiThread(() -> {
                if (YwdBuildEnv.CLOUD_BASE.isEmpty()) {
                    Toast.makeText(MainActivity.this, "当前版本没有配置在线下载地址", Toast.LENGTH_LONG).show();
                    return;
                }
                String url = YwdBuildEnv.CLOUD_BASE + "/dl";
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (ActivityNotFoundException ex) {
                    Toast.makeText(MainActivity.this, "请在浏览器中打开 " + url, Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public void setSystemTheme(String mode) {
            runOnUiThread(() -> applySystemTheme(mode));
        }

        @JavascriptInterface
        public void setImmersiveReader(boolean enabled, String bgHex, boolean isDark) {
            runOnUiThread(() -> applyImmersiveReader(enabled, bgHex, isDark));
        }

        @JavascriptInterface
        public boolean saveKv(String key, String value) {
            if (!KV_KEYS.contains(key) || (value != null && value.length() > 8 * 1024 * 1024)) return false;
            SharedPreferences prefs = getSharedPreferences(KV_PREFS, Context.MODE_PRIVATE);
            if (value == null) {
                prefs.edit().remove(key).apply();
            } else {
                prefs.edit().putString(key, value).apply();
            }
            return true;
        }

        @JavascriptInterface
        public String loadKv(String key) {
            if (!KV_KEYS.contains(key)) return "";
            SharedPreferences prefs = getSharedPreferences(KV_PREFS, Context.MODE_PRIVATE);
            String v = prefs.getString(key, "");
            return v != null ? v : "";
        }

        @JavascriptInterface
        public boolean copyText(String text) {
            if (text == null) return false;
            try {
                java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
                java.util.concurrent.atomic.AtomicBoolean ok = new java.util.concurrent.atomic.AtomicBoolean(false);
                runOnUiThread(() -> {
                    try {
                        ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                        if (cm != null) {
                            cm.setPrimaryClip(ClipData.newPlainText("英味达", text));
                            ok.set(true);
                        }
                    } catch (Exception ignored) {
                    } finally {
                        latch.countDown();
                    }
                });
                latch.await(600, java.util.concurrent.TimeUnit.MILLISECONDS);
                return ok.get();
            } catch (Exception ex) {
                return false;
            }
        }

        @JavascriptInterface
        public String saveImageToGallery(String dataUrl, String filename) {
            try {
                if (dataUrl == null || dataUrl.length() > 16 * 1024 * 1024) {
                    return "{\"ok\":false,\"error\":\"图片数据为空或超出限制\"}";
                }
                int comma = dataUrl.indexOf(',');
                if (comma <= 0 || !dataUrl.startsWith("data:image/")) {
                    return "{\"ok\":false,\"error\":\"不支持的图片格式\"}";
                }
                String meta = dataUrl.substring(5, comma).toLowerCase(java.util.Locale.ROOT);
                String mime = "image/png";
                String ext = "png";
                if (meta.startsWith("image/jpeg") || meta.startsWith("image/jpg")) {
                    mime = "image/jpeg";
                    ext = "jpg";
                } else if (meta.startsWith("image/webp")) {
                    mime = "image/webp";
                    ext = "webp";
                } else if (!meta.startsWith("image/png")) {
                    return "{\"ok\":false,\"error\":\"仅支持 PNG/JPG/WebP 图片\"}";
                }
                if (!meta.contains(";base64")) {
                    return "{\"ok\":false,\"error\":\"仅支持 Base64 图片数据\"}";
                }
                byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);
                if (bytes == null || bytes.length == 0) {
                    return "{\"ok\":false,\"error\":\"图片解码失败\"}";
                }
                String clean = (filename == null ? "" : filename.replaceAll("[^a-zA-Z0-9_-]", "_"))
                        .replaceAll("^_+|_+$", "");
                if (clean.length() > 40) clean = clean.substring(0, 40);
                String finalName = "YingWeiDa_" + (clean.isEmpty() ? "card" : clean) + "_" + System.currentTimeMillis() + "." + ext;

                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Images.Media.DISPLAY_NAME, finalName);
                    values.put(MediaStore.Images.Media.MIME_TYPE, mime);
                    values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/YingWeiDa");
                    values.put(MediaStore.Images.Media.IS_PENDING, 1);
                    Uri uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        return "{\"ok\":false,\"error\":\"无法创建相册条目\"}";
                    }
                    try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                        if (os == null) throw new IOException("openOutputStream failed");
                        os.write(bytes);
                        os.flush();
                    } catch (Exception writeErr) {
                        getContentResolver().delete(uri, null, null);
                        throw writeErr;
                    }
                    values.clear();
                    values.put(MediaStore.Images.Media.IS_PENDING, 0);
                    getContentResolver().update(uri, values, null, null);
                    runOnUiThread(() -> Toast.makeText(MainActivity.this, "已保存到相册 · Pictures/YingWeiDa", Toast.LENGTH_SHORT).show());
                    return "{\"ok\":true,\"name\":" + JSONObject.quote(finalName) + "}";
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_PICTURES);
                    if (dir == null) dir = new File(getFilesDir(), "pictures");
                    if (!dir.exists() && !dir.mkdirs()) {
                        return "{\"ok\":false,\"error\":\"无法创建图片目录\"}";
                    }
                    File outFile = new File(dir, finalName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    runOnUiThread(() -> Toast.makeText(MainActivity.this, "图片已保存：" + finalName, Toast.LENGTH_SHORT).show());
                    return "{\"ok\":true,\"name\":" + JSONObject.quote(finalName) + "}";
                }
            } catch (Exception ex) {
                return "{\"ok\":false,\"error\":" + JSONObject.quote(ex.getMessage() == null ? "保存失败" : ex.getMessage()) + "}";
            }
        }
    }
}

package dev.lilzee.cet6listening;

import android.content.Context;
import android.content.res.AssetManager;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/** 应用内双层更新管理器：Web 文件级增量热更新（ECDSA 验签 + 回滚）与内测 APK 下载校验。 */
final class OtaUpdater {
    interface Listener {
        void onStateChanged(String stateJson, boolean shouldInstallApk);
    }

    private static final int MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
    private static final int MAX_OTA_FILE_BYTES = 24 * 1024 * 1024;
    private static final long MAX_APK_BYTES = 200L * 1024 * 1024;
    private static final Pattern SHA256_HEX = Pattern.compile("[a-f0-9]{64}");
    private static final Pattern SAFE_REL_PATH = Pattern.compile("[a-zA-Z0-9_./-]+");

    private final AssetManager assets;
    private final int nativeVersionCode;
    private final String apkVersionName;
    private final File otaRoot;
    private final File objectsDir;
    private final File stateFile;
    private final File apkCacheDir;
    private final Listener listener;
    private final AtomicBoolean busy = new AtomicBoolean(false);

    private int baseNativeCode;
    private String activeVersion = "";
    private final Map<String, String> activeFiles = new HashMap<>();
    private String previousVersion = "";
    private final Map<String, String> previousFiles = new HashMap<>();
    private boolean bootPending = false;
    private int bootAttempts = 0;
    private final Set<String> failedVersions = new HashSet<>();
    private String pendingApkName = "";

    private String statusMode = "";
    private String statusPhase = "idle";
    private String statusVersion = "";
    private int statusPercent = 0;
    private long statusDownloadedBytes = 0;
    private long statusTotalBytes = 0;
    private int statusChangedFiles = 0;
    private String statusMessage = "";

    OtaUpdater(Context context, int nativeVersionCode, String apkVersionName, Listener listener) {
        this.assets = context.getAssets();
        this.nativeVersionCode = nativeVersionCode;
        this.apkVersionName = apkVersionName == null ? "1.0.0" : apkVersionName;
        this.otaRoot = new File(context.getFilesDir(), "ota");
        this.objectsDir = new File(otaRoot, "objects");
        this.stateFile = new File(otaRoot, "state.json");
        this.apkCacheDir = new File(context.getCacheDir(), "apk-updates");
        this.listener = listener;
        this.baseNativeCode = nativeVersionCode;
        this.objectsDir.mkdirs();
        this.apkCacheDir.mkdirs();
        initFromDisk();
    }

    private synchronized void initFromDisk() {
        loadState();
        if (nativeVersionCode > baseNativeCode) {
            baseNativeCode = nativeVersionCode;
            activeVersion = "";
            activeFiles.clear();
            previousVersion = "";
            previousFiles.clear();
            bootPending = false;
            bootAttempts = 0;
            failedVersions.clear();
            saveState();
            gcObjects();
            return;
        }
        if (bootPending) {
            bootAttempts += 1;
            if (bootAttempts >= 2) {
                rollbackInternal("上次增量更新启动异常，已自动回滚");
            } else {
                saveState();
            }
        }
    }

    synchronized boolean hasBootPending() {
        return bootPending;
    }

    int getNativeVersionCode() {
        return nativeVersionCode;
    }

    synchronized String getEffectiveVersionName() {
        if (activeVersion != null && !activeVersion.isEmpty() && compareVersions(activeVersion, apkVersionName) > 0) {
            return activeVersion;
        }
        return apkVersionName;
    }

    synchronized File resolveOverlayFile(String relPath) {
        if (relPath == null || relPath.isEmpty() || "js/build-config.js".equals(relPath)) return null;
        if (relPath.startsWith("assets/audio/") || relPath.startsWith("vendor/")) return null;
        String sha = activeFiles.get(relPath);
        if (sha == null || !SHA256_HEX.matcher(sha).matches()) return null;
        File f = new File(objectsDir, sha);
        return f.isFile() ? f : null;
    }

    synchronized void markBootHealthy() {
        if (!bootPending && bootAttempts == 0) return;
        bootPending = false;
        bootAttempts = 0;
        saveState();
        gcObjects();
    }

    synchronized boolean checkWatchdogAndRollback() {
        if (!bootPending) return false;
        rollbackInternal("新版本启动超时，已自动回滚");
        return true;
    }

    private void rollbackInternal(String reason) {
        if (activeVersion != null && !activeVersion.isEmpty()) {
            failedVersions.add(activeVersion);
        }
        activeVersion = previousVersion == null ? "" : previousVersion;
        activeFiles.clear();
        activeFiles.putAll(previousFiles);
        previousVersion = "";
        previousFiles.clear();
        bootPending = false;
        bootAttempts = 0;
        statusMode = "ota";
        statusPhase = "rolled_back";
        statusVersion = activeVersion;
        statusPercent = 0;
        statusDownloadedBytes = 0;
        statusTotalBytes = 0;
        statusChangedFiles = 0;
        statusMessage = reason;
        saveState();
        gcObjects();
        emit(false);
    }

    synchronized String getStatusJson() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("mode", statusMode);
            obj.put("phase", statusPhase);
            obj.put("version", statusVersion);
            obj.put("percent", statusPercent);
            obj.put("downloadedBytes", statusDownloadedBytes);
            obj.put("totalBytes", statusTotalBytes);
            obj.put("changedFiles", statusChangedFiles);
            obj.put("message", statusMessage);
            obj.put("effectiveVersion", getEffectiveVersionName());
            obj.put("nativeVersionCode", nativeVersionCode);
            return obj.toString();
        } catch (Exception ex) {
            return "{\"phase\":\"idle\"}";
        }
    }

    private void emit(boolean installApk) {
        if (listener != null) {
            listener.onStateChanged(getStatusJson(), installApk);
        }
    }

    private synchronized void setState(String mode, String phase, String version, int percent,
                                       long downloaded, long total, int changed, String message) {
        this.statusMode = mode;
        this.statusPhase = phase;
        this.statusVersion = version == null ? "" : version;
        this.statusPercent = Math.max(0, Math.min(100, percent));
        this.statusDownloadedBytes = downloaded;
        this.statusTotalBytes = total;
        this.statusChangedFiles = changed;
        this.statusMessage = message == null ? "" : message;
        emit(false);
    }

    void startOtaUpdate() {
        if (!busy.compareAndSet(false, true)) return;
        Thread worker = new Thread(() -> {
            try {
                runOtaUpdate();
            } catch (Throwable ex) {
                setState("ota", "error", "", 0, 0, 0, 0,
                        ex.getMessage() == null || ex.getMessage().isEmpty() ? "增量更新失败" : ex.getMessage());
            } finally {
                busy.set(false);
            }
        }, "ywd-ota-updater");
        worker.setDaemon(true);
        worker.start();
    }

    void startApkUpdate(String targetVersion, String expectedSha256) {
        if (!busy.compareAndSet(false, true)) return;
        Thread worker = new Thread(() -> {
            try {
                runApkDownload(targetVersion, expectedSha256);
            } catch (Throwable ex) {
                setState("apk", "error", targetVersion, 0, 0, 0, 0,
                        ex.getMessage() == null || ex.getMessage().isEmpty() ? "安装包下载失败" : ex.getMessage());
            } finally {
                busy.set(false);
            }
        }, "ywd-apk-updater");
        worker.setDaemon(true);
        worker.start();
    }

    synchronized File getPendingApkFile() {
        if (pendingApkName != null && !pendingApkName.isEmpty()) {
            File f = new File(apkCacheDir, pendingApkName);
            if (f.isFile()) return f;
        }
        File[] list = apkCacheDir.listFiles((d, name) -> name.endsWith(".apk"));
        if (list == null || list.length == 0) return null;
        File newest = list[0];
        for (File f : list) {
            if (f.lastModified() > newest.lastModified()) newest = f;
        }
        return newest.isFile() ? newest : null;
    }

    private static final class PendingDownload {
        final String relPath;
        final String sha256;
        final long size;
        PendingDownload(String relPath, String sha256, long size) {
            this.relPath = relPath;
            this.sha256 = sha256;
            this.size = size;
        }
    }

    private void runOtaUpdate() throws Exception {
        setState("ota", "checking", "", 0, 0, 0, 0, "正在检查增量更新…");
        byte[] manifestRaw = downloadBytes(YwdBuildEnv.CLOUD_BASE + "/api/ota/manifest.json", MAX_MANIFEST_BYTES);
        JSONObject outer = new JSONObject(new String(manifestRaw, StandardCharsets.UTF_8));
        String payloadStr = outer.optString("payload", "");
        String sigB64 = outer.optString("signature", "");
        if (payloadStr.isEmpty() || sigB64.isEmpty()) {
            throw new IOException("更新清单格式无效");
        }
        if (!verifyPayloadSignature(payloadStr, sigB64)) {
            throw new SecurityException("更新包签名校验失败");
        }
        JSONObject payload = new JSONObject(payloadStr);
        if (payload.optInt("schema", 0) != 1) {
            throw new IOException("不支持的更新清单版本");
        }
        String manifestVer = payload.optString("version", "").trim();
        int minNativeCode = payload.optInt("minNativeCode", 0);
        if (manifestVer.isEmpty()) {
            throw new IOException("更新版本号缺失");
        }
        if (nativeVersionCode < minNativeCode) {
            setState("apk", "need_apk", manifestVer, 0, 0, 0, 0, "此版本包含底层升级，需下载新版安装包");
            return;
        }
        synchronized (this) {
            if (failedVersions.contains(manifestVer)) {
                throw new IOException("该版本上次启动异常，已跳过自动更新");
            }
            if (compareVersions(manifestVer, getEffectiveVersionName()) <= 0) {
                setState("ota", "up_to_date", manifestVer, 100, 0, 0, 0, "当前已是最新版本");
                return;
            }
        }
        JSONObject filesObj = payload.optJSONObject("files");
        if (filesObj == null || filesObj.length() == 0) {
            throw new IOException("更新文件列表为空");
        }

        Map<String, String> nextOverlay = new HashMap<>();
        List<PendingDownload> toDownload = new ArrayList<>();
        Set<String> seenHashes = new HashSet<>();
        long totalDownloadBytes = 0;

        Iterator<String> keys = filesObj.keys();
        while (keys.hasNext()) {
            String relPath = keys.next();
            if (!isSafeOtaRelPath(relPath)) continue;
            JSONObject meta = filesObj.optJSONObject(relPath);
            if (meta == null) continue;
            String sha = meta.optString("sha256", "").toLowerCase(Locale.ROOT);
            long size = meta.optLong("size", -1L);
            if (!SHA256_HEX.matcher(sha).matches() || size < 0 || size > MAX_OTA_FILE_BYTES) {
                throw new IOException("更新文件元数据异常：" + relPath);
            }
            if (matchesApkAsset(relPath, sha, size)) {
                continue;
            }
            nextOverlay.put(relPath, sha);
            File objFile = new File(objectsDir, sha);
            if (objFile.isFile() && objFile.length() == size && sha.equals(sha256File(objFile))) {
                continue;
            }
            if (seenHashes.add(sha)) {
                toDownload.add(new PendingDownload(relPath, sha, size));
                totalDownloadBytes += size;
            }
        }

        int totalCount = toDownload.size();
        setState("ota", "downloading", manifestVer, 0, 0, totalDownloadBytes, totalCount,
                totalCount == 0 ? "正在校验本地资源…" : "正在增量更新 " + totalCount + " 个文件…");

        long downloadedSoFar = 0;
        for (PendingDownload item : toDownload) {
            downloadVerifiedObject(item.sha256, item.size, manifestVer, downloadedSoFar, totalDownloadBytes, totalCount);
            downloadedSoFar += item.size;
        }

        synchronized (this) {
            previousVersion = activeVersion;
            previousFiles.clear();
            previousFiles.putAll(activeFiles);
            activeVersion = manifestVer;
            activeFiles.clear();
            activeFiles.putAll(nextOverlay);
            bootPending = true;
            bootAttempts = 0;
            saveState();
        }
        setState("ota", "ready", manifestVer, 100, totalDownloadBytes, totalDownloadBytes, totalCount,
                "新版 v" + manifestVer + " 已就绪");
    }

    private void runApkDownload(String targetVersion, String expectedSha256) throws Exception {
        String cleanVer = (targetVersion == null || targetVersion.trim().isEmpty())
                ? "latest"
                : targetVersion.trim().replaceAll("[^A-Za-z0-9._-]", "");
        String expected = expectedSha256 == null ? "" : expectedSha256.trim().toLowerCase(Locale.ROOT);
        setState("apk", "downloading", targetVersion, 0, 0, 0, 0, "正在应用内下载安装包…");

        File[] oldFiles = apkCacheDir.listFiles();
        if (oldFiles != null) {
            for (File f : oldFiles) f.delete();
        }
        String apkName = "YingWeiDa-Beta-v" + cleanVer + ".apk";
        File tmpFile = new File(apkCacheDir, apkName + ".tmp");
        File outFile = new File(apkCacheDir, apkName);

        HttpURLConnection conn = (HttpURLConnection) new URL(YwdBuildEnv.CLOUD_BASE + "/dl/latest.apk").openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(120000);
        int code = conn.getResponseCode();
        if (code < 200 || code >= 300) {
            throw new IOException("下载服务器异常 HTTP " + code);
        }
        long contentLen = conn.getContentLengthLong();
        if (contentLen > MAX_APK_BYTES) {
            throw new IOException("安装包体积异常");
        }
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        long written = 0;
        long lastEmitAt = 0;
        int lastPct = -1;
        try (InputStream in = conn.getInputStream(); FileOutputStream fos = new FileOutputStream(tmpFile)) {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) != -1) {
                written += n;
                if (written > MAX_APK_BYTES) {
                    throw new IOException("安装包体积超出限制");
                }
                md.update(buf, 0, n);
                fos.write(buf, 0, n);
                int pct = contentLen > 0 ? (int) Math.min(99, (written * 100L) / contentLen) : 0;
                long now = System.currentTimeMillis();
                if (pct != lastPct && (pct - lastPct >= 2 || now - lastEmitAt >= 250)) {
                    lastPct = pct;
                    lastEmitAt = now;
                    setState("apk", "downloading", targetVersion, pct, written, Math.max(0, contentLen), 0,
                            "正在下载安装包 " + pct + "%");
                }
            }
            fos.flush();
        } catch (Exception ex) {
            tmpFile.delete();
            throw ex;
        } finally {
            conn.disconnect();
        }

        String actualSha = toHex(md.digest());
        if (SHA256_HEX.matcher(expected).matches() && !expected.equals(actualSha)) {
            tmpFile.delete();
            throw new SecurityException("安装包完整性校验失败，请重试");
        }
        if (outFile.exists()) outFile.delete();
        if (!tmpFile.renameTo(outFile)) {
            tmpFile.delete();
            throw new IOException("保存安装包失败");
        }
        synchronized (this) {
            pendingApkName = apkName;
            this.statusMode = "apk";
            this.statusPhase = "installing";
            this.statusVersion = targetVersion == null ? "" : targetVersion;
            this.statusPercent = 100;
            this.statusDownloadedBytes = written;
            this.statusTotalBytes = written;
            this.statusChangedFiles = 1;
            this.statusMessage = "安装包已就绪，正在拉起系统安装…";
        }
        emit(true);
    }

    private void downloadVerifiedObject(String sha256, long expectedSize, String version,
                                        long baseBytes, long totalBytes, int changedFiles) throws Exception {
        File target = new File(objectsDir, sha256);
        File tmp = new File(objectsDir, sha256 + ".tmp");
        HttpURLConnection conn = (HttpURLConnection) new URL(YwdBuildEnv.CLOUD_BASE + "/api/ota/files/" + sha256).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(30000);
        int code = conn.getResponseCode();
        if (code < 200 || code >= 300) {
            conn.disconnect();
            throw new IOException("增量资源下载失败 HTTP " + code);
        }
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        long written = 0;
        long lastEmit = 0;
        try (InputStream in = conn.getInputStream(); FileOutputStream fos = new FileOutputStream(tmp)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) {
                written += n;
                if (written > MAX_OTA_FILE_BYTES) {
                    throw new IOException("单个更新文件过大");
                }
                md.update(buf, 0, n);
                fos.write(buf, 0, n);
                long now = System.currentTimeMillis();
                if (totalBytes > 0 && now - lastEmit >= 200) {
                    lastEmit = now;
                    long curTotal = baseBytes + written;
                    int pct = (int) Math.min(99, (curTotal * 100L) / totalBytes);
                    setState("ota", "downloading", version, pct, curTotal, totalBytes, changedFiles,
                            "正在增量更新 " + pct + "%");
                }
            }
            fos.flush();
        } catch (Exception ex) {
            tmp.delete();
            throw ex;
        } finally {
            conn.disconnect();
        }
        String actualSha = toHex(md.digest());
        if (written != expectedSize || !sha256.equals(actualSha)) {
            tmp.delete();
            throw new SecurityException("增量文件哈希校验失败");
        }
        if (target.exists()) target.delete();
        if (!tmp.renameTo(target)) {
            tmp.delete();
            throw new IOException("保存增量文件失败");
        }
    }

    private boolean matchesApkAsset(String relPath, String expectedSha256, long expectedSize) {
        try (InputStream in = assets.open("www/" + relPath)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[16384];
            long total = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                total += n;
                md.update(buf, 0, n);
            }
            return total == expectedSize && expectedSha256.equals(toHex(md.digest()));
        } catch (Exception ex) {
            return false;
        }
    }

    private static String sha256File(File file) {
        try (InputStream in = new FileInputStream(file)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) {
                md.update(buf, 0, n);
            }
            return toHex(md.digest());
        } catch (Exception ex) {
            return "";
        }
    }

    private static byte[] downloadBytes(String urlStr, int maxBytes) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(20000);
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IOException("请求失败 HTTP " + code);
            }
            try (InputStream in = conn.getInputStream(); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                int total = 0;
                int n;
                while ((n = in.read(buf)) != -1) {
                    total += n;
                    if (total > maxBytes) throw new IOException("响应超出大小限制");
                    bos.write(buf, 0, n);
                }
                return bos.toByteArray();
            }
        } finally {
            conn.disconnect();
        }
    }

    private static boolean verifyPayloadSignature(String payload, String signatureB64) {
        try {
            String keyB64 = YwdBuildEnv.OTA_PUBLIC_KEY_B64;
            if (keyB64 == null || keyB64.trim().isEmpty()) return false;
            byte[] spki = Base64.decode(keyB64.trim(), Base64.DEFAULT);
            PublicKey pubKey = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(spki));
            Signature sig = Signature.getInstance("SHA256withECDSA");
            sig.initVerify(pubKey);
            sig.update(payload.getBytes(StandardCharsets.UTF_8));
            byte[] sigBytes = Base64.decode(signatureB64.trim(), Base64.DEFAULT);
            return sig.verify(sigBytes);
        } catch (Exception ex) {
            return false;
        }
    }

    private static boolean isSafeOtaRelPath(String rel) {
        if (rel == null || rel.isEmpty() || rel.startsWith("/") || rel.contains("..")) return false;
        if ("js/build-config.js".equals(rel) || rel.startsWith("assets/audio/") || rel.startsWith("vendor/")) {
            return false;
        }
        return SAFE_REL_PATH.matcher(rel).matches();
    }

    static int compareVersions(String a, String b) {
        String[] pa = String.valueOf(a == null ? "" : a).replaceFirst("^[vV]", "").split("\\.");
        String[] pb = String.valueOf(b == null ? "" : b).replaceFirst("^[vV]", "").split("\\.");
        int len = Math.max(Math.max(pa.length, pb.length), 3);
        for (int i = 0; i < len; i++) {
            int da = i < pa.length ? parseIntSafe(pa[i]) : 0;
            int db = i < pb.length ? parseIntSafe(pb[i]) : 0;
            if (da > db) return 1;
            if (da < db) return -1;
        }
        return 0;
    }

    private static int parseIntSafe(String s) {
        try {
            String digits = s.replaceAll("[^0-9].*$", "");
            return digits.isEmpty() ? 0 : Integer.parseInt(digits);
        } catch (Exception ex) {
            return 0;
        }
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.ROOT, "%02x", b & 0xFF));
        }
        return sb.toString();
    }

    private void loadState() {
        if (!stateFile.isFile()) return;
        try (FileInputStream fis = new FileInputStream(stateFile)) {
            byte[] raw = new byte[(int) Math.min(stateFile.length(), 1024 * 1024)];
            int off = 0;
            while (off < raw.length) {
                int n = fis.read(raw, off, raw.length - off);
                if (n < 0) break;
                off += n;
            }
            JSONObject obj = new JSONObject(new String(raw, 0, off, StandardCharsets.UTF_8));
            baseNativeCode = obj.optInt("baseNativeCode", nativeVersionCode);
            activeVersion = obj.optString("activeVersion", "");
            previousVersion = obj.optString("previousVersion", "");
            bootPending = obj.optBoolean("bootPending", false);
            bootAttempts = obj.optInt("bootAttempts", 0);
            activeFiles.clear();
            readFileMap(obj.optJSONObject("activeFiles"), activeFiles);
            previousFiles.clear();
            readFileMap(obj.optJSONObject("previousFiles"), previousFiles);
            failedVersions.clear();
            JSONArray arr = obj.optJSONArray("failedVersions");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    String v = arr.optString(i, "");
                    if (!v.isEmpty()) failedVersions.add(v);
                }
            }
        } catch (Exception ignored) {
            activeVersion = "";
            activeFiles.clear();
            previousVersion = "";
            previousFiles.clear();
            bootPending = false;
            bootAttempts = 0;
        }
    }

    private static void readFileMap(JSONObject obj, Map<String, String> dst) {
        if (obj == null) return;
        Iterator<String> it = obj.keys();
        while (it.hasNext()) {
            String k = it.next();
            String v = obj.optString(k, "");
            if (isSafeOtaRelPath(k) && SHA256_HEX.matcher(v).matches()) {
                dst.put(k, v);
            }
        }
    }

    private void saveState() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("baseNativeCode", baseNativeCode);
            obj.put("activeVersion", activeVersion);
            obj.put("activeFiles", new JSONObject(activeFiles));
            obj.put("previousVersion", previousVersion);
            obj.put("previousFiles", new JSONObject(previousFiles));
            obj.put("bootPending", bootPending);
            obj.put("bootAttempts", bootAttempts);
            JSONArray arr = new JSONArray();
            for (String v : failedVersions) arr.put(v);
            obj.put("failedVersions", arr);

            File tmp = new File(otaRoot, "state.json.tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(obj.toString().getBytes(StandardCharsets.UTF_8));
                fos.flush();
            }
            if (stateFile.exists()) stateFile.delete();
            tmp.renameTo(stateFile);
        } catch (Exception ignored) {}
    }

    private void gcObjects() {
        Set<String> keep = new HashSet<>(activeFiles.values());
        keep.addAll(previousFiles.values());
        File[] files = objectsDir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (!keep.contains(f.getName())) {
                f.delete();
            }
        }
    }
}

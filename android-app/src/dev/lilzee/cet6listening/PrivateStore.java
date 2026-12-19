package dev.lilzee.cet6listening;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Locale;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class PrivateStore {
    private static final int MAX_PACK_CHARS = 12 * 1024 * 1024;
    private static final long MAX_IMPORT_AUDIO_BYTES = 220L * 1024 * 1024;
    private static final String KEY_ALIAS = "sparkread_secrets_v1";
    private final Context context;
    private final SharedPreferences secrets;
    private final File packs;
    private final File importAudio;
    private final File importSources;
    private final File importJobs;

    PrivateStore(Context context) {
        this.context = context.getApplicationContext();
        secrets = context.getSharedPreferences("sparkread_private_credentials", Context.MODE_PRIVATE);
        packs = new File(context.getFilesDir(), "exam-packs");
        importAudio = new File(context.getFilesDir(), "pdf-imports");
        importSources = new File(context.getFilesDir(), "pdf-sources");
        importJobs = new File(context.getFilesDir(), "pdf-jobs");
    }

    private SecretKey encryptionKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey existing = (SecretKey) store.getKey(KEY_ALIAS, null);
        if (existing != null) return existing;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
        return generator.generateKey();
    }

    private static boolean knownSecret(String name) {
        return "llm".equals(name) || "cet6_official_api".equals(name) || "custom_manifest".equals(name);
    }

    static String origin(String url) throws Exception {
        URI uri = new URI(url);
        String host = uri.getHost();
        if (!"https".equalsIgnoreCase(uri.getScheme()) || host == null || uri.getRawUserInfo() != null) {
            throw new IllegalArgumentException("需要使用有效的 HTTPS 地址");
        }
        int port = uri.getPort();
        return "https://" + host.toLowerCase(Locale.ROOT) + (port > 0 && port != 443 ? ":" + port : "");
    }

    synchronized boolean setSecret(String name, String url, String value) {
        if (!knownSecret(name) || value == null || value.length() > 4096) return false;
        if (value.isEmpty()) return secrets.edit().remove(name).commit();
        try {
            String origin = origin(url);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, encryptionKey());
            cipher.updateAAD((name + ":" + origin).getBytes(StandardCharsets.UTF_8));
            String encrypted = Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
            String iv = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP);
            return secrets.edit().putString(name, new JSONObject()
                    .put("origin", origin).put("iv", iv).put("data", encrypted).toString()).commit();
        } catch (Exception ex) {
            return false;
        }
    }

    synchronized String secretFor(String name, String url) {
        if (!knownSecret(name)) return "";
        try {
            JSONObject row = new JSONObject(secrets.getString(name, "{}"));
            String origin = origin(url);
            if (!origin.equals(row.optString("origin"))) return "";
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, encryptionKey(),
                    new GCMParameterSpec(128, Base64.decode(row.getString("iv"), Base64.NO_WRAP)));
            cipher.updateAAD((name + ":" + origin).getBytes(StandardCharsets.UTF_8));
            return new String(cipher.doFinal(Base64.decode(row.getString("data"), Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception ex) {
            return "";
        }
    }

    private AtomicFile packFile(String id) throws Exception {
        if (id.isEmpty() || id.length() > 200) throw new IOException("题包编号无效");
        byte[] encoded = MessageDigest.getInstance("SHA-256").digest(id.getBytes(StandardCharsets.UTF_8));
        String filename = Base64.encodeToString(encoded, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
        return new AtomicFile(new File(packs, filename + ".json"));
    }

    synchronized String listPacks() {
        JSONArray result = new JSONArray();
        File[] files = packs.listFiles((dir, name) -> name.endsWith(".json"));
        if (files == null) return "[]";
        for (File file : files) {
            try {
                result.put(new JSONObject(new String(new AtomicFile(file).readFully(), StandardCharsets.UTF_8)));
            } catch (Exception ignored) {
                // Leave the original file available for recovery; healthy packs still load.
            }
        }
        return result.toString();
    }

    synchronized boolean putPack(String id, String json) {
        if (json == null || json.length() > MAX_PACK_CHARS) return false;
        try {
            if (!packs.isDirectory() && !packs.mkdirs()) return false;
            if (!id.equals(new JSONObject(json).optString("id"))) return false;
            AtomicFile file = packFile(id);
            FileOutputStream out = file.startWrite();
            try {
                out.write(json.getBytes(StandardCharsets.UTF_8));
                file.finishWrite(out);
            } catch (Exception ex) {
                file.failWrite(out);
                return false;
            }
            return true;
        } catch (Exception ex) {
            return false;
        }
    }

    synchronized boolean removePack(String id) {
        try {
            AtomicFile file = packFile(id);
            file.delete();
            return !file.getBaseFile().exists();
        } catch (Exception ex) {
            return false;
        }
    }

    private AtomicFile importJobFile(String id) throws IOException {
        if (id == null || !id.matches("pdf-[a-zA-Z0-9_-]{1,96}")) throw new IOException("试卷任务编号无效");
        return new AtomicFile(new File(importJobs, id + ".json"));
    }

    synchronized String listPdfImportJobs() {
        JSONArray result = new JSONArray();
        File[] files = importJobs.listFiles((dir, name) -> name.endsWith(".json"));
        if (files == null) return "[]";
        for (File file : files) {
            try {
                JSONObject job = new JSONObject(new String(new AtomicFile(file).readFully(), StandardCharsets.UTF_8));
                JSONObject summary = new JSONObject();
                for (String key : new String[]{"id", "title", "state", "message", "folderId"}) summary.put(key, job.optString(key));
                result.put(summary);
            } catch (Exception ignored) { /* Keep other imports available. */ }
        }
        return result.toString();
    }

    synchronized String readPdfImportJob(String id) {
        try {
            return new String(importJobFile(id).readFully(), StandardCharsets.UTF_8);
        } catch (Exception ex) { return ""; }
    }

    synchronized boolean savePdfImportJob(String id, String json) {
        if (json == null || json.length() > 32 * 1024 * 1024) return false;
        try {
            if (!importJobs.isDirectory() && !importJobs.mkdirs()) return false;
            AtomicFile file = importJobFile(id);
            if (!id.equals(new JSONObject(json).optString("id"))) return false;
            FileOutputStream out = file.startWrite();
            try {
                out.write(json.getBytes(StandardCharsets.UTF_8));
                file.finishWrite(out);
            } catch (IOException ex) {
                file.failWrite(out);
                return false;
            }
            return true;
        } catch (Exception ex) { return false; }
    }

    synchronized boolean removePdfImportJob(String id) {
        try {
            AtomicFile file = importJobFile(id);
            file.delete();
            return !file.getBaseFile().exists();
        } catch (IOException ex) { return false; }
    }

    /** 把用户选择的听力音频复制进应用私有目录；返回文件名，失败返回 null。 */
    synchronized String importAudio(Uri uri, String key) {
        String safeKey = key == null ? "" : key.replaceAll("[^a-zA-Z0-9_-]", "_");
        if (safeKey.isEmpty() || safeKey.length() > 96) return null;
        File stage = null;
        try {
            if (!importAudio.isDirectory() && !importAudio.mkdirs()) return null;
            String filename = safeKey + "-" + System.currentTimeMillis() + audioExtension(uri);
            stage = File.createTempFile("audio-", ".tmp", importAudio);
            try (InputStream in = context.getContentResolver().openInputStream(uri);
                 OutputStream out = new FileOutputStream(stage)) {
                if (in == null) throw new IOException("Document unavailable");
                byte[] buffer = new byte[65536];
                long total = 0;
                for (int n; (n = in.read(buffer)) >= 0; ) {
                    total += n;
                    if (total > MAX_IMPORT_AUDIO_BYTES) throw new IOException("Audio too large");
                    out.write(buffer, 0, n);
                }
                if (total == 0) throw new IOException("Empty audio");
            }
            Files.move(stage.toPath(), new File(importAudio, filename).toPath(), StandardCopyOption.REPLACE_EXISTING);
            // 同一节只保留最新的一份音频，旧文件删除，避免反复导入累积占空间
            File[] stale = importAudio.listFiles((dir, name) -> name.startsWith(safeKey + "-") && !name.equals(filename));
            if (stale != null) for (File file : stale) { try { file.delete(); } catch (Exception ignored) {} }
            return filename;
        } catch (Exception ex) {
            return null;
        } finally {
            if (stage != null) { try { Files.deleteIfExists(stage.toPath()); } catch (Exception ignored) {} }
        }
    }

    File importAudioFile(String name) {
        if (name == null || !name.matches("[a-zA-Z0-9_.-]{1,200}") || name.contains("..")) return null;
        File file = new File(importAudio, name);
        return file.isFile() ? file : null;
    }

    String saveUploadedAudio(InputStream input, long length, String extension) throws IOException {
        if (!extension.matches("mp3|m4a|wav|ogg|aac|flac")) {
            throw new IOException("音频格式或大小无效");
        }
        return "imports/pdf/" + saveImportFile(importAudio, input, length, extension, MAX_IMPORT_AUDIO_BYTES);
    }

    String saveUploadedPdfSource(InputStream input, long length, String extension) throws IOException {
        if (!extension.matches("pdf|txt")) throw new IOException("试卷文件格式无效");
        return "import-sources/" + saveImportFile(importSources, input, length, extension, 60L * 1024 * 1024);
    }

    File pdfSourceFile(String name) {
        if (name == null || !name.matches("source-[a-zA-Z0-9_-]+\\.(pdf|txt)")) return null;
        File file = new File(importSources, name);
        return file.isFile() ? file : null;
    }

    void removePdfSource(String name) {
        File file = pdfSourceFile(name);
        if (file != null) file.delete();
    }

    private String saveImportFile(File directory, InputStream input, long length, String extension, long limit) throws IOException {
        if (length <= 0 || length > limit) throw new IOException("文件大小超出限制");
        if (!directory.isDirectory() && !directory.mkdirs() && !directory.isDirectory()) {
            throw new IOException("无法创建导入目录");
        }
        File stage = File.createTempFile("source-", ".tmp", directory);
        try {
            byte[] buffer = new byte[65536];
            try (OutputStream output = new FileOutputStream(stage)) {
                long remaining = length;
                while (remaining > 0) {
                    int read = input.read(buffer, 0, (int) Math.min(buffer.length, remaining));
                    if (read < 0) throw new IOException("文件上传不完整");
                    output.write(buffer, 0, read);
                    remaining -= read;
                }
            }
            String name = stage.getName().replace(".tmp", "." + extension);
            Files.move(stage.toPath(), new File(directory, name).toPath(), StandardCopyOption.ATOMIC_MOVE);
            return name;
        } finally {
            Files.deleteIfExists(stage.toPath());
        }
    }

    private String audioExtension(Uri uri) {
        String type = null;
        try { type = context.getContentResolver().getType(uri); } catch (Exception ignored) {}
        if (type != null) {
            String lower = type.toLowerCase(Locale.ROOT);
            if (lower.contains("mpeg")) return ".mp3";
            if (lower.contains("wav")) return ".wav";
            if (lower.contains("ogg") || lower.contains("opus")) return ".ogg";
            if (lower.contains("aac")) return ".aac";
        }
        return ".m4a";
    }
}

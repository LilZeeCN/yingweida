package dev.lilzee.cet6listening;

import android.content.res.AssetFileDescriptor;
import android.content.res.AssetManager;
import android.util.Base64;
import android.util.Log;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Serves the packaged UI and media on its own loopback origin. */
final class LocalAssetServer {
    private static final Pattern ASSET_PATH = Pattern.compile("/[a-zA-Z0-9_./-]+");
    private static final Pattern BYTE_RANGE = Pattern.compile("bytes=(\\d*)-(\\d*)");
    private static final String YWD_CLOUD_BASE = YwdBuildEnv.CLOUD_BASE;
    private static final String DEEPSEEK_BASE = "https://api.deepseek.com";
    private static final Pattern DEEPSEEK_FILE = Pattern.compile("/proxy-deepseek-file/(file-api-[a-zA-Z0-9_-]+)");
    private static final Pattern YWD_SAFE_QUERY = Pattern.compile("[a-zA-Z0-9_=&%.-]{0,256}");
    private static final String CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
            + "img-src 'self' data: blob:; media-src 'self' https: blob: data:; connect-src 'self'; worker-src 'self' blob:; "
            + "base-uri 'none'; frame-src 'none'; frame-ancestors 'none'; form-action 'none'";
    private static final String TAG_VOICE = "SparkReadVoice";
    private static final int VOICE_MEMORY_CACHE_MAX = 80;
    private static final int VOICE_DISK_MAX_FILES = 500;
    private static final long VOICE_DISK_MAX_BYTES = 24L * 1024 * 1024;
    private static final int VOICE_MAX_AUDIO_BYTES = 2 * 1024 * 1024;
    // 内存缓存同时按住「条数」和「总字节」两个上限：只限条数时，
    // 80 条 × 单条 2 MB = 最坏 160 MB，会挤爆与 WebView 共用的进程堆。
    private static final long VOICE_MEMORY_MAX_BYTES = 12L * 1024 * 1024;
    private final AssetManager assets;
    private final PrivateStore store;
    private final CetPracticeSource cetPractice;
    private final OtaUpdater otaUpdater;
    private final File voiceCacheDir;
    private final ServerSocket serverSocket;
    private final Set<Socket> clients = ConcurrentHashMap.newKeySet();
    private final ThreadPoolExecutor pool = new ThreadPoolExecutor(
            8, 12, 30, TimeUnit.SECONDS, new ArrayBlockingQueue<>(32));
    // 缓存总字节数。put/remove 都在 synchronized (voiceMemoryCache) 里，普通字段即可。
    private long voiceMemoryBytes = 0;
    private final Map<String, byte[]> voiceMemoryCache = new LinkedHashMap<>(96, 0.75f, true);
    private final ConcurrentHashMap<String, Object> voiceInflight = new ConcurrentHashMap<>();
    private final String token;
    private volatile boolean running = true;

    LocalAssetServer(AssetManager assets, PrivateStore store, CetPracticeSource cetPractice) throws IOException {
        this(assets, store, cetPractice, null);
    }

    LocalAssetServer(AssetManager assets, PrivateStore store, CetPracticeSource cetPractice, File cacheDir) throws IOException {
        this(assets, store, cetPractice, cacheDir, null);
    }

    LocalAssetServer(AssetManager assets, PrivateStore store, CetPracticeSource cetPractice, File cacheDir, OtaUpdater otaUpdater) throws IOException {
        this.assets = assets;
        this.store = store;
        this.cetPractice = cetPractice;
        this.otaUpdater = otaUpdater;
        File dir = cacheDir == null ? null : new File(cacheDir, "voice-cache");
        if (dir != null && !dir.exists() && !dir.mkdirs()) {
            dir = null;
        }
        this.voiceCacheDir = dir;
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        token = Base64.encodeToString(random, Base64.NO_WRAP | Base64.URL_SAFE | Base64.NO_PADDING);
        serverSocket = bind();
        Thread acceptThread = new Thread(this::acceptLoop, "sparkread-loopback");
        acceptThread.setDaemon(true);
        acceptThread.start();
    }

    private static ServerSocket bind() throws IOException {
        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        for (int port : new int[]{27182, 27183, 27184, 0}) {
            ServerSocket socket = new ServerSocket();
            try {
                socket.setReuseAddress(true);
                socket.bind(new InetSocketAddress(loopback, port), 24);
                return socket;
            } catch (IOException ex) {
                socket.close();
                if (port == 0) throw ex;
            }
        }
        throw new IOException("无法打开本地资源服务");
    }

    int getPort() { return serverSocket.getLocalPort(); }

    String getOrigin() { return "http://127.0.0.1:" + getPort(); }

    String getToken() { return token; }

    void stop() {
        running = false;
        closeSocket(serverSocket);
        for (Socket client : clients) closeSocket(client);
        pool.shutdownNow();
    }

    private static void closeSocket(java.io.Closeable socket) {
        try { socket.close(); } catch (IOException ignored) {}
    }

    private void acceptLoop() {
        while (running) {
            try {
                Socket client = serverSocket.accept();
                clients.add(client);
                try {
                    pool.execute(() -> handle(client));
                } catch (RejectedExecutionException full) {
                    clients.remove(client);
                    closeSocket(client);
                }
            } catch (IOException ex) {
                return;
            }
        }
    }

    private void handle(Socket client) {
        try (Socket socket = client) {
            socket.setSoTimeout(6000);
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
            String[] request = readLine(in, 4096, deadline).split(" ");
            if (request.length != 3) return;
            String method = request[0];
            String rawTarget = request[1];
            int qAt = rawTarget.indexOf('?');
            String path = qAt >= 0 ? rawTarget.substring(0, qAt) : rawTarget;
            String rawQuery = qAt >= 0 ? rawTarget.substring(qAt + 1) : "";
            Map<String, String> headers = new HashMap<>();
            int headerBytes = 0;
            while (true) {
                String line = readLine(in, 8192, deadline);
                if (line.isEmpty()) break;
                headerBytes += line.length();
                if (headerBytes > 16384) return;
                int at = line.indexOf(':');
                if (at <= 0) return;
                String name = line.substring(0, at).toLowerCase(Locale.ROOT);
                if (headers.put(name, line.substring(at + 1).trim()) != null) return;
            }
            if (!("127.0.0.1:" + getPort()).equals(headers.get("host"))) {
                error(out, 403, "无效的应用来源");
                return;
            }
            boolean audioUpload = "/upload-import-audio".equals(path);
            boolean sourceUpload = "/upload-import-source".equals(path);
            boolean deepSeekOcr = "/proxy-deepseek-ocr".equals(path);
            boolean deepSeekFile = "/proxy-deepseek-file".equals(path);
            boolean proxyBookReq = "/proxy-book".equals(path);
            if ("POST".equals(method) && (audioUpload || sourceUpload || deepSeekOcr || deepSeekFile || proxyBookReq
                    || "/proxy-llm".equals(path) || "/proxy-fetch".equals(path) || "/proxy-ywd".equals(path))) {
                if (!validSession(headers)) {
                    error(out, 403, "应用会话已失效");
                    return;
                }
                if (headers.containsKey("transfer-encoding")) {
                    error(out, 400, "请求格式无效");
                    return;
                }
                int len;
                try { len = Integer.parseInt(headers.getOrDefault("content-length", "0")); }
                catch (NumberFormatException ex) { len = 0; }
                if (deepSeekOcr || deepSeekFile) {
                    if (len <= 0 || len > 60 * 1024 * 1024) {
                        error(out, 413, "PDF 超出上传大小限制");
                        return;
                    }
                    socket.setSoTimeout(30000);
                    proxyDeepSeekPdf(out, in, len, deepSeekOcr ? "/v1/tools/ocr" : "/files",
                            deepSeekOcr ? "text_recognition" : "rich_layout_recognition");
                    return;
                }
                if (audioUpload || sourceUpload) {
                    socket.setSoTimeout(30000);
                    byte[] data;
                    try {
                        String url = audioUpload
                                ? store.saveUploadedAudio(in, len, headers.getOrDefault("x-sparkread-audio-extension", ""))
                                : store.saveUploadedPdfSource(in, len, headers.getOrDefault("x-sparkread-source-extension", ""));
                        data = ("{\"url\":" + JSONObject.quote(url) + "}").getBytes(StandardCharsets.UTF_8);
                    } catch (IOException ex) {
                        error(out, 400, ex.getMessage());
                        return;
                    }
                    writeHeaders(out, 200, "application/json; charset=utf-8", data.length, "");
                    out.write(data);
                    return;
                }
                // /proxy-ywd 用于 PDF OCR（base64 上传），/proxy-book 限制 8KB，其余代理保持 1MB 上限
                int maxBody = "/proxy-ywd".equals(path) ? 32 * 1024 * 1024 : (proxyBookReq ? 8192 : 1024 * 1024);
                if (len <= 0 || len > maxBody) {
                    error(out, 400, "请求超出大小限制");
                    return;
                }
                byte[] body = new byte[len];
                long bodyDeadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(60);
                for (int offset = 0; offset < len; ) {
                    int count = in.read(body, offset, len - offset);
                    if (count < 0 || System.nanoTime() > bodyDeadline) return;
                    offset += count;
                }
                if (proxyBookReq) {
                    socket.setSoTimeout(120000);
                    proxyBook(out, body);
                } else if ("/proxy-ywd".equals(path)) {
                    proxyYwdCloud(out, body);
                } else {
                    proxy(out, body, "/proxy-llm".equals(path));
                }
                return;
            }
            Matcher deepSeekDelete = DEEPSEEK_FILE.matcher(path);
            if ("DELETE".equals(method) && deepSeekDelete.matches()) {
                if (!validSession(headers)) {
                    error(out, 403, "应用会话已失效");
                    return;
                }
                proxyDeepSeekPdf(out, null, 0, "/files/" + deepSeekDelete.group(1), "");
                return;
            }
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                error(out, 405, "请求方法无效");
                return;
            }
            if (path.startsWith("/import-sources/")) {
                if (!validSession(headers)) {
                    error(out, 403, "应用会话已失效");
                    return;
                }
                File file = store.pdfSourceFile(path.substring("/import-sources/".length()));
                if (file == null) {
                    error(out, 404, "导入原文件不存在");
                    return;
                }
                try (InputStream input = new FileInputStream(file)) {
                    sendAsset(out, file.getName(), "HEAD".equals(method), headers.get("range"), file.length(), input);
                }
                return;
            }
            if ("/proxy-voice".equals(path)) {
                socket.setSoTimeout(12000);
                proxyVoice(out, rawQuery, "HEAD".equals(method), headers.get("range"));
                return;
            }
            if ("/proxy-audio".equals(path)) {
                socket.setSoTimeout(25000);
                proxyRemoteAudio(out, rawQuery, "HEAD".equals(method), headers.get("range"));
                return;
            }
            if ("/".equals(path)) path = "/index.html";
            if (!ASSET_PATH.matcher(path).matches() || path.contains("..")) {
                error(out, 404, "资源不存在");
                return;
            }
            serveAsset(out, path.substring(1), "HEAD".equals(method), headers.get("range"));
        } catch (IOException ignored) {
        } finally {
            clients.remove(client);
        }
    }

    private boolean validSession(Map<String, String> headers) {
        String origin = headers.get("origin");
        String auth = headers.getOrDefault("x-sparkread-session", "");
        return (origin == null || getOrigin().equals(origin))
                && MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8), auth.getBytes(StandardCharsets.UTF_8));
    }

    private void proxyDeepSeekPdf(OutputStream out, InputStream pdf, int length, String endpoint, String purpose) throws IOException {
        String key = store.secretFor("llm", DEEPSEEK_BASE);
        if (key.isEmpty()) {
            error(out, 403, "请先配置 DeepSeek API Key");
            return;
        }
        HttpURLConnection connection = null;
        byte[] response;
        int status;
        try {
            connection = (HttpURLConnection) new URL(DEEPSEEK_BASE + endpoint).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod(pdf == null ? "DELETE" : "POST");
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(pdf == null ? 7000 : 180000);
            connection.setRequestProperty("Authorization", "Bearer " + key);
            connection.setRequestProperty("Accept", "application/json");
            if (pdf != null) {
                String boundary = "sparkread-" + UUID.randomUUID();
                byte[] prefix = ("--" + boundary + "\r\nContent-Disposition: form-data; name=\"purpose\"\r\n\r\n" + purpose
                        + "\r\n--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"paper.pdf\"\r\n"
                        + "Content-Type: application/pdf\r\n\r\n").getBytes(StandardCharsets.UTF_8);
                byte[] suffix = ("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
                connection.setFixedLengthStreamingMode(prefix.length + length + suffix.length);
                try (OutputStream upstream = connection.getOutputStream()) {
                    upstream.write(prefix);
                    byte[] buffer = new byte[65536];
                    for (int remaining = length; remaining > 0; ) {
                        int count = pdf.read(buffer, 0, Math.min(remaining, buffer.length));
                        if (count < 0) throw new IOException("PDF 上传不完整");
                        upstream.write(buffer, 0, count);
                        remaining -= count;
                    }
                    upstream.write(suffix);
                }
            }
            status = connection.getResponseCode();
            try (InputStream body = status >= 400 ? connection.getErrorStream() : connection.getInputStream()) {
                response = body == null ? new byte[0] : readBounded(body, 8 * 1024 * 1024, 180);
            }
        } catch (IOException ex) {
            error(out, 502, "DeepSeek PDF 服务暂时不可用");
            return;
        } finally {
            if (connection != null) connection.disconnect();
        }
        writeHeaders(out, status, "application/json; charset=utf-8", response.length,
                "Content-Security-Policy: default-src 'none'; sandbox\r\n");
        out.write(response);
    }

    private void serveAsset(OutputStream out, String path, boolean head, String range) throws IOException {
        String imported = "imports/cet-practice/";
        if (path.startsWith(imported)) {
            File file = cetPractice.audio(path.substring(imported.length()));
            if (file == null) {
                error(out, 404, "音频未导入");
                return;
            }
            try (InputStream in = new FileInputStream(file)) {
                sendAsset(out, path, head, range, file.length(), in);
            }
            return;
        }
        String pdfImported = "imports/pdf/";
        if (path.startsWith(pdfImported)) {
            File file = store.importAudioFile(path.substring(pdfImported.length()));
            if (file == null) {
                error(out, 404, "音频未导入");
                return;
            }
            try (InputStream in = new FileInputStream(file)) {
                sendAsset(out, path, head, range, file.length(), in);
            }
            return;
        }
        if (otaUpdater != null) {
            File overlay = otaUpdater.resolveOverlayFile(path);
            if (overlay != null && overlay.isFile()) {
                try (InputStream in = new FileInputStream(overlay)) {
                    sendAsset(out, path, head, range, overlay.length(), in);
                }
                return;
            }
        }
        String asset = "www/" + path;
        AssetFileDescriptor descriptor;
        try {
            descriptor = assets.openFd(asset);
        } catch (IOException compressedOrMissing) {
            byte[] data;
            try (InputStream input = assets.open(asset)) {
                data = readBounded(input, 16 * 1024 * 1024, 10);
            } catch (IOException ex) {
                error(out, 404, "资源不存在");
                return;
            }
            sendAsset(out, path, head, range, data.length, new java.io.ByteArrayInputStream(data));
            return;
        }
        try (AssetFileDescriptor afd = descriptor; InputStream input = afd.createInputStream()) {
            sendAsset(out, path, head, range, afd.getLength(), input);
        }
    }

    private static void sendAsset(OutputStream out, String path, boolean head, String range, long size, InputStream input) throws IOException {
        long start = 0;
        long end = size - 1;
        int status = 200;
        String extra = "Accept-Ranges: bytes\r\n";
        if (range != null) {
            Matcher match = BYTE_RANGE.matcher(range.trim());
            try {
                if (!match.matches() || size <= 0) throw new IllegalArgumentException();
                if (match.group(1).isEmpty()) {
                    long suffix = Long.parseLong(match.group(2));
                    start = Math.max(0, size - suffix);
                } else {
                    start = Long.parseLong(match.group(1));
                    if (!match.group(2).isEmpty()) end = Math.min(end, Long.parseLong(match.group(2)));
                }
                if (start > end) throw new IllegalArgumentException();
            } catch (IllegalArgumentException ex) {
                writeHeaders(out, 416, "text/plain", 0, "Content-Range: bytes */" + size + "\r\n");
                return;
            }
            status = 206;
            extra += "Content-Range: bytes " + start + "-" + end + "/" + size + "\r\n";
        }
        long remaining = end - start + 1;
        writeHeaders(out, status, mime(path), remaining, extra + "Content-Security-Policy: " + CSP + "\r\n");
        if (head) return;
        while (start > 0) {
            long skipped = input.skip(start);
            if (skipped > 0) start -= skipped;
            else if (input.read() < 0) return;
            else start--;
        }
        byte[] buffer = new byte[16384];
        while (remaining > 0) {
            int count = input.read(buffer, 0, (int) Math.min(buffer.length, remaining));
            if (count < 0) return;
            out.write(buffer, 0, count);
            remaining -= count;
        }
    }

    private static URL validatePublicHttps(String url) throws Exception {
        PrivateStore.origin(url);
        URL parsed = new URL(url);
        for (InetAddress ip : InetAddress.getAllByName(parsed.getHost())) {
            byte[] address = ip.getAddress();
            boolean publicRange = address.length == 4
                    ? (address[0] & 255) > 0 && (address[0] & 255) < 224
                        && !((address[0] & 255) == 100 && (address[1] & 192) == 64)
                    : (address[0] & 224) == 32;
            if (!publicRange || ip.isAnyLocalAddress() || ip.isLoopbackAddress() || ip.isLinkLocalAddress()
                    || ip.isSiteLocalAddress() || ip.isMulticastAddress()) {
                throw new IOException("接口地址需要公开可达的 HTTPS 服务");
            }
        }
        return parsed;
    }

    private void proxy(OutputStream out, byte[] body, boolean llm) throws IOException {
        HttpURLConnection connection = null;
        try {
            JSONObject request = new JSONObject(new String(body, StandardCharsets.UTF_8));
            URL target = validatePublicHttps(request.getString("targetUrl"));
            String secret = store.secretFor(llm ? "llm" : request.optString("sourceId"), target.toString());
            if ((llm || request.optBoolean("requiresToken")) && secret.isEmpty()) {
                error(out, 401, "当前 HTTPS 来源没有已保存的凭据");
                return;
            }
            // Credentials are origin-bound. Redirects are returned as a failure instead of forwarded.
            connection = (HttpURLConnection) target.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod(llm ? "POST" : "GET");
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(llm ? 60000 : 12000);
            connection.setRequestProperty("Accept-Encoding", "identity");
            connection.setRequestProperty("Accept", llm ? "application/json" : "application/json, text/plain, application/javascript");
            if (!secret.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + secret);
            if (llm) {
                byte[] payload = request.getJSONObject("payload").toString().getBytes(StandardCharsets.UTF_8);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                connection.setFixedLengthStreamingMode(payload.length);
                try (OutputStream upstream = connection.getOutputStream()) { upstream.write(payload); }
            }
            int status = connection.getResponseCode();
            if (status >= 300 && status < 400) {
                error(out, 502, "接口返回重定向，请使用最终的 HTTPS 地址");
                return;
            }
            InputStream response = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            byte[] data;
            try (InputStream input = response) {
                data = input == null ? new byte[0] : readBounded(input, llm ? 2 * 1024 * 1024 : 10 * 1024 * 1024, 45);
            }
            // Never serve upstream bytes as an active document under the application origin.
            writeHeaders(out, status, "text/plain; charset=utf-8", data.length,
                    "Content-Security-Policy: default-src 'none'; sandbox\r\n");
            out.write(data);
        } catch (Exception ex) {
            error(out, 502, "接口不可用、响应超限，或地址不是公开 HTTPS 来源");
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static boolean isAllowedBookHost(URL url) {
        if (url == null || !"https".equalsIgnoreCase(url.getProtocol())) return false;
        String host = url.getHost();
        if (host == null) return false;
        String lower = host.toLowerCase(Locale.ROOT);
        return "api.github.com".equals(lower)
                || "raw.githubusercontent.com".equals(lower)
                || "objects.githubusercontent.com".equals(lower)
                || "release-assets.githubusercontent.com".equals(lower)
                || "github.com".equals(lower)
                || "gh-proxy.com".equals(lower)
                || "ghfast.top".equals(lower)
                || "gutenberg.pglaf.org".equals(lower)
                || "www.gutenberg.org".equals(lower)
                || "standardebooks.org".equals(lower);
    }

    private static String normalizeBookAccept(String raw) {
        if ("application/vnd.github.raw".equals(raw)
                || "application/vnd.github+json".equals(raw)
                || "application/epub+zip".equals(raw)
                || "application/json".equals(raw)
                || "text/html".equals(raw)
                || "text/plain".equals(raw)
                || "*/*".equals(raw)) {
            return raw;
        }
        return "*/*";
    }

    /** 流式转发开源书库与公版书籍资源（支持可控重定向与 60MB 上限，避免大 EPUB 内存溢出）。 */
    private void proxyBook(OutputStream out, byte[] body) throws IOException {
        final long maxBookBytes = 60L * 1024 * 1024;
        HttpURLConnection connection = null;
        // 响应头写出后就不能再写第二个 HTTP 响应（否则客户端收到 200 头 + 半截正文 + 一个 502）
        boolean headersSent = false;
        try {
            JSONObject req = new JSONObject(new String(body, StandardCharsets.UTF_8));
            String currentUrl = req.optString("url", "").trim();
            if (currentUrl.isEmpty()) {
                error(out, 400, "缺少书籍地址");
                return;
            }
            String accept = normalizeBookAccept(req.optString("accept", "*/*").trim());

            int status = 0;
            for (int hops = 0; hops <= 5; hops++) {
                URL parsed = validatePublicHttps(currentUrl);
                if (!isAllowedBookHost(parsed)) {
                    error(out, 403, "不允许访问该书源域名");
                    return;
                }
                if (connection != null) {
                    connection.disconnect();
                    connection = null;
                }
                connection = (HttpURLConnection) parsed.openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(90000);
                connection.setRequestProperty("Accept-Encoding", "identity");
                connection.setRequestProperty("Accept", accept);
                connection.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 SparkRead/1.8");

                status = connection.getResponseCode();
                if (status >= 300 && status < 400) {
                    if (hops == 5) {
                        error(out, 502, "书源重定向次数过多");
                        return;
                    }
                    String loc = connection.getHeaderField("Location");
                    if (loc == null || loc.trim().isEmpty()) {
                        error(out, 502, "书源重定向地址缺失");
                        return;
                    }
                    URL nextUrl = new URL(parsed, loc.trim());
                    currentUrl = nextUrl.toString();
                    continue;
                }
                break;
            }

            if (status >= 400) {
                byte[] errBytes;
                try (InputStream errStream = connection.getErrorStream()) {
                    errBytes = errStream == null ? new byte[0] : readBounded(errStream, 65536, 10);
                }
                String errText = new String(errBytes, StandardCharsets.UTF_8);
                if (status == 403 && errText.toLowerCase(Locale.ROOT).contains("rate limit")) {
                    error(out, 403, "GitHub 接口请求过于频繁，请稍后重试");
                    return;
                }
                if (status == 404) {
                    error(out, 404, "书源中未找到该文件");
                    return;
                }
                error(out, status, "书源返回错误 (" + status + ")");
                return;
            }

            if (status != 200) {
                error(out, 502, "书源响应异常 (" + status + ")");
                return;
            }

            long contentLength = connection.getContentLengthLong();
            if (contentLength > maxBookBytes) {
                error(out, 413, "书籍文件超过 60 MB 限制");
                return;
            }

            String upstreamCt = String.valueOf(connection.getContentType()).toLowerCase(Locale.ROOT);
            String safeMime = (upstreamCt.contains("json") || upstreamCt.contains("html") || upstreamCt.contains("text"))
                    ? "text/plain; charset=utf-8"
                    : "application/octet-stream";
            String secHeader = "Content-Security-Policy: default-src 'none'; sandbox\r\n";

            if (contentLength > 0) {
                writeHeaders(out, 200, safeMime, contentLength, secHeader);
            } else {
                String chunkedHead = "HTTP/1.1 200 OK\r\n"
                        + "Content-Type: " + safeMime + "\r\n"
                        + "X-Content-Type-Options: nosniff\r\n"
                        + "Cache-Control: no-store\r\n"
                        + secHeader
                        + "Connection: close\r\n\r\n";
                out.write(chunkedHead.getBytes(StandardCharsets.US_ASCII));
            }
            out.flush();
            // 头一旦发出去，后面再出错也只能断开连接，不能再写第二个 HTTP 响应
            //（同 proxyYwdCloud 的 sseStarted 处理）。
            headersSent = true;

            try (InputStream bodyStream = connection.getInputStream()) {
                if (bodyStream == null) return;
                byte[] buf = new byte[32768];
                long total = 0;
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(120);
                for (int count; (count = bodyStream.read(buf)) != -1; ) {
                    if (System.nanoTime() > deadline) throw new IOException("下载超时");
                    total += count;
                    if (total > maxBookBytes) throw new IOException("书籍体积超出限制");
                    out.write(buf, 0, count);
                }
                out.flush();
            }
        } catch (IOException ex) {
            if (!headersSent) {
                try { error(out, 502, ex.getMessage() != null ? ex.getMessage() : "书籍下载失败"); } catch (IOException ignored) {}
            }
        } catch (Exception ex) {
            if (!headersSent) {
                try { error(out, 502, "书源不可用或地址无效"); } catch (IOException ignored) {}
            }
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void proxyYwdCloud(OutputStream out, byte[] body) throws IOException {
        HttpURLConnection connection = null;
        boolean sseStarted = false;
        try {
            JSONObject req = new JSONObject(new String(body, StandardCharsets.UTF_8));
            String endpoint = req.optString("endpoint", "");
            boolean allowed = "/api/status".equals(endpoint)
                    || "/api/ai/lookup".equals(endpoint)
                    || "/api/ai/sentence".equals(endpoint)
                    || "/api/ai/coach".equals(endpoint)
                    || "/api/ai/coach/stream".equals(endpoint)
                    || "/api/ai/drill".equals(endpoint)
                    || "/api/ai/article".equals(endpoint)
                    || "/api/ai/tts".equals(endpoint)
                    || "/api/ai/image".equals(endpoint)
                    || "/api/import/ocr".equals(endpoint)
                    || "/api/import/review".equals(endpoint)
                    || "/api/license/activate".equals(endpoint)
                    || "/api/topup/submit".equals(endpoint)
                    || "/api/topup/my".equals(endpoint);
            if (!allowed) {
                error(out, 403, "不允许访问该云端接口");
                return;
            }
            boolean ocr = "/api/import/ocr".equals(endpoint);
            boolean isStream = "/api/ai/coach/stream".equals(endpoint);
            boolean aiLong = "/api/ai/coach".equals(endpoint)
                    || "/api/ai/drill".equals(endpoint)
                    || "/api/ai/article".equals(endpoint)
                    || "/api/ai/tts".equals(endpoint)
                    || "/api/ai/image".equals(endpoint);
            String reqMethod = "GET".equalsIgnoreCase(req.optString("method", "POST")) ? "GET" : "POST";
            String query = req.optString("query", "");
            if (!YWD_SAFE_QUERY.matcher(query).matches()) {
                error(out, 400, "查询参数无效");
                return;
            }
            String urlStr = YWD_CLOUD_BASE + endpoint + (query.isEmpty() ? "" : "?" + query);
            connection = (HttpURLConnection) new URL(urlStr).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod(reqMethod);
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(ocr ? 250000 : (isStream ? 180000 : (aiLong ? 95000 : 45000)));
            connection.setRequestProperty("Accept-Encoding", "identity");
            connection.setRequestProperty("Accept", isStream ? "text/event-stream" : "application/json");
            if ("POST".equals(reqMethod)) {
                JSONObject payloadObj = req.optJSONObject("payload");
                byte[] payload = (payloadObj == null ? "{}" : payloadObj.toString()).getBytes(StandardCharsets.UTF_8);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                connection.setFixedLengthStreamingMode(payload.length);
                try (OutputStream upstream = connection.getOutputStream()) { upstream.write(payload); }
            }
            int status = connection.getResponseCode();
            String upstreamCt = String.valueOf(connection.getContentType()).toLowerCase(Locale.ROOT);
            if (isStream && status == 200 && upstreamCt.contains("text/event-stream")) {
                String sseHead = "HTTP/1.1 200 OK\r\n"
                        + "Content-Type: text/event-stream; charset=utf-8\r\n"
                        + "Cache-Control: no-cache\r\n"
                        + "Connection: close\r\n"
                        + "Content-Security-Policy: default-src 'none'; sandbox\r\n\r\n";
                out.write(sseHead.getBytes(StandardCharsets.US_ASCII));
                out.flush();
                sseStarted = true;
                try (InputStream input = connection.getInputStream()) {
                    byte[] streamBuf = new byte[4096];
                    long totalBytes = 0;
                    for (int count; (count = input.read(streamBuf)) != -1; ) {
                        totalBytes += count;
                        if (totalBytes > 32L * 1024 * 1024) break;
                        out.write(streamBuf, 0, count);
                        out.flush();
                    }
                }
                return;
            }
            InputStream response = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            byte[] data;
            try (InputStream input = response) {
                data = input == null ? new byte[0] : readBounded(input, (ocr || aiLong) ? 8 * 1024 * 1024 : 2 * 1024 * 1024, ocr ? 250 : (aiLong ? 95 : 45));
            }
            writeHeaders(out, status, "application/json; charset=utf-8", data.length,
                    "Content-Security-Policy: default-src 'none'; sandbox\r\n");
            out.write(data);
        } catch (Exception ex) {
            if (sseStarted) {
                try {
                    String errFrame = "event: error\n"
                            + "data: {\"code\":\"PROXY_STREAM_BROKEN\",\"error\":\"连接意外中断，请重试\"}\n\n";
                    out.write(errFrame.getBytes(StandardCharsets.UTF_8));
                    out.flush();
                } catch (IOException ignored) {}
            } else {
                error(out, 502, "英味达云端服务暂时不可用，请检查网络后重试");
            }
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static byte[] readBounded(InputStream input, int max, int seconds) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[16384];
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds);
        for (int count; (count = input.read(buffer)) != -1; ) {
            if (out.size() + count > max || System.nanoTime() > deadline) throw new IOException("Response limit");
            out.write(buffer, 0, count);
        }
        return out.toByteArray();
    }

    private static String readLine(InputStream in, int cap, long deadline) throws IOException {
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        while (data.size() < cap && System.nanoTime() <= deadline) {
            int c = in.read();
            if (c < 0) throw new IOException("Incomplete request");
            if (c == '\n') return data.toString("US-ASCII").replace("\r", "");
            data.write(c);
        }
        throw new IOException("Header limit");
    }

    private static void error(OutputStream out, int status, String message) throws IOException {
        byte[] data = ("{\"error\":" + JSONObject.quote(message) + "}").getBytes(StandardCharsets.UTF_8);
        writeHeaders(out, status, "application/json; charset=utf-8", data.length, "");
        out.write(data);
    }

    private static void writeHeaders(OutputStream out, int status, String mime, long length, String extra) throws IOException {
        String header = "HTTP/1.1 " + status + " Response\r\nContent-Type: " + mime
                + "\r\nContent-Length: " + length + "\r\nX-Content-Type-Options: nosniff\r\n"
                + "Cache-Control: no-store\r\n" + extra + "Connection: close\r\n\r\n";
        out.write(header.getBytes(StandardCharsets.US_ASCII));
    }

    private static String mime(String path) {
        if (path.endsWith(".html")) return "text/html; charset=utf-8";
        if (path.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (path.endsWith(".css")) return "text/css; charset=utf-8";
        if (path.endsWith(".json")) return "application/json; charset=utf-8";
        if (path.endsWith(".mp3")) return "audio/mpeg";
        if (path.endsWith(".m4a")) return "audio/mp4";
        if (path.endsWith(".wav")) return "audio/wav";
        if (path.endsWith(".ogg")) return "audio/ogg";
        if (path.endsWith(".aac")) return "audio/aac";
        if (path.endsWith(".flac")) return "audio/flac";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".wasm")) return "application/wasm";
        if (path.endsWith(".gz")) return "application/gzip";
        return "application/octet-stream";
    }

    private void proxyVoice(OutputStream out, String rawQuery, boolean head, String range) throws IOException {
        Map<String, String> params = parseQueryParams(rawQuery);
        String authToken = params.getOrDefault("t", "");
        if (!MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8), authToken.getBytes(StandardCharsets.UTF_8))) {
            error(out, 403, "应用会话已失效");
            return;
        }
        String text = params.getOrDefault("text", "").replaceAll("\\s+", " ").trim();
        if (text.isEmpty()) {
            error(out, 400, "缺少发音文本");
            return;
        }
        if (text.length() > 360) text = text.substring(0, 360).trim();
        String rawAccent = params.getOrDefault("accent", "US").toUpperCase(Locale.ROOT);
        String accent = "UK".equals(rawAccent) ? "UK" : ("ZH".equals(rawAccent) ? "ZH" : "US");
        String rawKind = params.getOrDefault("kind", "").toLowerCase(Locale.ROOT);
        String kind;
        if ("word".equals(rawKind) || "sentence".equals(rawKind)) {
            kind = rawKind;
        } else {
            boolean hasChinese = containsChineseChars(text, 2);
            boolean multiWords = text.split("\\s+").length >= 4;
            boolean hasPunct = text.indexOf('?') >= 0 || text.indexOf('!') >= 0
                    || text.indexOf(',') >= 0 || text.indexOf(';') >= 0 || text.indexOf(':') >= 0;
            kind = (hasChinese || multiWords || hasPunct || text.length() > 28) ? "sentence" : "word";
        }
        if (containsChineseChars(text, 2)) accent = "ZH";

        String cacheKey = accent + ":" + kind + ":" + text.toLowerCase(Locale.ROOT);
        byte[] bytes = getCachedVoiceMemory(cacheKey);
        String provider = "memory";
        if (bytes == null) {
            Object newLock = new Object();
            Object lock = voiceInflight.putIfAbsent(cacheKey, newLock);
            if (lock == null) lock = newLock;
            try {
                synchronized (lock) {
                    bytes = getCachedVoiceMemory(cacheKey);
                    if (bytes != null) {
                        provider = "memory";
                    } else {
                        bytes = readVoiceDiskCache(cacheKey);
                        if (bytes != null) {
                            provider = "disk";
                            putCachedVoiceMemory(cacheKey, bytes);
                        } else {
                            VoiceResult fetched = fetchVoiceWithFailover(text, accent, kind);
                            if (fetched != null) {
                                bytes = fetched.data;
                                provider = fetched.provider;
                                putCachedVoiceMemory(cacheKey, bytes);
                                writeVoiceDiskCache(cacheKey, bytes);
                            }
                        }
                    }
                }
            } finally {
                voiceInflight.remove(cacheKey, lock);
            }
        }
        if (bytes == null || bytes.length == 0) {
            Log.w(TAG_VOICE, "failed all providers kind=" + kind + " accent=" + accent + " len=" + text.length());
            error(out, 502, "在线发音服务暂时不可用");
            return;
        }
        Log.i(TAG_VOICE, "served provider=" + provider + " kind=" + kind + " accent=" + accent + " bytes=" + bytes.length);
        sendAsset(out, "voice.mp3", head, range, bytes.length, new ByteArrayInputStream(bytes));
    }

    private static boolean isAllowedAudioHost(URL url) {
        if (url == null || !"https".equalsIgnoreCase(url.getProtocol())) return false;
        String host = url.getHost();
        if (host == null) return false;
        String lower = host.toLowerCase(Locale.ROOT);
        return "gh-proxy.com".equals(lower)
                || "ghfast.top".equals(lower)
                || "raw.githubusercontent.com".equals(lower)
                || "objects.githubusercontent.com".equals(lower)
                || "cdn.jsdelivr.net".equals(lower)
                || "gongyining0601.github.io".equals(lower);
    }

    /** 代理远程音频流（透传 Range 并纠正 GitHub Raw 的 application/octet-stream MIME，确保 WebView 可拖动跳转）。 */
    private void proxyRemoteAudio(OutputStream out, String rawQuery, boolean head, String range) throws IOException {
        Map<String, String> params = parseQueryParams(rawQuery);
        String authToken = params.getOrDefault("t", "");
        if (!MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8), authToken.getBytes(StandardCharsets.UTF_8))) {
            error(out, 403, "应用会话已失效");
            return;
        }
        String currentUrl = params.getOrDefault("url", "").trim();
        if (currentUrl.isEmpty()) {
            error(out, 400, "缺少音频地址");
            return;
        }

        String pathLower = currentUrl.toLowerCase(Locale.ROOT);
        int qIdx = pathLower.indexOf('?');
        if (qIdx >= 0) pathLower = pathLower.substring(0, qIdx);
        String audioMime = pathLower.endsWith(".m4a") ? "audio/mp4"
                : (pathLower.endsWith(".ogg") ? "audio/ogg"
                : (pathLower.endsWith(".wav") ? "audio/wav" : "audio/mpeg"));

        HttpURLConnection connection = null;
        boolean headersSent = false;
        try {
            int redirects = 0;
            while (true) {
                URL target = validatePublicHttps(currentUrl);
                if (!isAllowedAudioHost(target)) {
                    error(out, 403, "音频地址不在白名单来源内");
                    return;
                }
                connection = (HttpURLConnection) target.openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setRequestMethod(head ? "HEAD" : "GET");
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(25000);
                connection.setRequestProperty("User-Agent", "SparkRead/1.0");
                connection.setRequestProperty("Accept-Encoding", "identity");
                if (range != null && !range.trim().isEmpty()) {
                    connection.setRequestProperty("Range", range.trim());
                }
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    connection.disconnect();
                    connection = null;
                    if (location == null || location.trim().isEmpty() || ++redirects > 4) {
                        error(out, 502, "音频重定向次数过多");
                        return;
                    }
                    currentUrl = new URL(target, location.trim()).toString();
                    continue;
                }
                if (status >= 400) {
                    error(out, status, "音频源返回错误 HTTP " + status);
                    return;
                }
                long len = connection.getContentLengthLong();
                String contentRange = connection.getHeaderField("Content-Range");
                StringBuilder extra = new StringBuilder();
                extra.append("Accept-Ranges: bytes\r\n");
                if (contentRange != null && !contentRange.trim().isEmpty()) {
                    extra.append("Content-Range: ").append(contentRange.trim()).append("\r\n");
                }
                if (len >= 0) {
                    writeHeaders(out, status, audioMime, len, extra.toString());
                } else {
                    String hdr = "HTTP/1.1 " + status + " Response\r\nContent-Type: " + audioMime
                            + "\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\n"
                            + extra + "Connection: close\r\n\r\n";
                    out.write(hdr.getBytes(StandardCharsets.US_ASCII));
                }
                headersSent = true;
                if (head) return;
                try (InputStream in = connection.getInputStream()) {
                    byte[] buffer = new byte[16384];
                    int count;
                    while ((count = in.read(buffer)) >= 0) {
                        out.write(buffer, 0, count);
                    }
                }
                return;
            }
        } catch (Exception ex) {
            if (!headersSent) error(out, 502, "音频代理读取失败");
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static final class VoiceResult {
        final String provider;
        final byte[] data;
        VoiceResult(String provider, byte[] data) {
            this.provider = provider;
            this.data = data;
        }
    }

    private VoiceResult fetchVoiceWithFailover(String text, String accent, String kind) {
        try {
            String encoded = URLEncoder.encode(text, StandardCharsets.UTF_8.name());
            if ("ZH".equals(accent)) {
                byte[] baiduZh = fetchVoiceHttp("https://fanyi.baidu.com/gettts?lan=zh&text=" + encoded + "&spd=4&source=web");
                return baiduZh != null ? new VoiceResult("baidu", baiduZh) : null;
            }
            String baiduUrl = "https://fanyi.baidu.com/gettts?lan=" + ("UK".equals(accent) ? "uk" : "en")
                    + "&text=" + encoded + "&spd=3&source=web";
            String youdaoUrl = "https://dict.youdao.com/dictvoice?audio=" + encoded + "&type=" + ("UK".equals(accent) ? "1" : "2");
            if ("sentence".equals(kind)) {
                byte[] baidu = fetchVoiceHttp(baiduUrl);
                if (baidu != null) return new VoiceResult("baidu", baidu);
                byte[] youdao = fetchVoiceHttp(youdaoUrl);
                if (youdao != null) return new VoiceResult("youdao", youdao);
            } else {
                byte[] youdao = fetchVoiceHttp(youdaoUrl);
                if (youdao != null) return new VoiceResult("youdao", youdao);
                byte[] baidu = fetchVoiceHttp(baiduUrl);
                if (baidu != null) return new VoiceResult("baidu", baidu);
            }
        } catch (Exception ex) {
            Log.w(TAG_VOICE, "fetch error: " + ex.getClass().getSimpleName());
        }
        return null;
    }

    private static byte[] fetchVoiceHttp(String initialUrl) {
        String currentUrl = initialUrl;
        for (int hops = 0; hops < 3; hops++) {
            HttpURLConnection conn = null;
            try {
                URL parsed = new URL(currentUrl);
                if (!isAllowedVoiceHost(parsed)) return null;
                conn = (HttpURLConnection) parsed.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(4000);
                conn.setReadTimeout(4500);
                conn.setRequestProperty("Accept-Encoding", "identity");
                conn.setRequestProperty("Accept", "audio/mpeg, audio/*;q=0.9, */*;q=0.5");
                conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36");
                int status = conn.getResponseCode();
                if (status >= 300 && status < 400) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.isEmpty()) return null;
                    URL nextUrl = new URL(parsed, loc);
                    if (!isAllowedVoiceHost(nextUrl)) return null;
                    currentUrl = nextUrl.toString();
                    continue;
                }
                if (status != 200) return null;
                try (InputStream body = conn.getInputStream()) {
                    if (body == null) return null;
                    byte[] data = readBounded(body, VOICE_MAX_AUDIO_BYTES, 6);
                    return isValidAudioBytes(data) ? data : null;
                }
            } catch (Exception ex) {
                return null;
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        return null;
    }

    private static boolean isAllowedVoiceHost(URL url) {
        if (!"https".equalsIgnoreCase(url.getProtocol())) return false;
        String host = url.getHost();
        if (host == null) return false;
        String lower = host.toLowerCase(Locale.ROOT);
        return "dict.youdao.com".equals(lower)
                || "fanyi.baidu.com".equals(lower)
                || "tts.baidu.com".equals(lower);
    }

    private static boolean isValidAudioBytes(byte[] data) {
        if (data == null || data.length < 256 || data.length > VOICE_MAX_AUDIO_BYTES) return false;
        int b0 = data[0] & 0xFF;
        int b1 = data[1] & 0xFF;
        int b2 = data[2] & 0xFF;
        int b3 = data[3] & 0xFF;
        if (b0 == '<' || b0 == '{' || b0 == '[') return false;
        if (b0 == 'I' && b1 == 'D' && b2 == '3') return true;
        if (b0 == 0xFF && (b1 & 0xE0) == 0xE0) return true;
        if (b0 == 'O' && b1 == 'g' && b2 == 'g' && b3 == 'S') return true;
        if (b0 == 'R' && b1 == 'I' && b2 == 'F' && b3 == 'F') return true;
        return false;
    }

    private byte[] getCachedVoiceMemory(String cacheKey) {
        synchronized (voiceMemoryCache) {
            return voiceMemoryCache.get(cacheKey);
        }
    }

    private void putCachedVoiceMemory(String cacheKey, byte[] data) {
        if (!isValidAudioBytes(data)) return;
        synchronized (voiceMemoryCache) {
            byte[] previous = voiceMemoryCache.put(cacheKey, data);
            if (previous != null) voiceMemoryBytes -= previous.length;
            voiceMemoryBytes += data.length;
            Iterator<byte[]> oldest = voiceMemoryCache.values().iterator();
            while (voiceMemoryBytes > VOICE_MEMORY_MAX_BYTES || voiceMemoryCache.size() > VOICE_MEMORY_CACHE_MAX) {
                voiceMemoryBytes -= oldest.next().length;
                oldest.remove();
            }
        }
    }

    private File voiceCacheFile(String cacheKey) {
        if (voiceCacheDir == null) return null;
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(cacheKey.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2 + 4);
            for (byte b : digest) {
                hex.append(String.format(Locale.ROOT, "%02x", b & 0xFF));
            }
            hex.append(".mp3");
            return new File(voiceCacheDir, hex.toString());
        } catch (Exception ex) {
            return null;
        }
    }

    private byte[] readVoiceDiskCache(String cacheKey) {
        File file = voiceCacheFile(cacheKey);
        if (file == null || !file.isFile()) return null;
        long len = file.length();
        if (len < 256 || len > VOICE_MAX_AUDIO_BYTES) {
            file.delete();
            return null;
        }
        try (InputStream in = new FileInputStream(file)) {
            byte[] data = readBounded(in, VOICE_MAX_AUDIO_BYTES, 4);
            if (!isValidAudioBytes(data)) {
                file.delete();
                return null;
            }
            return data;
        } catch (IOException ex) {
            return null;
        }
    }

    private void writeVoiceDiskCache(String cacheKey, byte[] data) {
        File file = voiceCacheFile(cacheKey);
        if (file == null || !isValidAudioBytes(data)) return;
        File tmp = new File(voiceCacheDir, file.getName() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(data);
            fos.flush();
        } catch (IOException ex) {
            tmp.delete();
            return;
        }
        if (!tmp.renameTo(file)) {
            tmp.delete();
            return;
        }
        pruneVoiceDiskCache();
    }

    private void pruneVoiceDiskCache() {
        if (voiceCacheDir == null) return;
        File[] files = voiceCacheDir.listFiles((dir, name) -> name.endsWith(".mp3"));
        if (files == null || files.length == 0) return;
        long total = 0;
        for (File f : files) total += f.length();
        if (files.length <= VOICE_DISK_MAX_FILES && total <= VOICE_DISK_MAX_BYTES) return;
        Arrays.sort(files, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
        int count = files.length;
        for (File f : files) {
            if (count <= VOICE_DISK_MAX_FILES && total <= VOICE_DISK_MAX_BYTES) break;
            long sz = f.length();
            if (f.delete()) {
                total -= sz;
                count--;
            }
        }
    }

    private static Map<String, String> parseQueryParams(String rawQuery) {
        Map<String, String> out = new HashMap<>();
        if (rawQuery == null || rawQuery.isEmpty()) return out;
        for (String pair : rawQuery.split("&")) {
            if (pair.isEmpty()) continue;
            int eq = pair.indexOf('=');
            String kRaw = eq >= 0 ? pair.substring(0, eq) : pair;
            String vRaw = eq >= 0 ? pair.substring(eq + 1) : "";
            try {
                String k = URLDecoder.decode(kRaw, StandardCharsets.UTF_8.name());
                String v = URLDecoder.decode(vRaw, StandardCharsets.UTF_8.name());
                out.put(k, v);
            } catch (Exception ignored) {}
        }
        return out;
    }

    private static boolean containsChineseChars(String text, int threshold) {
        int count = 0;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c >= '\u4E00' && c <= '\u9FFF') {
                count++;
                if (count >= threshold) return true;
            }
        }
        return false;
    }
}

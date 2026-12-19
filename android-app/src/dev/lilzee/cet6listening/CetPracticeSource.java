package dev.lilzee.cet6listening;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/** Reads a user-supplied official CET Practice release as data. The desktop runtime is never used. */
final class CetPracticeSource {
    private static final long DATABASE_LIMIT = 240L * 1024 * 1024;
    private static final long ARCHIVE_LIMIT = 1100L * 1024 * 1024;
    private static final long AUDIO_LIMIT = 60L * 1024 * 1024;
    private final Context context;
    private final File root;
    private final File database;
    private final File archive;
    private final File audioDirectory;
    private Map<String, String> audioEntries;

    CetPracticeSource(Context context) {
        this.context = context.getApplicationContext();
        root = new File(context.getFilesDir(), "cet-practice");
        database = new File(root, "seed.db");
        archive = new File(root, "source-with-audio.zip");
        audioDirectory = new File(root, "audio");
    }

    private SQLiteDatabase open(File file) {
        return SQLiteDatabase.openDatabase(file.getAbsolutePath(), null,
                SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.NO_LOCALIZED_COLLATORS);
    }

    synchronized void install(Uri uri) throws Exception {
        if (!root.isDirectory() && !root.mkdirs()) throw new IOException("题源存储不可用");
        File stage = File.createTempFile("release-", ".tmp", root);
        File dbStage = File.createTempFile("seed-", ".tmp", root);
        try (InputStream content = context.getContentResolver().openInputStream(uri)) {
            if (content == null) throw new IOException("无法读取所选文件");
            try (BufferedInputStream in = new BufferedInputStream(content)) {
                in.mark(16);
                int first = in.read();
                int second = in.read();
                in.reset();
                Map<String, String> index = new HashMap<>();
                if (first == 'P' && second == 'K') {
                    copy(in, stage, ARCHIVE_LIMIT);
                    try (ZipFile zip = new ZipFile(stage)) {
                        ZipEntry seed = null;
                        for (Enumeration<? extends ZipEntry> entries = zip.entries(); entries.hasMoreElements(); ) {
                            ZipEntry entry = entries.nextElement();
                            String name = entry.getName();
                            if (!entry.isDirectory() && (name.equals("seed/cet6.db") || name.endsWith("/seed/cet6.db"))) seed = entry;
                        }
                        if (seed == null) throw new IOException("发布包内没有 seed/cet6.db");
                        try (InputStream data = zip.getInputStream(seed)) { copy(data, dbStage, DATABASE_LIMIT); }
                        index = indexAudio(zip);
                    }
                } else {
                    copy(in, dbStage, DATABASE_LIMIT);
                }
                try (SQLiteDatabase db = open(dbStage);
                     Cursor tables = db.rawQuery("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('papers','questions','section_materials','kaoyan_canonical')", null);
                     Cursor count = db.rawQuery("SELECT COUNT(*) FROM papers", null)) {
                    if (!tables.moveToFirst() || tables.getInt(0) != 4 || !count.moveToFirst()
                            || count.getInt(0) < 1 || count.getInt(0) > 500) throw new IOException("没有识别到 v1.5 题库结构");
                    catalogRows(db, index);
                }
                if (index.isEmpty()) Files.deleteIfExists(archive.toPath());
                else Files.move(stage.toPath(), archive.toPath(), StandardCopyOption.REPLACE_EXISTING);
                Files.move(dbStage.toPath(), database.toPath(), StandardCopyOption.REPLACE_EXISTING);
                audioEntries = index;
                // 安装完成后整目录清除音频缓存：可被引用的文件名永远由当前 archive.lastModified() 生成，
                // 旧后缀文件已不可能被任何引用路径命中，新后缀文件尚未抽取，删除不会误伤在用数据
                File[] stale = audioDirectory.listFiles();
                if (stale != null) {
                    for (File f : stale) {
                        try { f.delete(); } catch (Exception ignored) { }
                    }
                }
            }
        } finally {
            Files.deleteIfExists(stage.toPath());
            Files.deleteIfExists(dbStage.toPath());
        }
    }

    private static void copy(InputStream input, File file, long limit) throws IOException {
        try (FileOutputStream out = new FileOutputStream(file)) {
            byte[] buf = new byte[32768];
            long total = 0;
            for (int n; (n = input.read(buf)) >= 0; ) {
                total += n;
                if (total > limit) throw new IOException("文件超过支持的大小");
                out.write(buf, 0, n);
            }
        }
    }

    private static Map<String, String> indexAudio(ZipFile zip) {
        Map<String, String> index = new HashMap<>();
        for (Enumeration<? extends ZipEntry> entries = zip.entries(); entries.hasMoreElements(); ) {
            ZipEntry e = entries.nextElement();
            String name = e.getName();
            String lower = name.toLowerCase(Locale.ROOT);
            if (e.isDirectory() || !(lower.endsWith(".m4a") || lower.endsWith(".mp3"))
                    || e.getSize() <= 0 || e.getSize() > AUDIO_LIMIT) continue;
            int marker = lower.lastIndexOf("/resources/");
            String key = marker >= 0 ? name.substring(marker + "/resources/".length()) : name;
            if (key.startsWith("resources/")) key = key.substring("resources/".length());
            index.put(key, name);
        }
        return index;
    }

    private Map<String, String> audioIndex() throws IOException {
        if (audioEntries != null) return audioEntries;
        if (!archive.isFile()) return audioEntries = new HashMap<>();
        try (ZipFile zip = new ZipFile(archive)) { return audioEntries = indexAudio(zip); }
    }

    private static final String PAPER_COLUMNS = "p.id,p.paper_key,p.year,p.month,p.set_no,p.exam_type,p.audio_path,"
            + "p.has_listening,p.has_cloze,p.has_matching,p.has_reading1,p.has_reading2,k.category";
    private static final String PAPER_QUERY = " FROM papers p LEFT JOIN kaoyan_canonical k ON k.paper_id=p.id";

    private static JSONArray catalogRows(SQLiteDatabase db, Map<String, String> audio) throws Exception {
        JSONArray rows = new JSONArray();
        try (Cursor cursor = db.rawQuery("SELECT " + PAPER_COLUMNS + PAPER_QUERY
                + " ORDER BY p.year DESC,p.month DESC,p.set_no ASC LIMIT 501", null)) {
            while (cursor.moveToNext()) {
                JSONObject row = row(cursor);
                row.put("audioAvailable", audio.containsKey(row.optString("audio_path")));
                rows.put(row);
            }
        }
        return rows;
    }

    synchronized String catalog() {
        if (!database.isFile()) return "[]";
        try (SQLiteDatabase db = open(database)) {
            return catalogRows(db, audioIndex()).toString();
        } catch (Exception ex) { return "[]"; }
    }

    synchronized String readPaper(String key) {
        if (key == null || !key.matches("[a-zA-Z0-9_-]{1,80}") || !database.isFile()) return "";
        try (SQLiteDatabase db = open(database);
             Cursor cursor = db.rawQuery("SELECT " + PAPER_COLUMNS + PAPER_QUERY + " WHERE p.paper_key=?", new String[]{key})) {
            if (!cursor.moveToFirst()) return "";
            JSONObject paper = row(cursor);
            String id = Integer.toString(paper.getInt("id"));
            JSONArray items = new JSONArray();
            try (Cursor questions = db.rawQuery("SELECT uid,section,q_no,q_index,qtype,group_key,stem,options_json,answer,analysis_text,status"
                    + " FROM questions WHERE paper_id=? AND section NOT IN ('writing','translation') ORDER BY section_order,q_index LIMIT 150",
                    new String[]{id})) {
                while (questions.moveToNext()) items.put(row(questions));
            }
            JSONArray materials = new JSONArray();
            try (Cursor blocks = db.rawQuery("SELECT section,group_key,directions,content_json,translation_json"
                    + " FROM section_materials WHERE paper_id=? AND section NOT IN ('writing','translation') ORDER BY id LIMIT 40",
                    new String[]{id})) {
                while (blocks.moveToNext()) materials.put(row(blocks));
            }
            paper.put("questions", items).put("materials", materials).put("audioUrl", extractAudio(paper.optString("audio_path"), key));
            return paper.toString();
        } catch (Exception ex) { return ""; }
    }

    private static JSONObject row(Cursor row) throws Exception {
        JSONObject result = new JSONObject();
        for (int i = 0; i < row.getColumnCount(); i++) {
            if (row.isNull(i)) continue;
            if (row.getType(i) == Cursor.FIELD_TYPE_INTEGER) result.put(row.getColumnName(i), row.getLong(i));
            else result.put(row.getColumnName(i), row.getString(i));
        }
        return result;
    }

    private String extractAudio(String path, String key) throws IOException {
        String entry = audioIndex().get(path);
        if (entry == null) return "";
        if (!audioDirectory.isDirectory() && !audioDirectory.mkdirs()) return "";
        String ext = entry.toLowerCase(Locale.ROOT).endsWith(".mp3") ? ".mp3" : ".m4a";
        String name = key + "-" + archive.lastModified() + ext;
        File file = new File(audioDirectory, name);
        if (!file.isFile()) {
            File temp = File.createTempFile("audio-", ".tmp", audioDirectory);
            try (ZipFile zip = new ZipFile(archive); InputStream in = zip.getInputStream(zip.getEntry(entry))) {
                copy(in, temp, AUDIO_LIMIT);
                Files.move(temp.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING);
            } finally { Files.deleteIfExists(temp.toPath()); }
        }
        return "imports/cet-practice/" + name;
    }

    File audio(String name) {
        if (!name.matches("[a-zA-Z0-9_-]+\\.(m4a|mp3)")) return null;
        File file = new File(audioDirectory, name);
        return file.isFile() ? file : null;
    }
}

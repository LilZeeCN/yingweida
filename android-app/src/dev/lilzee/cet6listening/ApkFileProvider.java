package dev.lilzee.cet6listening;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.util.regex.Pattern;

/** 只读 FileProvider：仅用于把已校验的更新 APK 共享给系统安装器。 */
public final class ApkFileProvider extends ContentProvider {
    private static final Pattern SAFE_APK_NAME = Pattern.compile("[A-Za-z0-9._-]+\\.apk");

    static Uri uriForApk(Context context, String fileName) {
        return new Uri.Builder()
                .scheme("content")
                .authority(context.getPackageName() + ".apkprovider")
                .appendPath("apk")
                .appendPath(fileName)
                .build();
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    private File resolveApkFile(Uri uri) throws FileNotFoundException {
        Context ctx = getContext();
        if (ctx == null || uri == null) throw new FileNotFoundException("Invalid context or uri");
        java.util.List<String> segments = uri.getPathSegments();
        if (segments == null || segments.size() != 2 || !"apk".equals(segments.get(0))) {
            throw new FileNotFoundException("Unsupported URI path");
        }
        String name = segments.get(1);
        if (name == null || !SAFE_APK_NAME.matcher(name).matches() || name.contains("..")) {
            throw new FileNotFoundException("Invalid APK filename");
        }
        File dir = new File(ctx.getCacheDir(), "apk-updates");
        File file = new File(dir, name);
        try {
            String dirCanon = dir.getCanonicalPath() + File.separator;
            String fileCanon = file.getCanonicalPath();
            if (!fileCanon.startsWith(dirCanon) || !file.isFile()) {
                throw new FileNotFoundException("APK file not found");
            }
        } catch (FileNotFoundException fnf) {
            throw fnf;
        } catch (Exception ex) {
            throw new FileNotFoundException("Path resolution error");
        }
        return file;
    }

    @Override
    public String getType(Uri uri) {
        return "application/vnd.android.package-archive";
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (mode == null || !"r".equals(mode)) {
            throw new SecurityException("Read-only provider");
        }
        File file = resolveApkFile(uri);
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        File file;
        try {
            file = resolveApkFile(uri);
        } catch (FileNotFoundException ex) {
            return null;
        }
        String[] cols = projection != null && projection.length > 0
                ? projection
                : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(cols, 1);
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) row[i] = file.getName();
            else if (OpenableColumns.SIZE.equals(cols[i])) row[i] = file.length();
        }
        cursor.addRow(row);
        return cursor;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException("Read-only");
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("Read-only");
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("Read-only");
    }
}

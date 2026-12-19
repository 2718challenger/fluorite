package app.fluorite.notes;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Set;

/**
 * 앱 업데이트 – GitHub Releases 의 새 APK 를 내려받아 Android 설치 화면을 연다.
 *
 * Android 는 사용자 확인 없이 앱을 바꿀 수 없다 (Play 스토어 밖의 앱).
 * 그래서 처음 한 번 "이 출처의 앱 설치 허용"을 켜고, 업데이트마다 설치 화면의 "업데이트" 를 한 번 누른다.
 * 내려받은 APK 는 패키지 이름 · 버전 · 서명을 지금 앱과 견주어, 설치가 실패할 파일(다른 서명)은 미리 알린다.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    // 이 저장소의 릴리스 파일만 받는다
    private static final String RELEASE_PREFIX = "https://github.com/2718challenger/fluorite/releases/download/";
    private volatile boolean busy = false;

    private File updatesDir() {
        File d = new File(getContext().getCacheDir(), "updates");   // res/xml/file_paths.xml 의 cache-path 로 설치 화면에 건넨다
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private boolean canInstall() {
        if (Build.VERSION.SDK_INT < 26) return true;               // Android 7 이하는 설정의 "알 수 없는 출처" 하나로 정한다
        return getContext().getPackageManager().canRequestPackageInstalls();
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo pi) {
        return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
    }

    @SuppressWarnings("deprecation")
    private static int signFlags() {
        return Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    }

    // 서명 인증서들의 SHA-256 (읽지 못하면 빈 집합)
    @SuppressWarnings("deprecation")
    private static Set<String> signers(PackageInfo pi) {
        Set<String> out = new HashSet<>();
        Signature[] sigs = null;
        if (Build.VERSION.SDK_INT >= 28 && pi.signingInfo != null) {
            sigs = pi.signingInfo.hasMultipleSigners() ? pi.signingInfo.getApkContentsSigners() : pi.signingInfo.getSigningCertificateHistory();
        } else {
            sigs = pi.signatures;
        }
        if (sigs == null) return out;
        try {
            for (Signature s : sigs) {
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                byte[] h = md.digest(s.toByteArray());
                StringBuilder sb = new StringBuilder();
                for (byte b : h) sb.append(String.format("%02x", b));
                out.add(sb.toString());
            }
        } catch (Exception e) {
            out.clear();
        }
        return out;
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("canInstall", canInstall());
        r.put("sdk", Build.VERSION.SDK_INT);
        try {
            PackageInfo me = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            r.put("versionName", me.versionName);
            r.put("versionCode", versionCode(me));
        } catch (Exception e) {
            // 그대로
        }
        call.resolve(r);
    }

    /** url 의 APK 를 캐시의 updates/name 에 받고(이미 있으면 그대로) 지금 앱과 견준다. 받는 동안 "progress" {percent} */
    @PluginMethod
    public void download(final PluginCall call) {
        final String url = call.getString("url");
        final String name = call.getString("name", "Fluorite-update.apk");
        if (url == null || !url.startsWith(RELEASE_PREFIX)) {
            call.reject("이 주소에서는 받지 않습니다: " + url, "URL");
            return;
        }
        if (name == null || !name.matches("[A-Za-z0-9._-]+\\.apk")) {
            call.reject("파일 이름이 올바르지 않습니다", "NAME");
            return;
        }
        if (busy) {
            call.reject("이미 내려받는 중입니다", "BUSY");
            return;
        }
        busy = true;
        new Thread(new Runnable() {
            @Override
            public void run() {
                File dir = updatesDir();
                File out = new File(dir, name);
                File part = new File(dir, name + ".part");
                HttpURLConnection con = null;
                try {
                    // 다른 버전의 파일은 지운다
                    File[] old = dir.listFiles();
                    if (old != null) for (File f : old) if (!f.getName().equals(name)) f.delete();
                    if (!out.exists() || out.length() == 0) {
                        String u = url;
                        int hops = 0;
                        while (true) {
                            con = (HttpURLConnection) new URL(u).openConnection();
                            con.setInstanceFollowRedirects(false);
                            con.setConnectTimeout(15000);
                            con.setReadTimeout(30000);
                            con.setRequestProperty("User-Agent", "Fluorite-Android");
                            int code = con.getResponseCode();
                            if (code >= 300 && code < 400) {                  // github.com → 파일 저장소로 넘겨준다
                                String loc = con.getHeaderField("Location");
                                con.disconnect();
                                con = null;
                                if (loc == null || !loc.startsWith("https://") || ++hops > 5) throw new IOException("넘겨주는 주소가 올바르지 않습니다");
                                u = loc;
                                continue;
                            }
                            if (code != 200) throw new IOException("HTTP " + code);
                            break;
                        }
                        long total = con.getContentLengthLong();
                        InputStream in = new BufferedInputStream(con.getInputStream());
                        OutputStream os = new FileOutputStream(part);
                        try {
                            byte[] buf = new byte[64 * 1024];
                            long got = 0;
                            int n, last = -1;
                            while ((n = in.read(buf)) > 0) {
                                os.write(buf, 0, n);
                                got += n;
                                if (total > 0) {
                                    int pct = (int) (got * 100 / total);
                                    if (pct != last) {
                                        last = pct;
                                        JSObject p = new JSObject();
                                        p.put("percent", pct);
                                        notifyListeners("progress", p);
                                    }
                                }
                            }
                        } finally {
                            try { os.close(); } catch (IOException e) { /* 그대로 */ }
                            try { in.close(); } catch (IOException e) { /* 그대로 */ }
                        }
                        if (total > 0 && part.length() != total) throw new IOException("끝까지 받지 못했습니다 (" + part.length() + "/" + total + ")");
                        if (!part.renameTo(out)) throw new IOException("받은 파일을 옮기지 못했습니다");
                    }
                    call.resolve(inspect(out));
                } catch (Exception e) {
                    part.delete();
                    call.reject("새 버전을 내려받지 못했습니다: " + e.getMessage(), "DOWNLOAD");
                } finally {
                    if (con != null) con.disconnect();
                    busy = false;
                }
            }
        }).start();
    }

    // 받은 APK 를 지금 앱과 견준다: 같은 앱인지, 더 새 버전인지, 같은 키로 서명했는지
    private JSObject inspect(File f) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        String pkg = getContext().getPackageName();
        PackageInfo apk = pm.getPackageArchiveInfo(f.getAbsolutePath(), signFlags());
        if (apk == null) {
            f.delete();
            throw new IOException("APK 파일을 읽지 못했습니다");
        }
        if (!pkg.equals(apk.packageName)) {
            f.delete();
            throw new IOException("다른 앱의 파일입니다 (" + apk.packageName + ")");
        }
        PackageInfo me = pm.getPackageInfo(pkg, signFlags());
        Set<String> a = signers(apk), b = signers(me);
        boolean known = !a.isEmpty() && !b.isEmpty();
        boolean same = false;
        for (String s : a) if (b.contains(s)) same = true;
        JSObject r = new JSObject();
        r.put("path", f.getAbsolutePath());
        r.put("versionName", apk.versionName);
        r.put("versionCode", versionCode(apk));
        r.put("newer", versionCode(apk) > versionCode(me));
        r.put("signerKnown", known);
        r.put("sameSigner", same);
        return r;
    }

    /** 받아 둔 APK 로 Android 설치 화면을 연다. 설치 허용이 꺼져 있으면 그 설정 화면을 연다 → {needsPermission: true} */
    @PluginMethod
    public void install(PluginCall call) {
        String path = call.getString("path");
        File f = path == null ? null : new File(path);
        try {
            if (f == null || !f.exists() || !f.getCanonicalFile().getParentFile().equals(updatesDir().getCanonicalFile())) {
                call.reject("설치할 파일이 없습니다. 다시 내려받으세요.", "MISSING");
                return;
            }
        } catch (IOException e) {
            call.reject("설치할 파일을 확인하지 못했습니다: " + e.getMessage(), "MISSING");
            return;
        }
        if (!canInstall()) {
            try {
                Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(i);
            } catch (Exception e) {
                // 설정 화면이 없는 기기 – 안내만 한다
            }
            JSObject r = new JSObject();
            r.put("needsPermission", true);
            call.resolve(r);
            return;
        }
        try {
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(i);
            JSObject r = new JSObject();
            r.put("started", true);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("설치 화면을 열지 못했습니다: " + e.getMessage(), "INSTALL");
        }
    }

    /** 받아 둔 APK 를 지운다 (설치를 마쳤거나 최신일 때) */
    @PluginMethod
    public void clear(PluginCall call) {
        File[] old = updatesDir().listFiles();
        int n = 0;
        if (old != null) for (File f : old) if (f.delete()) n++;
        JSObject r = new JSObject();
        r.put("removed", n);
        call.resolve(r);
    }
}

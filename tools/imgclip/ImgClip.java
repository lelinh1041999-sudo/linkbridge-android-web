import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.ContentUris;
import android.content.Context;
import android.content.ContextWrapper;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Looper;
import android.provider.MediaStore;
import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class ImgClip {
  private static final String SHELL_PKG = "com.android.shell";

  private static final class ShellContext extends ContextWrapper {
    ShellContext(Context base) {
      super(base);
    }

    @Override
    public String getPackageName() {
      return SHELL_PKG;
    }

    @Override
    public String getOpPackageName() {
      return SHELL_PKG;
    }

    @Override
    public Context getApplicationContext() {
      return this;
    }

    @Override
    public Object getSystemService(String name) {
      Object svc = super.getSystemService(name);
      if (svc != null && ("clipboard".equals(name) || "semclipboard".equals(name) || "activity".equals(name))) {
        try {
          Field f = svc.getClass().getDeclaredField("mContext");
          f.setAccessible(true);
          f.set(svc, this);
        } catch (Throwable ignored) {}
      }
      return svc;
    }
  }

  private static Context createShellContext() throws Exception {
    if (Looper.getMainLooper() == null) {
      Looper.prepareMainLooper();
    }
    Class<?> atClass = Class.forName("android.app.ActivityThread");
    Constructor<?> atCtor = atClass.getDeclaredConstructor();
    atCtor.setAccessible(true);
    Object activityThread = atCtor.newInstance();

    Field sCur = atClass.getDeclaredField("sCurrentActivityThread");
    sCur.setAccessible(true);
    sCur.set(null, activityThread);

    Field mSys = atClass.getDeclaredField("mSystemThread");
    mSys.setAccessible(true);
    mSys.setBoolean(activityThread, true);

    if (Build.VERSION.SDK_INT >= 31) {
      try {
        Class<?> ccClass = Class.forName("android.app.ConfigurationController");
        Class<?> atiClass = Class.forName("android.app.ActivityThreadInternal");
        Constructor<?> ccCtor = ccClass.getDeclaredConstructor(atiClass);
        ccCtor.setAccessible(true);
        Object cc = ccCtor.newInstance(activityThread);
        Field mCc = atClass.getDeclaredField("mConfigurationController");
        mCc.setAccessible(true);
        mCc.set(activityThread, cc);
      } catch (Throwable ignored) {}
    }

    try {
      Class<?> appBindDataClass = Class.forName("android.app.ActivityThread$AppBindData");
      Constructor<?> ctor = appBindDataClass.getDeclaredConstructor();
      ctor.setAccessible(true);
      Object bindData = ctor.newInstance();
      ApplicationInfo appInfo = new ApplicationInfo();
      appInfo.packageName = SHELL_PKG;
      Field appInfoField = appBindDataClass.getDeclaredField("appInfo");
      appInfoField.setAccessible(true);
      appInfoField.set(bindData, appInfo);
      Field mBound = atClass.getDeclaredField("mBoundApplication");
      mBound.setAccessible(true);
      mBound.set(activityThread, bindData);
    } catch (Throwable ignored) {}

    Method getSysCtx = atClass.getDeclaredMethod("getSystemContext");
    getSysCtx.setAccessible(true);
    Context base = (Context) getSysCtx.invoke(activityThread);
    return new ShellContext(base);
  }

  public static void main(String[] args) {
    if (args.length < 1 || args[0] == null || args[0].isEmpty()) {
      System.err.println("Usage: ImgClip <imagePath> [mimeType]");
      System.exit(2);
      return;
    }

    String path = args[0];
    String mime = (args.length >= 2 && args[1] != null && !args[1].isEmpty()) ? args[1] : "image/png";

    File file = new File(path);
    if (!file.isFile()) {
      System.err.println("ERR file not found: " + path);
      System.exit(3);
      return;
    }

    try {
      Context ctx = createShellContext();
      String canonical = file.getCanonicalPath();
      String abs = file.getAbsolutePath();

      Uri uri = scanAndQueryViaContentCli(canonical);
      if (uri == null && !abs.equals(canonical)) {
        uri = scanAndQueryViaContentCli(abs);
      }
      if (uri == null) {
        System.err.println("ERR MediaStore returned null uri for: " + canonical);
        System.exit(4);
        return;
      }

      ClipData clip = new ClipData(
          new ClipDescription("LinhBridge", new String[] { mime }),
          new ClipData.Item(uri));

      ClipboardManager cm = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
      if (cm == null) {
        System.err.println("ERR ClipboardManager is null");
        System.exit(5);
        return;
      }
      cm.setPrimaryClip(clip);
      System.out.println("OK " + uri.toString());
      System.exit(0);
    } catch (Throwable t) {
      t.printStackTrace(System.err);
      System.exit(1);
    }
  }

  private static Uri scanAndQueryViaContentCli(String path) {
    try {
      String q = path.replace("'", "");
      String cmd =
          "out=$(content query --uri content://media/external/images/media --projection _id --where \"_data='" + q + "'\" 2>/dev/null); " +
          "case \"$out\" in *_id=*) echo \"$out\"; exit 0 ;; esac; " +
          "am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d 'file://" + q + "' >/dev/null 2>&1; " +
          "for i in 1 2 3 4 5 6 7 8; do " +
          "  out=$(content query --uri content://media/external/images/media --projection _id --where \"_data='" + q + "'\" 2>/dev/null); " +
          "  case \"$out\" in *_id=*) echo \"$out\"; exit 0 ;; esac; " +
          "  sleep 0.2; " +
          "done";
      Process p = new ProcessBuilder("sh", "-c", cmd).redirectErrorStream(true).start();
      StringBuilder sb = new StringBuilder();
      try (BufferedReader br = new BufferedReader(new InputStreamReader(p.getInputStream()))) {
        String line;
        while ((line = br.readLine()) != null) sb.append(line).append('\n');
      }
      p.waitFor(5, TimeUnit.SECONDS);
      Matcher m = Pattern.compile("_id=(\\d+)").matcher(sb.toString());
      if (m.find()) {
        long id = Long.parseLong(m.group(1));
        return ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id);
      }
    } catch (Throwable ignored) {}
    return null;
  }
}

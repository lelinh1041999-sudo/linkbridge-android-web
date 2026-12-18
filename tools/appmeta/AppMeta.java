import android.content.Context;
import android.content.ContextWrapper;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.Looper;
import java.io.File;
import java.io.FileOutputStream;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.HashSet;
import java.util.List;

public class AppMeta {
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

  private static Bitmap trimPaddedSolidSquare(Bitmap bmp, int sizePx) {
    if (bmp == null || bmp.getWidth() != sizePx || bmp.getHeight() != sizePx) {
      return bmp;
    }
    Bitmap work = bmp;
    if (bmp.getConfig() != Bitmap.Config.ARGB_8888) {
      work = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
      Canvas c = new Canvas(work);
      c.drawBitmap(bmp, 0, 0, null);
    }
    int[] pixels = new int[sizePx * sizePx];
    work.getPixels(pixels, 0, sizePx, 0, 0, sizePx, sizePx);

    int minX = sizePx, maxX = -1, minY = sizePx, maxY = -1, opaqueCount = 0;
    for (int y = 0; y < sizePx; y++) {
      int rowOffset = y * sizePx;
      for (int x = 0; x < sizePx; x++) {
        int alpha = (pixels[rowOffset + x] >>> 24) & 0xff;
        if (alpha > 200) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          opaqueCount++;
        }
      }
    }

    if (opaqueCount == 0) {
      if (work != bmp) work.recycle();
      return bmp;
    }

    int bw = maxX - minX + 1;
    int bh = maxY - minY + 1;
    int maxPad = Math.max(Math.max(minX, sizePx - 1 - maxX), Math.max(minY, sizePx - 1 - maxY));
    float aspect = (float) bw / bh;
    float fill = (float) opaqueCount / (bw * bh);

    if (maxPad >= 2 && maxPad <= (sizePx / 6) && aspect >= 0.9f && aspect <= 1.1f && fill >= 0.93f) {
      Bitmap cropped = Bitmap.createBitmap(work, minX, minY, bw, bh);
      if (work != bmp) work.recycle();
      Bitmap scaled = Bitmap.createScaledBitmap(cropped, sizePx, sizePx, true);
      if (cropped != scaled) cropped.recycle();
      return scaled;
    }

    if (work != bmp) work.recycle();
    return bmp;
  }

  private static Bitmap renderRawIcon(Drawable drawable, int sizePx) {
    if (drawable instanceof BitmapDrawable) {
      Bitmap src = ((BitmapDrawable) drawable).getBitmap();
      if (src != null && !src.isRecycled()) {
        Bitmap sized = (src.getWidth() == sizePx && src.getHeight() == sizePx)
            ? src
            : Bitmap.createScaledBitmap(src, sizePx, sizePx, true);
        return trimPaddedSolidSquare(sized, sizePx);
      }
    }
    Bitmap out = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
    Canvas canvas = new Canvas(out);
    drawable.setBounds(0, 0, sizePx, sizePx);
    drawable.draw(canvas);
    return trimPaddedSolidSquare(out, sizePx);
  }

  private static Bitmap loadThemeParkIcon(String pkg, int sizePx) {
    try {
      File f = new File("/data/overlays/themepark/icons/" + pkg + ".png");
      if (f.isFile() && f.canRead() && f.length() > 128) {
        Bitmap src = BitmapFactory.decodeFile(f.getAbsolutePath());
        if (src != null) {
          if (src.getWidth() == sizePx && src.getHeight() == sizePx) {
            return src;
          }
          Bitmap scaled = Bitmap.createScaledBitmap(src, sizePx, sizePx, true);
          if (scaled != src) src.recycle();
          return scaled;
        }
      }
    } catch (Throwable ignored) {}
    return null;
  }

  public static void main(String[] args) {
    if (args.length == 0) {
      System.err.println("Usage: AppMeta --list | <outDir> <sizePx> <pkg1> [pkg2 ...]");
      System.exit(2);
      return;
    }

    PackageManager pm;
    try {
      Context ctx = createShellContext();
      pm = ctx.getPackageManager();
    } catch (Throwable t) {
      System.err.println("ERR context " + t.getMessage());
      System.exit(4);
      return;
    }

    if ("--list".equals(args[0])) {
      try {
        Intent q = new Intent(Intent.ACTION_MAIN, null);
        q.addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> list = pm.queryIntentActivities(q, PackageManager.MATCH_DISABLED_UNTIL_USED_COMPONENTS);
        HashSet<String> seen = new HashSet<String>();
        for (ResolveInfo ri : list) {
          if (ri == null || ri.activityInfo == null) continue;
          String pkg = ri.activityInfo.packageName;
          if (pkg == null || pkg.isEmpty() || !seen.add(pkg)) continue;
          CharSequence cs = null;
          try { cs = ri.loadLabel(pm); } catch (Throwable ignored) {}
          if (cs == null || cs.length() == 0) {
            try { cs = pm.getApplicationLabel(ri.activityInfo.applicationInfo); } catch (Throwable ignored) {}
          }
          String lbl = cs != null ? cs.toString().replace('\t', ' ').replace('\r', ' ').replace('\n', ' ').trim() : pkg;
          if (lbl.isEmpty()) lbl = pkg;
          boolean isSys = (ri.activityInfo.applicationInfo.flags & (ApplicationInfo.FLAG_SYSTEM | ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) != 0;
          System.out.println("APP\t" + pkg + "\t" + lbl + "\t" + (isSys ? "1" : "0"));
        }
      } catch (Throwable t) {
        System.err.println("ERR list " + t.getMessage());
        System.exit(5);
      }
      return;
    }

    if ("--webapk-url".equals(args[0]) && args.length >= 2) {
      try {
        ApplicationInfo ai = pm.getApplicationInfo(args[1], PackageManager.GET_META_DATA);
        if (ai != null && ai.metaData != null) {
          String url = ai.metaData.getString("org.chromium.webapk.shell_apk.startUrl");
          if (url == null || url.isEmpty()) url = ai.metaData.getString("org.chromium.webapk.shell_apk.loggedIntentUrl");
          if (url == null || url.isEmpty()) url = ai.metaData.getString("org.chromium.webapk.shell_apk.scope");
          if (url == null || url.isEmpty()) {
            for (String k : ai.metaData.keySet()) {
              if (k != null && k.toLowerCase().contains("starturl")) {
                Object v = ai.metaData.get(k);
                if (v != null && v.toString().startsWith("http")) {
                  url = v.toString();
                  break;
                }
              }
            }
          }
          if (url != null && !url.isEmpty()) {
            System.out.println(url.trim());
          }
        }
      } catch (Throwable ignored) {}
      return;
    }

    if (args.length < 3) {
      System.err.println("Usage: AppMeta <outDir> <sizePx> <pkg1> [pkg2 ...]");
      System.exit(2);
      return;
    }

    File outDir = new File(args[0]);
    if (!outDir.exists() && !outDir.mkdirs()) {
      System.err.println("ERR mkdir " + outDir.getAbsolutePath());
      System.exit(3);
      return;
    }

    int sizePx = 128;
    try {
      sizePx = Math.max(48, Math.min(256, Integer.parseInt(args[1])));
    } catch (Throwable ignored) {}

    for (int i = 2; i < args.length; i++) {
      String pkg = args[i];
      if (pkg == null || pkg.isEmpty() || pkg.contains("/") || pkg.contains("..")) {
        continue;
      }
      try {
        Bitmap bmp = loadThemeParkIcon(pkg, sizePx);
        if (bmp == null) {
          Drawable icon = null;
          try {
            Intent launch = pm.getLaunchIntentForPackage(pkg);
            if (launch != null) {
              ResolveInfo ri = pm.resolveActivity(launch, 0);
              if (ri != null) {
                icon = ri.loadIcon(pm);
              }
            }
          } catch (Throwable ignored) {}
          if (icon == null) {
            icon = pm.getApplicationIcon(pkg);
          }
          if (icon == null) {
            System.out.println("ERR " + pkg + " null_drawable");
            continue;
          }
          bmp = renderRawIcon(icon, sizePx);
        }
        File outFile = new File(outDir, pkg + ".png");
        FileOutputStream fos = new FileOutputStream(outFile);
        try {
          bmp.compress(Bitmap.CompressFormat.PNG, 100, fos);
          fos.flush();
        } finally {
          fos.close();
        }
        System.out.println("OK " + pkg + " " + outFile.length());
      } catch (Throwable t) {
        System.out.println("ERR " + pkg + " " + t.getClass().getSimpleName() + ":" + t.getMessage());
      }
    }
  }
}

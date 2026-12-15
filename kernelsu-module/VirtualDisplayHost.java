import android.content.Context;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.ImageReader;
import android.os.Looper;
import android.view.Surface;

import java.lang.reflect.Constructor;
import java.lang.reflect.Method;

/**
 * Creates a headless, off-screen VirtualDisplay backed by an ImageReader surface,
 * prints DISPLAY_ID=<id> to stdout, and holds it open for up to <timeoutSec> seconds
 * (or until killed). Used by sync.sh to launch GSRTC SplashActivity off-screen so it
 * never steals focus, wakes the screen, or interrupts the user on Display 0.
 */
public class VirtualDisplayHost {
    private static final int FLAG_PUBLIC = 1 << 0;
    private static final int FLAG_OWN_CONTENT_ONLY = 1 << 3;
    private static final int FLAG_SUPPORTS_TOUCH = 1 << 6;
    private static final int FLAG_TRUSTED = 1 << 10;
    private static final int FLAG_OWN_DISPLAY_GROUP = 1 << 11;
    private static final int FLAG_ALWAYS_UNLOCKED = 1 << 12;
    private static final int FLAG_STEAL_TOP_FOCUS_DISABLED = 1 << 16;

    public static void main(String[] args) {
        int timeoutSec = 25;
        if (args.length > 0) {
            try { timeoutSec = Integer.parseInt(args[0]); } catch (Exception ignored) {}
        }

        try {
            Looper.prepareMainLooper();

            // Obtain a system Context via ActivityThread.systemMain()
            Class<?> atClass = Class.forName("android.app.ActivityThread");
            Method systemMain = atClass.getMethod("systemMain");
            Object at = systemMain.invoke(null);
            Method getSystemContext = atClass.getMethod("getSystemContext");
            Context ctx = (Context) getSystemContext.invoke(at);

            int width = 720;
            int height = 1280;
            int density = 320;
            int baseFlags = FLAG_PUBLIC | FLAG_OWN_CONTENT_ONLY | FLAG_SUPPORTS_TOUCH | FLAG_TRUSTED;

            ImageReader reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
            Surface surface = reader.getSurface();

            DisplayManager dm = (DisplayManager) ctx.getSystemService(Context.DISPLAY_SERVICE);
            VirtualDisplay vd = null;

            // Prefer OWN_DISPLAY_GROUP | ALWAYS_UNLOCKED | STEAL_TOP_FOCUS_DISABLED so the
            // virtual display stays active even when Display 0 is asleep/locked and never steals focus.
            int[] flagCandidates = new int[] {
                baseFlags | FLAG_OWN_DISPLAY_GROUP | FLAG_ALWAYS_UNLOCKED | FLAG_STEAL_TOP_FOCUS_DISABLED,
                baseFlags | FLAG_ALWAYS_UNLOCKED | FLAG_STEAL_TOP_FOCUS_DISABLED,
                baseFlags | FLAG_STEAL_TOP_FOCUS_DISABLED,
                baseFlags,
                FLAG_PUBLIC | FLAG_OWN_CONTENT_ONLY
            };
            for (int candidate : flagCandidates) {
                try {
                    vd = dm.createVirtualDisplay("st-tracker-bg", width, height, density, surface, candidate);
                    if (vd != null && vd.getDisplay() != null) break;
                } catch (Throwable t) {
                    System.err.println("createVirtualDisplay(0x" + Integer.toHexString(candidate) + ") failed: " + t);
                }
            }

            if (vd == null || vd.getDisplay() == null) {
                System.err.println("Failed to create VirtualDisplay");
                System.exit(1);
            }

            int displayId = vd.getDisplay().getDisplayId();
            System.out.println("DISPLAY_ID=" + displayId);
            System.out.flush();

            final VirtualDisplay finalVd = vd;
            final ImageReader finalReader = reader;
            Runtime.getRuntime().addShutdownHook(new Thread(() -> {
                try { finalVd.release(); } catch (Throwable ignored) {}
                try { finalReader.close(); } catch (Throwable ignored) {}
            }));

            Thread.sleep(timeoutSec * 1000L);
            try { vd.release(); } catch (Throwable ignored) {}
            try { reader.close(); } catch (Throwable ignored) {}
            System.exit(0);
        } catch (Throwable t) {
            t.printStackTrace(System.err);
            System.exit(2);
        }
    }
}

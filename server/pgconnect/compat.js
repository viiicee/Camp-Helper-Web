// Desktop adapters for the Android utilities used by this PGConnect build.
// All authentication, framing and response handling stay in the supplied client.
export const sources = {
  'android.text.TextUtils': `
    public static boolean isEmpty(CharSequence s) { return s == null || s.length() == 0; }
    public static boolean equals(CharSequence a, CharSequence b) {
        return a == b || (a != null && b != null && a.toString().contentEquals(b));
    }`,
  'android.os.Looper': `
    private static final Looper MAIN = new Looper();
    final java.util.concurrent.ScheduledThreadPoolExecutor queue =
        new java.util.concurrent.ScheduledThreadPoolExecutor(1, r -> {
            Thread t = new Thread(r);
            t.setDaemon(true);
            return t;
        });
    public static Looper getMainLooper() { return MAIN; }`,
  'android.os.HandlerThread': `
    private final Looper loop = new Looper();
    public HandlerThread(String name) {}
    public void start() { loop.queue.prestartCoreThread(); }
    public Looper getLooper() { return loop; }
    public int getThreadId() { return loop.queue.getPoolSize(); }
    public boolean isAlive() { return !loop.queue.isShutdown(); }
    public boolean isInterrupted() { return loop.queue.isShutdown(); }
    public boolean quit() { loop.queue.shutdownNow(); return true; }`,
  'android.os.Handler': `
    private final Looper loop;
    private final java.util.Map<Runnable, java.util.List<java.util.concurrent.Future<?>>> tasks = new java.util.HashMap<>();
    public Handler(Looper loop) { this.loop = loop; }
    public boolean post(Runnable r) { return postDelayed(r, 0); }
    public synchronized boolean postDelayed(Runnable r, long ms) {
        if (loop.queue.isShutdown()) return false;
        tasks.computeIfAbsent(r, k -> new java.util.ArrayList<>())
            .add(loop.queue.schedule(r, ms, java.util.concurrent.TimeUnit.MILLISECONDS));
        return true;
    }
    public synchronized void removeCallbacks(Runnable r) {
        var pending = tasks.remove(r);
        if (pending != null) pending.forEach(f -> f.cancel(false));
    }`,
  // Single request per process. There are no Android connectivity broadcasts.
  'android.content.BroadcastReceiver': '',
  'android.content.Intent': `
    public String getAction() { return null; }
    public boolean getBooleanExtra(String key, boolean fallback) { return fallback; }`,
  'android.content.IntentFilter': 'public void addAction(String action) {}',
  'android.content.Context': `
    public Context getApplicationContext() { return this; }
    public Intent registerReceiver(BroadcastReceiver r, IntentFilter f) { return null; }`,
  'com.tencent.gamehelper.utils.ContextHolder': `
    public static android.content.Context getApplicationContext() { return new android.content.Context(); }`,
  'com.tencent.gamehelper.base.foundationutil.ActivityUtil': 'public static boolean isForeground = false;',
  'com.tencent.gamehelper.base.foundationutil.Callback': 'void callback(Object... args);',
  'com.tencent.gamehelper.base.foundationutil.thread.MainLooper': `
    public static void runOnUiThread(Runnable r) {
        new android.os.Handler(android.os.Looper.getMainLooper()).post(r);
    }`,
  'com.tencent.gamehelper.config.ServerConfig': `
    public static String getHeartbeatHost() { return "formal.tcp.gp.qq.com"; }
    public static int getHeartbeatPort() { return 0x251f; }`,
  'com.tencent.gamehelper.global.ConfigManager': `
    private static final ConfigManager INSTANCE = new ConfigManager();
    private String id, token;
    public static ConfigManager getInstance() { return INSTANCE; }
    public void setAccount(String id, String token) { this.id = id; this.token = token; }
    public String getStringConfig(String key) {
        return switch (key) { case "user_id" -> id; case "token" -> token; default -> ""; };
    }`,
  // Never forward SDK debug strings or analytics.
  'android.util.Log': `
    public static int d(String tag, String text) { return 0; }
    public static int e(String tag, String text) { return 0; }
    public static int i(String tag, String text) { return 0; }`,
  'com.tencent.tlog.a': `
    public static void b(String tag, String text, Object... args) {}
    public static void d(String tag, String text) {}`,
  'com.tencent.g4p.monitor.b': `
    public static void n(String name, String msg, long value) {}
    public static void o(String name, String msg, long value) {}`
}

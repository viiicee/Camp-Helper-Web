import com.tencent.connect.PGLongConnectionHelper;
import com.tencent.connect.PGSimpleAccess;
import com.tencent.gamehelper.global.ConfigManager;
import com.tencent.pgconnect.access.ChannelStateReceiver.State;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

public final class Loot {
    private static final int MAIN_PAGE = 0x17d4;

    static String read(JSONObject input) throws Exception {
        var client = PGLongConnectionHelper.getInstance();
        var bridge = new com.tencent.c.b.a();
        if (input == null) {
            if (bridge.canConnect()) throw new IllegalStateException();
            Class.forName("com.tencent.connect.pg.outbound.PacketEncodeHandler");
            Class.forName("com.tencent.connect.pg.inbound.PacketDecodeHandler");
            new Request();
            return "ready";
        }
        String account = input.getString("userId"), token = input.getString("token");
        long role = Long.parseLong(input.getString("roleId"));
        int season = input.getInt("seasonID");
        if (account.isBlank() || token.isBlank() || role <= 0 || season < 0) return "invalid";
        ConfigManager.getInstance().setAccount(account, token);
        client.setCommonParamCallback(args -> {
            var extra = (JSONObject)args[0];
            extra.put("gameId", "20004");
            extra.put("cGameId", "20004");
            extra.put("cCurrentGameId", "20004");
        });
        client.initialize(bridge);
        try {
            var login = new CompletableFuture<State>();
            client.registerStateReceiverListener(state -> {
                if (state == State.AuthorizeFailed || state == State.ConnectFailed ||
                    state == State.AuthorizeSuccess) login.complete(state);
            });
            // Registration is posted to the main loop. Wait until the listener is installed.
            var registered = new CountDownLatch(1);
            new android.os.Handler(android.os.Looper.getMainLooper()).post(registered::countDown);
            if (!registered.await(1, TimeUnit.SECONDS)) return "error";
            client.open(account, token);
            State state = login.get(10, TimeUnit.SECONDS);
            if (state == State.ConnectFailed) return "connection";
            if (state != State.AuthorizeSuccess || !client.isAuthorize()) return "authorization";
            var request = new Request();
            request.sendMessage(new JSONObject().put("appRoleID", role).put("seasonID", season).toString());
            try {
                return request.result.get(8, TimeUnit.SECONDS);
            } catch (TimeoutException e) {
                return "response-timeout";
            }
        } finally {
            client.close();
        }
    }

    static final class Request extends PGSimpleAccess {
        final CompletableFuture<String> result = new CompletableFuture<>();
        Request() { super(MAIN_PAGE); }
        public void onRecvMsg(int code, String message, JSONObject response) {
            boolean ok = code == 0 && response.optJSONArray("dataList") != null;
            result.complete(ok ? "received" : "unavailable");
        }
    }

    public static void main(String[] args) {
        PrintStream output = System.out;
        System.setOut(new PrintStream(OutputStream.nullOutputStream()));
        System.setErr(System.out);
        String status;
        try {
            status = read(args.length == 1 && args[0].equals("--check") ? null :
                new JSONObject(new String(System.in.readAllBytes(), StandardCharsets.UTF_8)));
        } catch (TimeoutException e) {
            status = "timeout";
        } catch (Throwable e) {
            status = "error";
        }
        output.println(status);
        System.exit(0);
    }
}

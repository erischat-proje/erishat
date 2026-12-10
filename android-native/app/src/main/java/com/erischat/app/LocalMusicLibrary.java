package com.erischat.app;

import android.Manifest;
import android.app.Activity;
import android.content.ContentUris;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.webkit.WebView;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONException;

import java.util.Arrays;
import java.util.HashSet;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BooleanSupplier;

final class LocalMusicLibrary {

    static final int REQUEST_PERMISSION = 9007;

    private static final String BRIDGE =
        "LidyaLocalMusic";

    private static final int PAGE_SIZE = 100;
    private static final int MAX_TRACKS = 5000;

    private final Activity activity;
    private final WebView webView;
    private final BooleanSupplier allowed;
    private final LocalMusicPlayer player;

    private final ExecutorService worker =
        Executors.newSingleThreadExecutor();

    private final Map<String, Uri> handles =
        new HashMap<>();

    private int generation;
    private boolean busy;
    private boolean closed;
    private boolean permissionPending;

    LocalMusicLibrary(
        Activity activity,
        WebView webView,
        BooleanSupplier allowed
    ) {
        this.activity = activity;
        this.webView = webView;
        this.allowed = allowed;

        this.player = new LocalMusicPlayer(
            activity,
            () -> !closed &&
                allowed.getAsBoolean() &&
                hasPermission()
        );
    }

    void install() {
        if (!WebViewFeature.isFeatureSupported(
            WebViewFeature.WEB_MESSAGE_LISTENER
        )) return;

        WebViewCompat.addWebMessageListener(
            webView,
            BRIDGE,
            new HashSet<>(Arrays.asList(
                "https://www.lidyachat.com",
                "https://lidyachat.com"
            )),
            (view, message, origin,
             isMainFrame, reply) -> {

                if (closed ||
                    view != webView ||
                    !isMainFrame ||
                    !trustedOrigin(origin) ||
                    !allowed.getAsBoolean())
                    return;

                try {
                    String raw = message.getData();

                    if (raw == null ||
                        raw.length() > 2048)
                        return;

                    JSONObject request =
                        new JSONObject(raw);

                    String id =
                        request.optString("id");

                    if (!id.matches(
                        "[A-Za-z0-9_-]{1,64}"
                    )) return;

                    switch (
                        request.optString("action")
                    ) {
                        case "status":
                            send(reply, id,
                                hasPermission()
                                ? "granted"
                                : "permission_required");
                            break;

                        case "permission":
                            requestPermission(
                                reply, id
                            );
                            break;

                        case "list":
                            list(
                                reply,
                                id,
                                request.optInt(
                                    "offset", 0
                                )
                            );
                            break;


                        case "read_track":
                            readTrack(
                                request,reply,id
                            );
                            break;

                        case "play":
                        case "pause":
                        case "resume":
                        case "stop":
                        case "seek":
                        case "volume":
                        case "player_state":
                            playback(
                                request,
                                reply,id
                            );
                            break;

                        case "clear":
                            invalidate();
                            send(reply,id,"cleared");
                            break;

                        default:
                            send(reply,id,
                                "invalid_action");
                    }

                } catch (
                    JSONException |
                    RuntimeException ignored
                ) {}
            }
        );
    }

    private static boolean trustedOrigin(Uri uri) {
        return uri != null &&
            "https".equals(uri.getScheme()) &&
            uri.getUserInfo() == null &&
            (uri.getPort() == -1 ||
             uri.getPort() == 443) &&
            ("www.lidyachat.com".equals(
                uri.getHost()
             ) ||
             "lidyachat.com".equals(
                uri.getHost()
             ));
    }

    private String permission() {
        return Build.VERSION.SDK_INT >= 33
            ? Manifest.permission.READ_MEDIA_AUDIO
            : Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    private boolean hasPermission() {
        return activity.checkSelfPermission(
            permission()
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private void requestPermission(
        JavaScriptReplyProxy reply, String id
    ) {
        if (hasPermission()) {
            send(reply,id,"granted");
            return;
        }

        if (permissionPending) {
            send(reply,id,"permission_pending");
            return;
        }

        permissionPending = true;

        send(reply,id,"permission_requested");

        try {
            activity.requestPermissions(
                new String[]{permission()},
                REQUEST_PERMISSION
            );
        } catch (RuntimeException error) {
            permissionPending = false;
        }
    }

    void permissionResult() {
        permissionPending = false;

        if (!hasPermission())
            invalidate();
    }

    private static void put(
        JSONObject object,
        String key,
        Object value
    ) {
        try {
            object.put(key,value);
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    private JSONObject response(
        String id,String status
    ) {
        JSONObject result = new JSONObject();

        put(result,"id",id);
        put(result,"status",status);

        return result;
    }

    private void send(
        JavaScriptReplyProxy reply,
        String id,
        String status
    ) {
        deliver(reply,response(id,status));
    }

    private void deliver(
        JavaScriptReplyProxy reply,
        JSONObject result
    ) {
        if (closed ||
            !allowed.getAsBoolean()) return;

        try {
            reply.postMessage(result.toString());
        } catch (RuntimeException ignored) {}
    }

    private static String safeText(
        String text,
        int max
    ) {
        if (text == null ||
            "<unknown>".equals(text))
            return "";

        return text.length() <= max
            ? text
            : text.substring(0,max);
    }

    private void list(
        JavaScriptReplyProxy reply,
        String id,
        int offset
    ) {
        if (!hasPermission()) {
            invalidate();
            send(reply,id,"permission_required");
            return;
        }

        if (offset < 0 ||
            offset >= MAX_TRACKS ||
            offset % PAGE_SIZE != 0) {
            send(reply,id,"invalid_offset");
            return;
        }

        if (busy) {
            send(reply,id,"busy");
            return;
        }

        if (offset == 0)
            invalidate();

        final int stamp = generation;

        busy = true;

        worker.execute(() -> {
            JSONObject result =
                response(id,"ok");

            JSONArray tracks = new JSONArray();

            Map<String,Uri> found =
                new HashMap<>();

            boolean more = false;

            try {
                Uri collection =
                    MediaStore.Audio.Media
                        .EXTERNAL_CONTENT_URI;

                String[] columns = {
                    MediaStore.Audio.Media._ID,
                    MediaStore.Audio.Media.TITLE,
                    MediaStore.Audio.Media.ARTIST,
                    MediaStore.Audio.Media.DURATION,
                    MediaStore.Audio.Media.MIME_TYPE,
                    MediaStore.Audio.Media.SIZE
                };

                try (Cursor cursor =
                    activity.getContentResolver()
                        .query(
                            collection,
                            columns,
                            MediaStore.Audio.Media
                                .IS_MUSIC + " != 0",
                            null,
                            MediaStore.Audio.Media
                                .TITLE + " ASC, " +
                            MediaStore.Audio.Media
                                ._ID + " ASC"
                        )
                ) {
                    if (cursor == null)
                        throw new IllegalStateException(
                            "media_unavailable"
                        );

                    cursor.moveToPosition(offset - 1);

                    while (
                        tracks.length() < PAGE_SIZE &&
                        cursor.moveToNext()
                    ) {
                        long mediaId =
                            cursor.getLong(0);

                        String handle =
                            UUID.randomUUID().toString();

                        Uri uri =
                            ContentUris.withAppendedId(
                                collection,mediaId
                            );

                        JSONObject row =
                            new JSONObject();

                        put(row,"id",handle);

                        put(row,"title",
                            safeText(
                                cursor.getString(1),
                                256
                            )
                        );

                        put(row,"artist",
                            safeText(
                                cursor.getString(2),
                                256
                            )
                        );

                        put(row,"duration_ms",
                            Math.max(
                                0,cursor.getLong(3)
                            )
                        );

                        put(row,"mime",
                            safeText(
                                cursor.getString(4),
                                80
                            )
                        );

                        put(row,"size",
                            Math.max(
                                0,cursor.getLong(5)
                            )
                        );

                        tracks.put(row);
                        found.put(handle,uri);
                    }

                    more =
                        offset + PAGE_SIZE <
                            MAX_TRACKS &&
                        !cursor.isLast() &&
                        !cursor.isAfterLast();
                }

                put(result,"tracks",tracks);
                put(result,"has_more",more);
                put(result,"next_offset",
                    offset + PAGE_SIZE);

            } catch (RuntimeException error) {
                found.clear();

                result = response(
                    id,"scan_failed"
                );
            }

            final JSONObject output = result;

            activity.runOnUiThread(() -> {
                busy = false;

                if (closed ||
                    stamp != generation ||
                    !allowed.getAsBoolean() ||
                    !hasPermission()) return;

                if (
                    handles.size()+found.size()
                    <= MAX_TRACKS
                ) {
                    handles.putAll(found);
                    deliver(reply,output);
                } else {
                    invalidate();
                    send(reply,id,"scan_limit");
                }
            });
        });
    }


    private static final int MAX_FILE =
        8 * 1024 * 1024;

    private static final int CHUNK =
        128 * 1024;

    private void readTrack(
        JSONObject request,
        JavaScriptReplyProxy reply,
        String id
    ) {
        if (!hasPermission()) {
            invalidate();
            send(reply,id,"permission_required");
            return;
        }

        Uri uri = handles.get(
            request.optString("track_id")
        );

        long offset = request.optLong(
            "offset",-1
        );

        if (uri == null ||
            offset < 0 ||
            offset > MAX_FILE) {

            send(reply,id,"invalid_track");
            return;
        }

        if (busy) {
            send(reply,id,"busy");
            return;
        }

        busy = true;
        final int stamp = generation;

        worker.execute(() -> {

            JSONObject result =
                response(id,"ok");

            try (java.io.InputStream input =
                activity.getContentResolver()
                    .openInputStream(uri)
            ) {
                if (input == null)
                    throw new java.io.IOException();

                long remaining = offset;

                while (remaining > 0) {
                    long skipped =
                        input.skip(remaining);

                    if (skipped <= 0) {
                        if (input.read() == -1)
                            throw new java.io.IOException();

                        skipped = 1;
                    }

                    remaining -= skipped;
                }

                int capacity = (int)Math.min(
                    CHUNK,MAX_FILE-offset
                );

                byte[] bytes = new byte[capacity];

                int count = 0;

                while (count < capacity) {
                    int n = input.read(
                        bytes,count,capacity-count
                    );

                    if (n <= 0) break;

                    count += n;
                }

                boolean eof = count < capacity;

                if (offset+count == MAX_FILE) {
                    if (input.read() != -1)
                        throw new IllegalArgumentException();

                    eof = true;
                }

                put(result,"data",
                    android.util.Base64.encodeToString(
                        bytes,0,count,
                        android.util.Base64.NO_WRAP
                    )
                );

                put(result,"next_offset",
                    offset+count);

                put(result,"eof",eof);

            } catch (IllegalArgumentException error) {
                result=response(id,"file_too_large");

            } catch (
                java.io.IOException |
                RuntimeException error
            ) {
                result=response(id,"read_failed");
            }

            final JSONObject output = result;

            activity.runOnUiThread(() -> {
                busy=false;

                if (closed ||
                    stamp != generation ||
                    !hasPermission() ||
                    !allowed.getAsBoolean())
                    return;

                deliver(reply,output);
            });
        });
    }

    private void playback(
        JSONObject request,
        JavaScriptReplyProxy reply,
        String id
    ) {
        if (!hasPermission()) {
            invalidate();

            send(
                reply,id,
                "permission_required"
            );

            return;
        }

        String action =
            request.optString("action");

        switch (action) {

            case "play":
                String track =
                    request.optString("track_id");

                Uri uri = handles.get(track);

                if (uri == null) {
                    send(
                        reply,id,
                        "unknown_track"
                    );
                    return;
                }

                player.play(track,uri);
                break;

            case "pause":
                player.pause();
                break;

            case "resume":
                player.resume();
                break;

            case "stop":
                player.stop();
                break;

            case "seek":
                long position =
                    request.optLong(
                        "position_ms",-1
                    );

                if (position < 0) {
                    send(
                        reply,id,
                        "invalid_position"
                    );
                    return;
                }

                player.seek(position);
                break;

            case "volume":
                int level =
                    request.optInt(
                        "volume",-1
                    );

                if (level < 0 || level > 100) {
                    send(
                        reply,id,
                        "invalid_volume"
                    );
                    return;
                }

                player.setVolume(level);
                break;

            case "player_state":
                break;

            default:
                send(
                    reply,id,
                    "invalid_action"
                );
                return;
        }

        JSONObject result =
            response(id,"ok");

        player.snapshot(result);

        deliver(reply,result);
    }

    void invalidate() {
        player.stop();
        generation++;
        handles.clear();
    }

    void close() {
        closed = true;
        invalidate();
        worker.shutdownNow();
    }
}

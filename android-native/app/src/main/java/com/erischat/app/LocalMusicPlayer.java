package com.erischat.app;

import android.app.Activity;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.net.Uri;

import org.json.JSONObject;
import org.json.JSONException;

import java.io.IOException;
import java.util.function.BooleanSupplier;

final class LocalMusicPlayer {

    private final Activity activity;
    private final BooleanSupplier allowed;

    private MediaPlayer player;

    private String trackId = "";
    private String state = "idle";

    private int volume = 70;
    private int generation;

    LocalMusicPlayer(
        Activity activity,
        BooleanSupplier allowed
    ) {
        this.activity = activity;
        this.allowed = allowed;
    }

    private boolean valid(
        MediaPlayer candidate,
        int stamp
    ) {
        return player == candidate &&
            stamp == generation &&
            allowed.getAsBoolean();
    }

    private void release() {
        generation++;

        MediaPlayer previous = player;
        player = null;

        if (previous != null) {
            try {
                previous.release();
            } catch (RuntimeException ignored) {}
        }
    }

    void stop() {
        release();
        trackId = "";
        state = "idle";
    }

    private void fail() {
        release();
        state = "error";
    }

    void play(String id, Uri uri) {
        if (!allowed.getAsBoolean() ||
            uri == null ||
            !"content".equals(uri.getScheme()) ||
            !"media".equals(uri.getAuthority()))
            return;

        if (id.equals(trackId) &&
            player != null) {
            resume();
            return;
        }

        stop();

        trackId = id;
        state = "preparing";

        final int stamp = generation;

        try {
            final MediaPlayer next =
                new MediaPlayer();

            player = next;

            next.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(
                        AudioAttributes.USAGE_MEDIA
                    )
                    .setContentType(
                        AudioAttributes.CONTENT_TYPE_MUSIC
                    )
                    .build()
            );

            next.setOnPreparedListener(mp -> {
                if (!valid(mp,stamp)) {
                    if (player == mp) stop();
                    return;
                }

                try {
                    float level = volume / 100f;
                    mp.setVolume(level,level);
                    mp.start();
                    state = "playing";
                } catch (RuntimeException error) {
                    fail();
                }
            });

            next.setOnCompletionListener(mp -> {
                if (!valid(mp,stamp)) return;

                release();
                state = "ended";
            });

            next.setOnErrorListener(
                (mp,what,extra) -> {
                    if (valid(mp,stamp))
                        fail();

                    return true;
                }
            );

            next.setDataSource(
                activity,uri
            );

            next.prepareAsync();

        } catch (
            IOException |
            RuntimeException error
        ) {
            fail();
        }
    }

    void pause() {
        if ("preparing".equals(state)) {
            stop();
            return;
        }

        if (player == null ||
            !"playing".equals(state))
            return;

        try {
            player.pause();
            state = "paused";
        } catch (RuntimeException error) {
            fail();
        }
    }

    void resume() {
        if (!allowed.getAsBoolean() ||
            player == null ||
            !"paused".equals(state))
            return;

        try {
            player.start();
            state = "playing";
        } catch (RuntimeException error) {
            fail();
        }
    }

    void seek(long position) {
        if (player == null ||
            !allowed.getAsBoolean() ||
            !("playing".equals(state) ||
              "paused".equals(state)))
            return;

        try {
            long duration =
                Math.max(0,player.getDuration());

            long target =
                Math.max(
                    0,Math.min(duration,position)
                );

            player.seekTo(
                target,
                MediaPlayer.SEEK_CLOSEST
            );

        } catch (RuntimeException error) {
            fail();
        }
    }

    void setVolume(int value) {
        volume = Math.max(
            0,Math.min(100,value)
        );

        if (player == null ||
            !("playing".equals(state) ||
              "paused".equals(state)))
            return;

        try {
            float level = volume / 100f;
            player.setVolume(level,level);

        } catch (RuntimeException error) {
            fail();
        }
    }

    void snapshot(JSONObject result) {
        int position = 0;
        int duration = 0;

        if (player != null &&
            ("playing".equals(state) ||
             "paused".equals(state))) {

            try {
                position =
                    Math.max(
                        0,player.getCurrentPosition()
                    );

                duration =
                    Math.max(
                        0,player.getDuration()
                    );
            } catch (RuntimeException error) {
                fail();
            }
        }

        try {
            result.put("track_id",trackId);
            result.put("state",state);
            result.put("position_ms",position);
            result.put("duration_ms",duration);
            result.put("volume",volume);

        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }
}

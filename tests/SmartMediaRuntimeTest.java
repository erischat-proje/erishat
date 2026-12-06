package com.erischat.app;

import java.nio.file.Files;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

public final class SmartMediaRuntimeTest {

    static void check(boolean ok, String name) {
        if (!ok) throw new AssertionError(name);
        System.out.println("PASS: " + name);
    }

    public static void main(String[] args)
        throws Exception {

        String path = SmartMediaDownloadTest.PATH;

        byte[] first =
            SmartMediaDownloadTest.DATA.clone();

        byte[] second = first.clone();
        second[11] = 99;

        String h1 = SmartMediaCache.sha256(first);
        String h2 = SmartMediaCache.sha256(second);

        SmartMediaManifest m1 =
            SmartMediaManifest.validate(
                1, Map.of(path, h1)
            );

        SmartMediaManifest m2 =
            SmartMediaManifest.validate(
                1, Map.of(path, h2)
            );

        SmartMediaCache cache =
            new SmartMediaCache(
                Files.createTempDirectory("media-v44")
            );

        AtomicInteger calls = new AtomicInteger();

        SmartMediaDownloadTest.Fake fake =
            new SmartMediaDownloadTest.Fake();

        SmartMediaRuntime runtime =
            new SmartMediaRuntime(
                cache,
                new SmartMediaDownload(url -> {
                    calls.incrementAndGet();
                    return fake;
                })
            );

        check(runtime.get(null, path) == null,
            "Missing manifest denied");

        check(runtime.get(m1, "uploads/private.png")
            == null, "Private media excluded");

        check(calls.get() == 0,
            "Unsafe requests never downloaded");

        check(Arrays.equals(
            first, runtime.get(m1, path)
        ), "Verified download");

        check(Arrays.equals(
            first, cache.read(h1)
        ), "Persistent disk cache");

        check(Arrays.equals(
            first, runtime.get(m1, path)
        ), "Repeat request served from cache");

        check(calls.get() == 1,
            "No repeated network download");

        fake.body = second;

        check(Arrays.equals(
            second, runtime.get(m2, path)
        ), "Updated artwork downloaded");

        check(calls.get() == 2,
            "Manifest hash invalidation");

        check(Arrays.equals(
            second, runtime.get(m2, path)
        ), "Updated artwork cached");

        byte[] third = second.clone();
        third[11] = 77;

        SmartMediaManifest m3 =
            SmartMediaManifest.validate(
                1, Map.of(path,
                    SmartMediaCache.sha256(third))
            );

        check(runtime.get(m3, path) == null,
            "Incorrect content rejected");

        fake.status = 503;

        check(runtime.get(m3, path) == null,
            "Network failure falls back");

        System.out.println(
            "=== RUNTIME REGRESSION PASS ==="
        );
    }
}

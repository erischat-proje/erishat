package com.erischat.app;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

public final class SmartMediaCacheTest {
    private static void check(boolean value, String name) {
        if (!value) throw new AssertionError(name);
        System.out.println("PASS: " + name);
    }

    public static void main(String[] args) throws Exception {
        Path root = Files.createTempDirectory("lidya-cache-test");

        SmartMediaCache cache = new SmartMediaCache(root, 12, 6);

        byte[] a = {1, 2, 3, 4, 5, 6};
        byte[] b = {7, 8, 9, 10, 11, 12};
        byte[] c = {13, 14, 15, 16, 17, 18};

        String ha = SmartMediaCache.sha256(a);
        String hb = SmartMediaCache.sha256(b);
        String hc = SmartMediaCache.sha256(c);

        check(SmartMediaCache.allowedPath(
            "shop-lydia-premium/frame-female-01.png"
        ), "Premium artwork allowed");

        check(!SmartMediaCache.allowedPath("api/profile"),
            "API excluded");

        check(!SmartMediaCache.allowedPath("uploads/private.png"),
            "Private media excluded");

        check(!SmartMediaCache.allowedPath(
            "shop-lydia-premium/../frame-male-01.png"
        ), "Traversal rejected");

        check(!cache.put("../escape", a),
            "Unsafe hash rejected");

        check(cache.read("../escape") == null,
            "Unsafe read rejected");

        check(!cache.put(ha, b),
            "Invalid content hash rejected");

        byte[] oversized = new byte[7];

        check(!cache.put(
            SmartMediaCache.sha256(oversized), oversized
        ), "Oversized media rejected");

        check(cache.put(ha, a), "Atomic cache write");

        check(Arrays.equals(cache.read(ha), a),
            "Verified cache read");

        SmartMediaCache reopened =
            new SmartMediaCache(root, 12, 6);

        check(Arrays.equals(reopened.read(ha), a),
            "Cache survives instance restart");

        Files.write(root.resolve(ha), b);

        check(cache.read(ha) == null,
            "Corrupted media rejected");

        check(!Files.exists(root.resolve(ha)),
            "Corrupted media removed");

        check(cache.put(ha, a), "Corrupted media recoverable");
        check(cache.put(hb, b), "Second media stored");

        Files.setLastModifiedTime(
            root.resolve(ha), FileTime.fromMillis(1000)
        );

        Files.setLastModifiedTime(
            root.resolve(hb), FileTime.fromMillis(2000)
        );

        check(cache.put(hc, c), "Budget-controlled write");

        check(cache.read(ha) == null, "Oldest media evicted");
        check(Arrays.equals(cache.read(hb), b),
            "Recent media preserved");
        check(Arrays.equals(cache.read(hc), c),
            "New media preserved");

        ExecutorService pool = Executors.newFixedThreadPool(4);

        try {
            @SuppressWarnings("unchecked")
            Future<Boolean>[] results = new Future[8];

            for (int i = 0; i < results.length; i++) {
                results[i] = pool.submit(() ->
                    cache.put(hc, c) &&
                    Arrays.equals(cache.read(hc), c)
                );
            }

            for (Future<Boolean> result : results) {
                if (!result.get()) {
                    throw new AssertionError("Concurrent cache");
                }
            }

            check(true, "Concurrent reads and writes");

        } finally {
            pool.shutdownNow();
        }

        try (java.util.stream.Stream<Path> paths = Files.list(root)) {
            check(paths.noneMatch(
                p -> p.getFileName().toString().endsWith(".tmp")
            ), "No temporary file leak");
        }

        System.out.println("=== SMART MEDIA CACHE V4 PASS ===");
    }
}

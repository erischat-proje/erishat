package com.erischat.app;

import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

final class SmartMediaManifest {

    static final int MAX_ENTRIES = 20000;
    static final int MAX_PREMIUM_ENTRIES = 2000;

    private final Map<String, String> hashes;

    private SmartMediaManifest(Map<String, String> hashes) {
        this.hashes = Collections.unmodifiableMap(
            new HashMap<>(hashes)
        );
    }

    static SmartMediaManifest validate(
        Object schema, Map<?, ?> files
    ) {
        if (!Integer.valueOf(1).equals(schema) &&
            !Long.valueOf(1).equals(schema)) {
            throw new IllegalArgumentException(
                "Unsupported manifest schema"
            );
        }

        if (files == null || files.size() > MAX_ENTRIES) {
            throw new IllegalArgumentException(
                "Invalid manifest size"
            );
        }

        Map<String, String> result = new HashMap<>();

        for (Map.Entry<?, ?> entry : files.entrySet()) {
            if (!(entry.getKey() instanceof String)) {
                throw new IllegalArgumentException(
                    "Invalid manifest path"
                );
            }

            String path = (String) entry.getKey();

            if (!SmartMediaCache.allowedPath(path)) {
                continue;
            }

            Object value = entry.getValue();

            if (!(value instanceof String) ||
                !SmartMediaCache.validHash((String) value)) {
                throw new IllegalArgumentException(
                    "Invalid premium media hash"
                );
            }

            result.put(path, (String) value);

            if (result.size() > MAX_PREMIUM_ENTRIES) {
                throw new IllegalArgumentException(
                    "Premium manifest limit exceeded"
                );
            }
        }

        return new SmartMediaManifest(result);
    }

    int size() {
        return hashes.size();
    }

    String hashFor(String path) {
        if (!SmartMediaCache.allowedPath(path)) {
            return null;
        }

        return hashes.get(path);
    }

    boolean permits(String path, String hash) {
        String expected = hashFor(path);

        return expected != null &&
            SmartMediaCache.validHash(hash) &&
            expected.equals(hash);
    }

    static final class Store {

        private volatile SmartMediaManifest current;

        synchronized boolean replace(
            Object schema, Map<?, ?> files
        ) {
            try {
                SmartMediaManifest next =
                    SmartMediaManifest.validate(schema, files);

                current = next;

                return true;

            } catch (IllegalArgumentException e) {
                return false;
            }
        }

        SmartMediaManifest snapshot() {
            return current;
        }

        String hashFor(String path) {
            SmartMediaManifest manifest = current;

            return manifest == null
                ? null : manifest.hashFor(path);
        }

        boolean permits(String path, String hash) {
            SmartMediaManifest manifest = current;

            return manifest != null &&
                manifest.permits(path, hash);
        }

        synchronized void clear() {
            current = null;
        }
    }
}

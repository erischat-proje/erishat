package com.erischat.app;

import java.util.HashMap;
import java.util.Map;

public final class SmartMediaManifestTest {

    static final String PATH =
        "shop-lydia-premium/frame-female-01.png";

    static final String SECOND =
        "shop-lydia-premium/bubble-male-01.png";

    static final String OLD =
        SmartMediaCache.sha256(new byte[]{1, 2, 3});

    static final String NEW =
        SmartMediaCache.sha256(new byte[]{4, 5, 6});

    static void check(boolean value, String name) {
        if (!value) {
            throw new AssertionError(name);
        }

        System.out.println("PASS: " + name);
    }

    public static void main(String[] args) {

        SmartMediaManifest.Store store =
            new SmartMediaManifest.Store();

        check(store.hashFor(PATH) == null,
            "Missing manifest fails closed");

        check(!store.permits(PATH, OLD),
            "No download without manifest");

        Map<String, Object> files = new HashMap<>();

        files.put(PATH, OLD);
        files.put(SECOND, NEW);
        files.put("api/profile", OLD);
        files.put("uploads/private.png", OLD);
        files.put("assets/logo.png", NEW);
        files.put("../private.png", OLD);

        check(store.replace(1, files),
            "Valid manifest accepted");

        check(store.snapshot().size() == 2,
            "Only premium artwork included");

        check(OLD.equals(store.hashFor(PATH)),
            "Expected source hash resolved");

        check(store.permits(PATH, OLD),
            "Matching media authorized");

        check(!store.permits(PATH, NEW),
            "Incorrect media hash rejected");

        check(!store.permits("api/profile", OLD),
            "API manifest entry excluded");

        check(!store.permits(
            "uploads/private.png", OLD
        ), "Private media excluded");

        check(store.hashFor(PATH + "?token=x") == null,
            "Query path rejected");

        check(store.hashFor(PATH + "#fragment") == null,
            "Fragment path rejected");

        SmartMediaManifest previous = store.snapshot();

        files.put(PATH, NEW);

        check(store.permits(PATH, OLD),
            "Snapshot protected from source mutation");

        check(store.replace(1, files),
            "Updated manifest accepted");

        check(!store.permits(PATH, OLD),
            "Stale media hash invalidated");

        check(store.permits(PATH, NEW),
            "Updated artwork authorized");

        check(previous.permits(PATH, OLD),
            "Previous snapshot remains immutable");

        check(!store.replace(2, files),
            "Unknown schema rejected");

        check(!store.replace("1", files),
            "String schema rejected");

        check(!store.replace(1.5, files),
            "Invalid numeric schema rejected");

        check(!store.replace(1, null),
            "Missing files rejected");

        files.put(PATH, "invalid");

        check(!store.replace(1, files),
            "Malformed hash rejected");

        check(store.permits(PATH, NEW),
            "Invalid refresh preserves last valid manifest");

        files.put(PATH, 12345);

        check(!store.replace(1, files),
            "Non-string hash rejected");

        files.put(PATH, null);

        check(!store.replace(1, files),
            "Null hash rejected");

        files.put(PATH, NEW);
        files.remove(SECOND);

        check(store.replace(1, files),
            "Manifest removal accepted");

        check(!store.permits(SECOND, NEW),
            "Removed media no longer authorized");

        Map<String, String> oversized = new HashMap<>();

        for (int i = 0;
             i <= SmartMediaManifest.MAX_ENTRIES;
             i++) {
            oversized.put("assets/test-" + i, OLD);
        }

        check(!store.replace(1, oversized),
            "Oversized manifest rejected");

        Map<String, String> premium = new HashMap<>();

        for (int i = 0;
             i <= SmartMediaManifest.MAX_PREMIUM_ENTRIES;
             i++) {
            premium.put(
                "shop-lydia-premium/frame-male-" +
                i + ".png", OLD
            );
        }

        check(!store.replace(1, premium),
            "Premium manifest limit enforced");

        check(store.replace(1, new HashMap<>()),
            "Empty valid manifest accepted");

        check(!store.permits(PATH, NEW),
            "Empty manifest revokes old entries");

        store.clear();

        check(store.snapshot() == null,
            "Manifest state cleared");

        check(!store.permits(PATH, NEW),
            "Cleared manifest fails closed");

        System.out.println(
            "=== SMART MEDIA MANIFEST V4.3 PASS ==="
        );
    }
}

package com.erischat.app;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.FileTime;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Stream;

final class SmartMediaCache {
    static final long DEFAULT_BUDGET = 128L * 1024 * 1024;
    static final int DEFAULT_MAX_FILE = 8 * 1024 * 1024;

    private static final Object LOCK = new Object();

    private final Path directory;
    private final long budget;
    private final int maxFile;

    SmartMediaCache(Path directory) {
        this(directory, DEFAULT_BUDGET, DEFAULT_MAX_FILE);
    }

    SmartMediaCache(Path directory, long budget, int maxFile) {
        if (budget <= 0 || maxFile <= 0 || maxFile > budget) {
            throw new IllegalArgumentException("Invalid cache limits");
        }
        this.directory = directory;
        this.budget = budget;
        this.maxFile = maxFile;
    }

    static boolean validHash(String hash) {
        return hash != null && hash.matches("[a-f0-9]{64}");
    }

    static boolean allowedPath(String path) {
        return path != null && path.matches(
            "shop-lydia-premium/" +
            "(frame|profile|entrance|title|bubble)" +
            "-(female|male)-[0-9]+" +
            "\\.(png|jpg|jpeg|webp)"
        );
    }

    static String sha256(byte[] data) {
        try {
            byte[] digest = MessageDigest
                .getInstance("SHA-256").digest(data);

            StringBuilder out = new StringBuilder(64);

            for (byte b : digest) {
                out.append(Character.forDigit((b >>> 4) & 15, 16));
                out.append(Character.forDigit(b & 15, 16));
            }

            return out.toString();

        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    byte[] read(String hash) {
        if (!validHash(hash)) return null;

        synchronized (LOCK) {
            Path file = directory.resolve(hash);

            try {
                if (!Files.isRegularFile(
                    file, java.nio.file.LinkOption.NOFOLLOW_LINKS
                )) return null;

                long size = Files.size(file);

                if (size <= 0 || size > maxFile) {
                    Files.deleteIfExists(file);
                    return null;
                }

                byte[] data = Files.readAllBytes(file);

                if (!hash.equals(sha256(data))) {
                    Files.deleteIfExists(file);
                    return null;
                }

                Files.setLastModifiedTime(
                    file, FileTime.fromMillis(System.currentTimeMillis())
                );

                return data;

            } catch (IOException e) {
                return null;
            }
        }
    }

    boolean put(String hash, byte[] data) {
        if (!validHash(hash) || data == null ||
            data.length == 0 || data.length > maxFile ||
            !hash.equals(sha256(data))) return false;

        synchronized (LOCK) {
            Path temp = null;

            try {
                Files.createDirectories(directory);

                if (read(hash) != null) return true;

                trimTo(budget - data.length);

                temp = Files.createTempFile(
                    directory, "pending-", ".tmp"
                );

                Files.write(temp, data);

                Files.move(
                    temp,
                    directory.resolve(hash),
                    StandardCopyOption.ATOMIC_MOVE,
                    StandardCopyOption.REPLACE_EXISTING
                );

                return true;

            } catch (IOException e) {
                return false;
            } finally {
                if (temp != null) {
                    try {
                        Files.deleteIfExists(temp);
                    } catch (IOException ignored) {}
                }
            }
        }
    }

    private void trimTo(long target) throws IOException {
        List<Path> files = new ArrayList<>();

        try (Stream<Path> paths = Files.list(directory)) {
            paths.filter(p ->
                validHash(p.getFileName().toString()) &&
                Files.isRegularFile(
                    p, java.nio.file.LinkOption.NOFOLLOW_LINKS
                )
            ).forEach(files::add);
        }

        long total = 0;

        for (Path p : files) {
            total += Files.size(p);
        }

        files.sort(Comparator.comparingLong(p -> {
            try {
                return Files.getLastModifiedTime(p).toMillis();
            } catch (IOException e) {
                return Long.MIN_VALUE;
            }
        }));

        for (Path p : files) {
            if (total <= target) break;

            long size = Files.size(p);

            if (Files.deleteIfExists(p)) {
                total -= size;
            }
        }

        if (total > target) {
            throw new IOException("Cache budget unavailable");
        }
    }
}

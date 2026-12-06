package com.erischat.app;

import java.util.concurrent.Semaphore;

final class SmartMediaRuntime {

    private final SmartMediaCache cache;
    private final SmartMediaDownload downloader;

    private final Semaphore downloads =
        new Semaphore(2);

    SmartMediaRuntime(
        SmartMediaCache cache,
        SmartMediaDownload downloader
    ) {
        this.cache = cache;
        this.downloader = downloader;
    }

    byte[] get(
        SmartMediaManifest manifest,
        String path
    ) {

        if (manifest == null) return null;

        String hash = manifest.hashFor(path);

        if (!SmartMediaCache.validHash(hash)) {
            return null;
        }

        String mime =
            SmartMediaDownload.expectedMime(path);

        try {

            byte[] data = cache.read(hash);

            if (SmartMediaDownload.validSignature(
                mime, data
            )) {
                return data;
            }

            if (!downloads.tryAcquire()) {
                return null;
            }

            try {

                data = cache.read(hash);

                if (SmartMediaDownload.validSignature(
                    mime, data
                )) {
                    return data;
                }

                data = downloader.download(path, hash);

                if (!SmartMediaDownload.validSignature(
                    mime, data
                ) || !hash.equals(
                    SmartMediaCache.sha256(data)
                )) {
                    return null;
                }

                cache.put(hash, data);

                return data;

            } finally {
                downloads.release();
            }

        } catch (RuntimeException e) {
            return null;
        }
    }
}

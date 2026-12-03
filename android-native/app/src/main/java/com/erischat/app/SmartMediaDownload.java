package com.erischat.app;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;

final class SmartMediaDownload {
    static final String HOST = "www.lidyachat.com";
    static final int MAX_BYTES = SmartMediaCache.DEFAULT_MAX_FILE;

    interface ConnectionFactory {
        HttpURLConnection open(URL url) throws IOException;
    }

    private final ConnectionFactory factory;

    SmartMediaDownload() {
        this(url -> (HttpsURLConnection) url.openConnection());
    }

    SmartMediaDownload(ConnectionFactory factory) {
        this.factory = factory;
    }

    static URL mediaUrl(String path) throws IOException {
        if (!SmartMediaCache.allowedPath(path)) {
            throw new IOException("Media path rejected");
        }

        return new URL("https://" + HOST + "/" + path);
    }

    static String expectedMime(String path) {
        if (!SmartMediaCache.allowedPath(path)) return null;
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".jpg") ||
            path.endsWith(".jpeg")) return "image/jpeg";

        return null;
    }

    static boolean validSignature(String mime, byte[] data) {
        if (data == null || data.length < 12) return false;

        if ("image/png".equals(mime)) {
            byte[] signature = {
                (byte)137, 80, 78, 71, 13, 10, 26, 10
            };

            for (int i = 0; i < signature.length; i++) {
                if (data[i] != signature[i]) return false;
            }

            return true;
        }

        if ("image/jpeg".equals(mime)) {
            return (data[0] & 255) == 255 &&
                   (data[1] & 255) == 216 &&
                   (data[2] & 255) == 255;
        }

        if ("image/webp".equals(mime)) {
            return data[0] == 'R' && data[1] == 'I' &&
                   data[2] == 'F' && data[3] == 'F' &&
                   data[8] == 'W' && data[9] == 'E' &&
                   data[10] == 'B' && data[11] == 'P';
        }

        return false;
    }

    byte[] download(String path, String expectedHash) {
        if (!SmartMediaCache.allowedPath(path) ||
            !SmartMediaCache.validHash(expectedHash)) {
            return null;
        }

        HttpURLConnection connection = null;

        try {
            URL url = mediaUrl(path);

            connection = factory.open(url);
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(4000);
            connection.setReadTimeout(4000);
            connection.setUseCaches(false);
            connection.setRequestMethod("GET");

            String mime = expectedMime(path);

            connection.setRequestProperty("Accept", mime);
            connection.setRequestProperty(
                "Accept-Encoding", "identity"
            );

            connection.setRequestProperty(
                "Cache-Control", "no-cache"
            );

            if (connection.getResponseCode() != 200) {
                return null;
            }

            String type = connection.getContentType();

            if (type == null ||
                !mime.equals(type.split(";", 2)[0]
                    .trim().toLowerCase(Locale.ROOT))) {
                return null;
            }

            String encoding =
                connection.getHeaderField("Content-Encoding");

            if (encoding != null &&
                !"identity".equalsIgnoreCase(encoding.trim())) {
                return null;
            }

            long declared = connection.getContentLengthLong();

            if (declared == 0 || declared > MAX_BYTES) {
                return null;
            }

            long started = System.nanoTime();

            ByteArrayOutputStream output =
                new ByteArrayOutputStream();

            try (InputStream input =
                     connection.getInputStream()) {

                byte[] buffer = new byte[8192];
                int count;

                while ((count = input.read(buffer)) != -1) {
                    if (System.nanoTime() - started >
                        10_000_000_000L) {
                        return null;
                    }

                    if (output.size() + count > MAX_BYTES) {
                        return null;
                    }

                    output.write(buffer, 0, count);
                }
            }

            byte[] data = output.toByteArray();

            if (declared >= 0 && data.length != declared) {
                return null;
            }

            if (!validSignature(mime, data)) return null;

            if (!expectedHash.equals(
                SmartMediaCache.sha256(data)
            )) return null;

            return data;

        } catch (IOException | RuntimeException e) {
            return null;
        } finally {
            if (connection != null) {
                connection.disconnect();
            }
        }
    }
}

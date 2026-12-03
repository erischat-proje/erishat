package com.erischat.app;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;

public final class SmartMediaDownloadTest {
    static final String PATH =
        "shop-lydia-premium/frame-female-01.png";

    static final byte[] DATA = {
        (byte)137, 80, 78, 71, 13, 10, 26, 10,
        1, 2, 3, 4
    };

    static final String HASH =
        SmartMediaCache.sha256(DATA);

    static void check(boolean value, String name) {
        if (!value) throw new AssertionError(name);
        System.out.println("PASS: " + name);
    }

    static final class Fake extends HttpURLConnection {
        int status = 200;
        String mime = "image/png";
        String encoding;
        byte[] body = DATA;
        long length = DATA.length;
        boolean disconnected;
        boolean readBody;

        Fake() throws Exception {
            super(new URL(
                "https://www.lidyachat.com/" + PATH
            ));
        }

        public void connect() {}
        public boolean usingProxy() { return false; }
        public void disconnect() { disconnected = true; }

        public int getResponseCode() { return status; }
        public String getContentType() { return mime; }
        public long getContentLengthLong() { return length; }

        public String getHeaderField(String name) {
            return "Content-Encoding".equalsIgnoreCase(name)
                ? encoding : null;
        }

        public InputStream getInputStream() {
            readBody = true;
            return new ByteArrayInputStream(body);
        }
    }

    static byte[] run(Fake connection) {
        return new SmartMediaDownload(url -> {
            check("https".equals(url.getProtocol()) &&
                  SmartMediaDownload.HOST.equals(url.getHost()),
                  "Fixed HTTPS origin");

            return connection;
        }).download(PATH, HASH);
    }

    public static void main(String[] args) throws Exception {
        Fake good = new Fake();

        check(Arrays.equals(run(good), DATA),
            "Verified media accepted");

        check(!good.getInstanceFollowRedirects(),
            "Redirect following disabled");

        check(good.getConnectTimeout() == 4000,
            "Connection timeout");

        check(good.getReadTimeout() == 4000,
            "Read timeout");

        check(good.getRequestProperty("Authorization") == null,
            "No explicit authorization header");

        check(good.getRequestProperty("Cookie") == null,
            "No explicit cookie forwarding");

        check(good.disconnected, "Connection released");

        SmartMediaDownload blocked =
            new SmartMediaDownload(url -> {
                throw new AssertionError("Unexpected network");
            });

        for (String path : new String[] {
            "api/profile",
            "uploads/private.png",
            "../private.png",
            "https://other.example/image.png",
            PATH + "?token=private",
            PATH + "#fragment"
        }) {
            check(blocked.download(path, HASH) == null,
                "Unsafe path rejected");
        }

        check(blocked.download(PATH, "../bad") == null,
            "Invalid hash rejected before network");

        for (int status : new int[] {
            206, 301, 302, 307, 308, 401, 403, 404, 500
        }) {
            Fake f = new Fake();
            f.status = status;

            check(run(f) == null && !f.readBody,
                "HTTP status rejected: " + status);
        }

        Fake wrongMime = new Fake();
        wrongMime.mime = "text/html";

        check(run(wrongMime) == null && !wrongMime.readBody,
            "Non-image MIME rejected");

        Fake encoded = new Fake();
        encoded.encoding = "gzip";

        check(run(encoded) == null && !encoded.readBody,
            "Unexpected encoding rejected");

        Fake large = new Fake();
        large.length = SmartMediaDownload.MAX_BYTES + 1L;

        check(run(large) == null && !large.readBody,
            "Oversized declared length rejected");

        Fake streamed = new Fake();
        streamed.length = -1;
        streamed.body =
            new byte[SmartMediaDownload.MAX_BYTES + 1];

        check(run(streamed) == null,
            "Oversized streaming body rejected");

        Fake truncated = new Fake();
        truncated.length = DATA.length + 1;

        check(run(truncated) == null,
            "Truncated response rejected");

        Fake modified = new Fake();
        modified.body = DATA.clone();
        modified.body[11] = 99;

        check(run(modified) == null,
            "Modified media hash rejected");

        Fake unknown = new Fake();
        unknown.length = -1;

        check(Arrays.equals(run(unknown), DATA),
            "Valid unknown-length response accepted");

        check(!SmartMediaDownload.validSignature(
            "image/png", new byte[12]
        ), "Invalid PNG signature rejected");

        byte[] webp = {
            'R','I','F','F',0,0,0,0,'W','E','B','P'
        };

        check(SmartMediaDownload.validSignature(
            "image/webp", webp
        ), "WebP signature accepted");

        byte[] jpeg = new byte[12];
        jpeg[0] = (byte)255;
        jpeg[1] = (byte)216;
        jpeg[2] = (byte)255;

        check(SmartMediaDownload.validSignature(
            "image/jpeg", jpeg
        ), "JPEG signature accepted");

        System.out.println(
            "=== SECURE MEDIA DOWNLOAD V4.2 PASS ==="
        );
    }
}

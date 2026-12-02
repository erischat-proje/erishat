package com.erischat.app;

import android.content.Context;
import java.util.Locale;

/** Device-local language preference; no account data or authorization state. */
final class LidyaNativeLanguage {
    private static final String PREFS = "lidya_language_native_v1";
    private static final String KEY = "preference";
    private LidyaNativeLanguage() {}

    static boolean valid(String value) {
        return "tr".equals(value) || "az".equals(value) || "auto".equals(value);
    }
    static void set(Context context, String value) {
        if (!valid(value)) return;
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString(KEY, value).apply();
    }
    static boolean isAz(Context context) {
        String value = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY, "auto");
        if ("az".equals(value)) return true;
        if ("tr".equals(value)) return false;
        return "az".equalsIgnoreCase(Locale.getDefault().getLanguage());
    }
    static String text(Context context, String tr, String az) {
        return isAz(context) ? az : tr;
    }
}

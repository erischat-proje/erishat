# LidyaChat Android Optimization V1
# Preserve runtime annotations and JS bridge members.

-keepattributes RuntimeVisibleAnnotations,RuntimeInvisibleAnnotations,AnnotationDefault

-keep,allowoptimization class com.erischat.app.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}

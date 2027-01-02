# Keep WebView @JavascriptInterface bridge methods intact under R8 minification
-keepattributes JavascriptInterface,AnnotationDefault,RuntimeVisibleAnnotations
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.futurewar.redalert.MainActivity$AndroidNativeBridge { *; }
-keep class com.futurewar.redalert.MainActivity { *; }

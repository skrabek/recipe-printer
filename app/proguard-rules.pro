# JavaScript bridge used by the print preview page.
-keepclassmembers class com.skrabek.recipeprinter.print.LayoutBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# kotlinx.serialization
-keepattributes *Annotation*, InnerClasses
-keepclassmembers @kotlinx.serialization.Serializable class com.skrabek.recipeprinter.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}

# jsoup optionally references re2j
-dontwarn com.google.re2j.**

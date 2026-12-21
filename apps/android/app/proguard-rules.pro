# Keep kotlinx.serialization serializers
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class ai.minocorp.openstreamdeck.app.**$$serializer { *; }
-keepclassmembers class ai.minocorp.openstreamdeck.app.** {
    *** Companion;
}

# Keep zxing-cpp JNI entrypoints
-keep class zxingcpp.** { *; }

# R8 is here for one thing: BouncyCastle brings hundreds of algorithms and GameBox uses one.
# Capacitor finds the plugins and their methods by name, so everything else stays as it is.
-dontobfuscate
-dontoptimize
-keepattributes *
-keep class !org.bouncycastle.**,** { *; }
-dontwarn org.bouncycastle.**

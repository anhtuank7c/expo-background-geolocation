# Consumer ProGuard/R8 rules shipped with the library (via
# `consumerProguardFiles` in android/build.gradle). They are applied to the
# *consuming app's* release minification, so an app can ship a minified release
# build without rediscovering the rules below.

# The Expo module is instantiated reflectively from expo-module.config.json.
-keep class expo.modules.backgroundgeolocation.** { *; }

# ---------------------------------------------------------------------------
# WorkManager + Room
#
# This library enqueues its HTTP-sync job through WorkManager (see SyncWorker).
# WorkManager keeps its job queue in an internal Room database that it creates
# reflectively — Room loads a generated `WorkDatabase_Impl` by name. Expo /
# React Native apps build release with R8 in *full mode* by default, which is
# aggressive enough to strip those reflectively-loaded classes even though
# androidx ships its own rules. The symptom is a launch crash:
#
#   java.lang.RuntimeException: Failed to create an instance of class
#   androidx.work.impl.WorkDatabase
#
# Because this library is what pulls WorkManager in, it ships the keep rules so
# consumers don't have to. (Verified: re-enabling minification in the
# examples/food-delivery app no longer crashes at launch.)

# WorkManager instantiates ListenableWorker subclasses by reflection, by name,
# through the (Context, WorkerParameters) constructor — including our SyncWorker.
-keep public class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}

# WorkManager also instantiates the WorkSpec's InputMerger by reflection, from
# the class name it stored at enqueue time (the default is
# androidx.work.OverwritingInputMerger). R8 full mode strips/renames it, so the
# job fails with "Could not create Input Merger" and WorkerWrapper tears the job
# down *before* our SyncWorker.doWork() ever runs — the HTTP-sync queue then
# silently never uploads in a minified release build. Keep every InputMerger by
# its own name (the <init>() keeps the no-arg constructor Class.newInstance uses).
-keep class * extends androidx.work.InputMerger { <init>(); }

# WorkManager's internal Room database and its Room-generated implementation,
# both loaded reflectively.
-keep class androidx.work.impl.WorkDatabase { *; }
-keep class androidx.work.impl.WorkDatabase_Impl { *; }

# Room loads every generated `<Database>_Impl` by reflection; keep any
# RoomDatabase subclass (and its no-arg constructor) plus the open-helper Room
# uses to build and migrate them. Harmless if a given Room version renames one
# of these — a missing -keep target is a note, not an error.
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class androidx.room.RoomOpenHelper { *; }
-keep class androidx.room.RoomOpenHelper$Delegate { *; }

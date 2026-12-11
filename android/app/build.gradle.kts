plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "ru.scambox.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "ru.scambox.app"
        minSdk = 24
        targetSdk = 34
        versionCode = 2
        versionName = "1.1"
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
        externalNativeBuild { cmake { arguments += "-DANDROID_STL=c++_shared" } }
    }

    externalNativeBuild { cmake { path = file("CMakeLists.txt") } }

    sourceSets["main"].jniLibs.srcDirs("libnode/bin")
    sourceSets["main"].assets.srcDirs("src/main/assets", layout.buildDirectory.dir("generated/node-assets"))

    buildTypes {
        release { isMinifyEnabled = false }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    packaging { jniLibs { useLegacyPackaging = true } }
}

// кладём сервер и страницы игр в assets, чтобы телефон мог быть хозяином
val copyNodeApp = tasks.register<Copy>("copyNodeApp") {
    from(rootProject.file("../server.js")) { into("server") }
    from(rootProject.file("../public")) { into("server/public") }
    into(layout.buildDirectory.dir("generated/node-assets"))
}
tasks.named("preBuild") { dependsOn(copyNodeApp) }

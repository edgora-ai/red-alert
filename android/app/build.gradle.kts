plugins {
    id("com.android.application")
}

android {
    namespace = "com.futurewar.redalert"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.futurewar.redalert"
        minSdk = 26
        targetSdk = 35
        versionCode = (System.getenv("VERSION_CODE")?.toIntOrNull() ?: 3)
        versionName = (System.getenv("VERSION_NAME") ?: "1.2.0")
        manifestPlaceholders["deepLinkScheme"] = "futurewar"
    }

    flavorDimensions += "game"
    productFlavors {
        create("redAlert") {
            dimension = "game"
            applicationId = "com.futurewar.redalert"
            manifestPlaceholders["deepLinkScheme"] = "futurewar"
        }
        create("starRift") {
            dimension = "game"
            applicationId = "com.futurewar.starrift"
            manifestPlaceholders["deepLinkScheme"] = "starrift"
        }
        create("duneRts") {
            dimension = "game"
            applicationId = "com.futurewar.dunerts"
            manifestPlaceholders["deepLinkScheme"] = "dunerts"
        }
    }

    signingConfigs {
        val storePath = System.getenv("RELEASE_STORE_FILE")
        if (!storePath.isNullOrBlank() && file(storePath).exists()) {
            create("release") {
                storeFile = file(storePath)
                storePassword = System.getenv("RELEASE_STORE_PASSWORD") ?: ""
                keyAlias = System.getenv("RELEASE_KEY_ALIAS") ?: ""
                keyPassword = System.getenv("RELEASE_KEY_PASSWORD") ?: ""
            }
        }
    }

    buildTypes {
        debug {
            isDebuggable = true
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            val allowDebugFallback = System.getenv("ALLOW_DEBUG_RELEASE_SIGN") == "1"
            signingConfig = signingConfigs.findByName("release")
                ?: if (allowDebugFallback) signingConfigs.getByName("debug") else null
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    androidResources {
        noCompress += listOf("glb", "ogg", "mp3", "wav", "woff2")
    }

    packaging {
        resources {
            excludes += setOf("/META-INF/{AL2.0,LGPL2.1}")
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
}

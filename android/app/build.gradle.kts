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
        versionCode = 1
        versionName = "1.0.0-perf"
    }

    buildTypes {
        debug {
            isDebuggable = true
        }
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    androidResources {
        noCompress += listOf("glb", "ogg", "mp3", "wav")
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

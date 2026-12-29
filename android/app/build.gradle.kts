import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.kapt)
    alias(libs.plugins.hilt)
}

if (file("google-services.json").exists()) apply(plugin = "com.google.gms.google-services")
val releaseStore = providers.environmentVariable("CERTIDESK_SIGNING_STORE").orNull
val releaseAlias = providers.environmentVariable("CERTIDESK_SIGNING_ALIAS").orNull
val releaseStorePassword = providers.environmentVariable("CERTIDESK_SIGNING_STORE_PASSWORD").orNull
val releaseKeyPassword = providers.environmentVariable("CERTIDESK_SIGNING_KEY_PASSWORD").orNull

android {
    namespace = "certidesk.sbci.online"
    compileSdk = 36
    defaultConfig {
        applicationId = "certidesk.sbci.online"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
    }
    signingConfigs {
        if (listOf(releaseStore, releaseAlias, releaseStorePassword, releaseKeyPassword).all { !it.isNullOrBlank() }) {
            create("localRelease") {
                storeFile = file(requireNotNull(releaseStore))
                storePassword = releaseStorePassword
                keyAlias = releaseAlias
                keyPassword = releaseKeyPassword
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            signingConfig = signingConfigs.findByName("localRelease")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    buildFeatures { compose = true; buildConfig = true }
    defaultConfig {
        buildConfigField("String", "API_BASE_URL", "\"https://certidesk.sbci.online/\"")
        buildConfigField("String", "SESSION_COOKIE_NAME", "\"cd_session\"")
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
kotlin { compilerOptions { jvmTarget.set(JvmTarget.JVM_17) } }
kapt { correctErrorTypes = true }
dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.material3)
    implementation(libs.activity)
    implementation(libs.lifecycle)
    implementation(libs.viewmodel)
    implementation(libs.navigation)
    implementation(libs.splash)
    implementation(libs.hilt.runtime)
    kapt(libs.hilt.compiler)
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.auth)
    implementation(libs.coroutines.play)
    implementation(libs.retrofit)
    implementation(libs.retrofit.gson)
    implementation(libs.okhttp)
    testImplementation(libs.junit)
}

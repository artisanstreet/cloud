plugins {
    id("com.android.application") version "8.13.0"
    id("org.jetbrains.kotlin.android") version "2.2.20"
}

kotlin {
    compilerOptions.jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
}

android {
    namespace = "st.artisan.passwords"
    compileSdk = 36

    defaultConfig {
        applicationId = "st.artisan.passwords"
        minSdk = 30
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        manifestPlaceholders["cleartext"] = "false"
        buildConfigField("String", "API_ORIGIN", "\"https://api.artisan.st\"")
        buildConfigField("boolean", "TEST_DEVICE", "false")
    }

    buildTypes {
        create("preview") {
            initWith(getByName("release"))
            applicationIdSuffix = ".preview"
            signingConfig = signingConfigs.getByName("debug")
            matchingFallbacks += listOf("release")
        }
        debug {
            applicationIdSuffix = ".debug"
            if (providers.gradleProperty("testDevice").orNull == "true") {
                manifestPlaceholders["cleartext"] = "true"
                buildConfigField("String", "API_ORIGIN", "\"http://127.0.0.1:8841\"")
                buildConfigField("boolean", "TEST_DEVICE", "true")
            }
        }
    }
    sourceSets["main"].assets.srcDir("../dist/client")
    buildFeatures.buildConfig = true
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("androidx.activity:activity-ktx:1.11.0")
    implementation("androidx.fragment:fragment:1.8.9")
}

tasks.named("preBuild") {
    doFirst {
        check(file("../dist/client/index.html").exists()) { "Build the Passwords client with pnpm build first." }
    }
}

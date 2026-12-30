plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// A versão do APK é a do package.json: 1.0.58 vira versionCode 10058.
val appVersion: String = Regex("\"version\"\\s*:\\s*\"(\\d+\\.\\d+\\.\\d+)")
    .find(rootProject.file("../package.json").readText())
    ?.groupValues?.get(1)
    ?: error("package.json sem uma versão no formato 1.2.3")
val appVersionCode: Int = appVersion.split(".").map { it.toInt() }.let { (major, minor, patch) ->
    require(minor <= 99 && patch <= 99) { "versionCode só comporta minor e patch até 99: $appVersion" }
    major * 10000 + minor * 100 + patch
}
// Chave fixa vinda dos secrets do GitHub; sem ela vale a chave de depuração da máquina que compila.
val nexoKeystore: String? = System.getenv("NEXO_KEYSTORE_FILE")?.takeIf { it.isNotBlank() }

android {
    namespace = "com.nexopokebot.mobile"
    compileSdk = 34
    ndkVersion = "26.1.10909125"

    defaultConfig {
        applicationId = "com.nexopokebot.mobile"
        minSdk = 26
        targetSdk = 34
        versionCode = appVersionCode
        versionName = appVersion

        ndk {
            abiFilters += listOf("arm64-v8a")
        }
        externalNativeBuild {
            cmake {
                arguments += listOf("-DANDROID_STL=c++_shared")
            }
        }
    }

    externalNativeBuild {
        cmake {
            path = file("src/main/cpp/CMakeLists.txt")
            version = "3.22.1"
        }
    }

    sourceSets {
        getByName("main") {
            // libnode.so prebuilt (layout bin/<abi>/libnode.so), baixado pelo CI em android/app/libnode
            jniLibs.srcDirs("libnode/bin")
        }
    }

    packaging {
        jniLibs {
            // .so extraidos em disco: APK menor e dlopen simples
            useLegacyPackaging = true
            pickFirsts += listOf("**/libnode.so", "**/libc++_shared.so")
        }
    }

    signingConfigs {
        if (nexoKeystore != null) {
            create("nexo") {
                storeFile = file(nexoKeystore)
                storePassword = System.getenv("NEXO_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("NEXO_KEY_ALIAS")
                keyPassword = System.getenv("NEXO_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            signingConfigs.findByName("nexo")?.let { signingConfig = it }
        }
        // É a que vai para a Release: não depurável, então ninguém com um cabo lê os dados do app.
        release {
            signingConfig = signingConfigs.findByName("nexo") ?: signingConfigs.getByName("debug")
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    lint {
        // O assembleRelease roda um lint que o assembleDebug nunca rodou; ele não deve segurar uma publicação.
        checkReleaseBuilds = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
}

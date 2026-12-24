import javax.xml.parsers.DocumentBuilderFactory
import org.w3c.dom.Element

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

android {
    namespace = "ai.minocorp.openstreamdeck.app"
    compileSdk {
        version = release(37) {
            minorApiLevel = 2
        }
    }

    defaultConfig {
        applicationId = "ai.minocorp.openstreamdeck.app"
        minSdk = 26
        targetSdk = 37
        versionCode = (System.getenv("BUILD_NUMBER")?.toIntOrNull() ?: 1)
        versionName = "0.3.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
        if (!keystorePath.isNullOrBlank()) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            // Phones are ARM. The x86 builds of the native libraries only serve emulators.
            ndk.abiFilters += listOf("arm64-v8a", "armeabi-v7a")
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }

    lint {
        disable += "ChromeOsAbiSupport"
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

// The license screen shows the file this writes: every library in the app, then the texts that cover them.
abstract class LicensesTask : DefaultTask() {
    @get:Input
    abstract val libraries: MapProperty<String, List<String>>

    /** Code under another license than Apache 2.0, by the library that carries it. */
    @get:Input
    abstract val bundled: MapProperty<String, String>

    @get:InputDirectory
    abstract val texts: DirectoryProperty

    @get:OutputDirectory
    abstract val output: DirectoryProperty

    @TaskAction
    fun write() {
        val libraries = libraries.get().toSortedMap()
        val bundled = bundled.get()
        val modules = libraries.keys.map { it.substringBeforeLast(':') }.toSet()
        check(modules.containsAll(bundled.keys)) { "No longer a dependency: ${bundled.keys - modules}" }
        val uncovered = libraries.filter { (library, licenses) ->
            licenses.any { !it.contains("Apache") } && library.substringBeforeLast(':') !in bundled
        }
        check(uncovered.isEmpty()) { "Add the license texts of $uncovered to app/licenses" }

        val sections = listOf(
            "OpenStreamDeck is built with these libraries, under the Apache License 2.0 unless noted below.",
            libraries.keys.joinToString("\n") { it.substringBeforeLast(':') + " " + it.substringAfterLast(':') },
        ) + (bundled.values.sorted() + "Apache-2.0.txt").flatMap { paragraphs(it) }
        output.file("licenses.txt").get().asFile.writeText(sections.joinToString("\n\n"))
    }

    // Unwraps the hard line breaks of a license text, so that it reads well on a narrow screen.
    private fun paragraphs(name: String): List<String> =
        texts.file(name).get().asFile.readText()
            .split(Regex("\\n\\s*\\n"))
            .map { paragraph -> paragraph.lines().joinToString(" ") { it.trim() }.trim() }
            .filter { it.isNotEmpty() }
}

/** The licenses a library's POM declares, or else the ones it inherits from its parent. */
fun licensesOf(coordinates: String): List<String> {
    val pom = configurations.detachedConfiguration(dependencies.create("$coordinates@pom")).singleFile
    val project = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(pom).documentElement
    fun Element.children(name: String) =
        (0 until childNodes.length).map { childNodes.item(it) }.filterIsInstance<Element>().filter { it.tagName == name }
    fun Element.text(name: String) = children(name).single().textContent.trim()

    val names = project.children("licenses").flatMap { it.children("license") }.map { it.text("name") }
    if (names.isNotEmpty()) return names
    val parent = project.children("parent").single()
    return licensesOf("${parent.text("groupId")}:${parent.text("artifactId")}:${parent.text("version")}")
}

androidComponents {
    onVariants { variant ->
        val task = tasks.register<LicensesTask>("licenses${variant.name.replaceFirstChar(Char::uppercase)}") {
            libraries.set(
                provider {
                    variant.runtimeConfiguration.incoming.resolutionResult.allComponents
                        .mapNotNull { it.id as? ModuleComponentIdentifier }
                        // A BOM only pins versions and puts no code in the app.
                        .filterNot { it.module.endsWith("-bom") }
                        .associate { id -> id.displayName to licensesOf(id.displayName) }
                },
            )
            bundled.set(
                mapOf(
                    "androidx.camera:camera-core" to "libyuv.txt",
                    "com.google.crypto.tink:tink-android" to "protobuf.txt",
                    "com.squareup.okhttp3:okhttp-android" to "public-suffix-list.txt",
                    "org.checkerframework:checker-qual" to "checker-qual.txt",
                ),
            )
            texts.set(layout.projectDirectory.dir("licenses"))
        }
        variant.sources.assets?.addGeneratedSourceDirectory(task, LicensesTask::output)
    }
}

dependencies {
    implementation(project(":deck-kit"))
    implementation(project(":deck-ui"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.material3.adaptive)
    implementation(libs.androidx.compose.ui.tooling.preview)

    implementation(libs.androidx.camera.core)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.compose)
    implementation(libs.zxing.cpp)

    implementation(libs.androidx.datastore)
    implementation(libs.tink.android)

    debugImplementation(libs.androidx.compose.ui.tooling)
    debugImplementation(libs.androidx.compose.ui.test.manifest)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)

    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.test.junit)
    androidTestImplementation(libs.androidx.test.runner)
}

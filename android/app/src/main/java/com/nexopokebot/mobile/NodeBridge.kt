package com.nexopokebot.mobile

/** JNI bridge to libnexonode.so (nodejs-mobile). Only call from the ":node" process, once. */
object NodeBridge {
    init {
        System.loadLibrary("nexonode")
        System.loadLibrary("node")
    }

    external fun startNodeWithArguments(
        args: Array<String>,
        modulesPath: String?,
        envVars: Array<String>?
    ): Int
}

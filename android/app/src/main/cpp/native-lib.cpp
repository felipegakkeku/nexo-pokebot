#include <jni.h>
#include <android/log.h>
#include <pthread.h>
#include <unistd.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <string>
#include <vector>
#include "node.h"

#define LOG_TAG "NEXONODE"

static int g_pipe_fds[2] = {-1, -1};
static bool g_started = false;

static void *pump_logs(void *) {
    char buf[2048];
    std::string line;
    ssize_t n;
    while ((n = read(g_pipe_fds[0], buf, sizeof(buf))) > 0) {
        for (ssize_t i = 0; i < n; i++) {
            if (buf[i] == '\n') {
                __android_log_write(ANDROID_LOG_INFO, LOG_TAG, line.c_str());
                line.clear();
            } else {
                line.push_back(buf[i]);
            }
        }
        if (line.size() > 4000) {
            __android_log_write(ANDROID_LOG_INFO, LOG_TAG, line.c_str());
            line.clear();
        }
    }
    if (!line.empty()) __android_log_write(ANDROID_LOG_INFO, LOG_TAG, line.c_str());
    return nullptr;
}

static void redirect_output_to_logcat() {
    setvbuf(stdout, nullptr, _IONBF, 0);
    setvbuf(stderr, nullptr, _IONBF, 0);
    if (pipe(g_pipe_fds) != 0) return;
    dup2(g_pipe_fds[1], STDOUT_FILENO);
    dup2(g_pipe_fds[1], STDERR_FILENO);
    close(g_pipe_fds[1]);
    g_pipe_fds[1] = -1;
    pthread_t t;
    if (pthread_create(&t, nullptr, pump_logs, nullptr) == 0) pthread_detach(t);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_nexopokebot_mobile_NodeBridge_startNodeWithArguments(
        JNIEnv *env, jobject /* this */, jobjectArray args, jstring modulesPath, jobjectArray envVars) {
    if (g_started) return -2;  // node::Start only once per process
    g_started = true;

    // Environment ("KEY=VALUE" entries) before node starts.
    if (envVars != nullptr) {
        jsize ec = env->GetArrayLength(envVars);
        for (jsize i = 0; i < ec; i++) {
            jstring js = (jstring) env->GetObjectArrayElement(envVars, i);
            if (js == nullptr) continue;
            const char *c = env->GetStringUTFChars(js, nullptr);
            if (c != nullptr) {
                const char *eq = strchr(c, '=');
                if (eq != nullptr && eq != c) {
                    std::string key(c, eq - c);
                    setenv(key.c_str(), eq + 1, 1);
                }
                env->ReleaseStringUTFChars(js, c);
            }
            env->DeleteLocalRef(js);
        }
    }
    if (modulesPath != nullptr) {
        const char *mp = env->GetStringUTFChars(modulesPath, nullptr);
        if (mp != nullptr) {
            setenv("NODE_PATH", mp, 1);
            env->ReleaseStringUTFChars(modulesPath, mp);
        }
    }

    if (args == nullptr) return -1;
    jsize argc = env->GetArrayLength(args);
    if (argc <= 0) return -3;

    // libuv uv_setup_args requires all argv strings in ONE contiguous buffer.
    std::vector<std::string> items;
    size_t total = 0;
    for (jsize i = 0; i < argc; i++) {
        jstring js = (jstring) env->GetObjectArrayElement(args, i);
        if (js == nullptr) return -1;
        const char *c = env->GetStringUTFChars(js, nullptr);
        items.emplace_back(c ? c : "");
        total += items.back().size() + 1;
        if (c) env->ReleaseStringUTFChars(js, c);
        env->DeleteLocalRef(js);
    }
    char *buffer = (char *) calloc(total + 1, 1);
    char **argv = (char **) calloc((size_t) argc + 1, sizeof(char *));
    if (buffer == nullptr || argv == nullptr) {
        free(buffer);
        free(argv);
        return -1;
    }
    char *cur = buffer;
    for (jsize i = 0; i < argc; i++) {
        memcpy(cur, items[i].c_str(), items[i].size() + 1);
        argv[i] = cur;
        cur += items[i].size() + 1;
    }
    argv[argc] = nullptr;

    redirect_output_to_logcat();
    return node::Start((int) argc, argv);
}

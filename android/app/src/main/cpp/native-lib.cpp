#include <jni.h>
#include <string>
#include <cstdlib>
#include <cstring>
#include "node.h"

extern "C" JNIEXPORT jint JNICALL
Java_ru_scambox_app_HostService_startNodeWithArguments(JNIEnv *env, jobject /*this*/, jobjectArray arguments) {
    jsize argc = env->GetArrayLength(arguments);
    int c_arguments_size = 0;
    for (int i = 0; i < argc; i++) {
        jstring s = (jstring) env->GetObjectArrayElement(arguments, i);
        const char *c = env->GetStringUTFChars(s, nullptr);
        c_arguments_size += strlen(c) + 1;
        env->ReleaseStringUTFChars(s, c);
    }
    char *args_buffer = (char *) calloc(c_arguments_size, sizeof(char));
    char *argv[argc];
    char *current = args_buffer;
    for (int i = 0; i < argc; i++) {
        jstring s = (jstring) env->GetObjectArrayElement(arguments, i);
        const char *c = env->GetStringUTFChars(s, nullptr);
        size_t len = strlen(c);
        strncpy(current, c, len);
        argv[i] = current;
        current += len + 1;
        env->ReleaseStringUTFChars(s, c);
    }
    int rc = node::Start(argc, argv);
    free(args_buffer);
    return jint(rc);
}

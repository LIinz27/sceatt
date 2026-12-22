# Toolchain build Android tanpa Gradle (VM103). Pakai: . scripts/env.sh
export JAVA_HOME="$HOME/.local/opt/jdk-17"
export ANDROID_HOME="$HOME/android-sdk"
export ANDROID_NDK_HOME="$ANDROID_HOME/ndk/android-ndk-r27c"
export PATH="$JAVA_HOME/bin:$HOME/.cargo/bin:$ANDROID_HOME/build-tools/34.0.0:$ANDROID_HOME/platform-tools:$PATH"

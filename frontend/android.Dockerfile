# Image de build Android : rien à installer sur la machine de l'humain.
# JDK 21 + Node 24 + SDK Android (cmdline-tools, platform, build-tools) + cwebp.
# Utilisée par `make apk` / `make apk-release` (voir Makefile racine).
FROM eclipse-temurin:21-jdk-noble

# Node : même version majeure que l'image de dev (glibc ici, Alpine/musl là-bas :
# les node_modules ne sont donc PAS partagés, chacun a son volume)
COPY --from=docker.io/library/node:24-bookworm-slim /usr/local/bin/node /usr/local/bin/node
COPY --from=docker.io/library/node:24-bookworm-slim /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && apt-get update \
 && apt-get install -y --no-install-recommends unzip webp \
 && rm -rf /var/lib/apt/lists/*

ENV ANDROID_HOME=/opt/android-sdk
ENV PATH=$PATH:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools
ARG CMDLINE_TOOLS=17093898
# versions visées par Capacitor 9 (android/variables.gradle : compileSdkVersion = 37).
# Le SDK est aussi monté en volume nommé par `make apk` : Gradle y télécharge ce
# qui manquerait (licences déjà acceptées) et le garde pour les builds suivants.
ARG ANDROID_PLATFORM=37
ARG BUILD_TOOLS=37.0.0
RUN mkdir -p $ANDROID_HOME/cmdline-tools \
 && curl -fsSL -o /tmp/tools.zip https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS}_latest.zip \
 && unzip -q /tmp/tools.zip -d /tmp/tools && mv /tmp/tools/cmdline-tools $ANDROID_HOME/cmdline-tools/latest \
 && rm -rf /tmp/tools /tmp/tools.zip \
 && yes | sdkmanager --licenses >/dev/null \
 && sdkmanager "platform-tools" "platforms;android-${ANDROID_PLATFORM}" "build-tools;${BUILD_TOOLS}" >/dev/null

# cache Gradle (volume nommé : les builds suivants ne retéléchargent rien)
ENV GRADLE_USER_HOME=/cache/gradle
WORKDIR /app

#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
SDK_DIR="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/Library/Android/sdk}}"
BUILD_TOOLS="$SDK_DIR/build-tools/35.0.0"
ANDROID_JAR="$SDK_DIR/platforms/android-35/android.jar"
ESBUILD="$ROOT_DIR/tools/node_modules/.bin/esbuild"

AAPT2="$BUILD_TOOLS/aapt2"
D8="$BUILD_TOOLS/d8"
ZIPALIGN="$BUILD_TOOLS/zipalign"
APKSIGNER="$BUILD_TOOLS/apksigner"

BUILD_DIR="$ROOT_DIR/build"
GEN_DIR="$BUILD_DIR/gen"
CLASS_DIR="$BUILD_DIR/classes"
DEX_DIR="$BUILD_DIR/dex"
DIST_DIR="$ROOT_DIR/dist"
KEYSTORE="${SPARKREAD_KEYSTORE:-$BUILD_DIR/debug.keystore}"
VERSION_NAME="$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' "$ROOT_DIR/AndroidManifest.xml")"

EDITION="personal"
BETA_DAYS="${BETA_DAYS:-30}"
BETA_API_BASE="${BETA_API_BASE:-}" 

for arg in "$@"; do
  case "$arg" in
    --oss) EDITION="oss" ;;
    --beta) EDITION="beta" ;;
    --qa) EDITION="qa" ;;
    --personal) EDITION="personal" ;;
    *)
      printf 'Unknown argument: %s (supported: --oss, --beta, --qa, --personal)\n' "$arg" >&2
      exit 1
      ;;
  esac
done

echo "[1/6] 编译前端 JSX -> ES2020 JS (模式: $EDITION, 版本: v$VERSION_NAME)..."
mkdir -p "$ROOT_DIR/assets/www/js"
cp "$ROOT_DIR/web-src/theme-init.js" "$ROOT_DIR/assets/www/js/theme-init.js"
for f in build-config cloud-client icons data reading-data reading-hygiene coach-engine coach-skills wordbook-engine reading-mark-layer ink-engine practice-canvas pack-engine cet-practice-source components-exam preview-paper-cabinet components-reading components-ai-memory components-vocabulary components-reader components-shell app pdf-source srs-engine book-engine book-catalog import-agent import-workflow components-import-quick; do
  "$ESBUILD" "$ROOT_DIR/web-src/$f.jsx" \
    --target=es2020 \
    --minify \
    --outfile="$ROOT_DIR/assets/www/js/$f.js"
done
REACT_WEBVIEW="$ROOT_DIR/tools/react-webview.mjs"
REACT_DOM_WEBVIEW="$ROOT_DIR/tools/react-dom-webview.mjs"
NODE_PATH="$ROOT_DIR/tools/node_modules" "$ESBUILD" "$ROOT_DIR/web-src/coach-markdown.jsx" \
  --bundle --target=es2020 --minify \
  --alias:react="$REACT_WEBVIEW" --alias:react/jsx-runtime="$REACT_WEBVIEW" \
  --outfile="$ROOT_DIR/assets/www/js/coach-markdown.js"

ASSETS_SRC="$ROOT_DIR/assets"
MANIFEST_SRC="$ROOT_DIR/AndroidManifest.xml"
EXTRA_AAPT_ARGS=()
OUT_APK="$DIST_DIR/SparkRead-CET6-v$VERSION_NAME.apk"

if [ "$EDITION" = "beta" ] || [ "$EDITION" = "qa" ]; then
  if [ -z "$BETA_API_BASE" ]; then
    printf '构建 --%s 需要先设置 BETA_API_BASE（云端服务地址，例如 https://api.example.com）\n' "$EDITION" >&2
    exit 1
  fi
  PKG_SUFFIX="$EDITION"
  APP_LABEL="英味达内测"
  APK_PREFIX="YingWeiDa-Beta"
  if [ "$EDITION" = "qa" ]; then
    APP_LABEL="英味达预览"
    APK_PREFIX="YingWeiDa-Preview"
  fi
  echo "[1.5/6] 组装${APP_LABEL}资源包（独立包名 dev.lilzee.cet6listening.${PKG_SUFFIX}，9 套全真题 + 6 套逐句精听，有效期 ${BETA_DAYS} 天）..."
  BETA_ASSETS="$BUILD_DIR/beta-assets"
  rm -rf "$BETA_ASSETS"
  mkdir -p "$BETA_ASSETS/www/assets/audio" "$BETA_ASSETS/www/js" "$BETA_ASSETS/www/vendor"

  # 生成独立 Manifest（保留源码类全限定名，覆盖桌面名称，确保不破坏已有数据与其它包并存）
  BETA_MANIFEST="$BUILD_DIR/beta-AndroidManifest.xml"
  awk '{print} /^    <uses-permission android:name="android.permission.INTERNET" \/>$/{print "    <uses-permission android:name=\"android.permission.REQUEST_INSTALL_PACKAGES\" />"}' \
      "$ROOT_DIR/AndroidManifest.xml" \
    | sed -e "s/android:label=\"英味达\"/android:label=\"${APP_LABEL}\"/" \
      -e 's/android:name="\.MainActivity"/android:name="dev.lilzee.cet6listening.MainActivity"/' \
      -e "s/dev\.lilzee\.cet6listening\.apkprovider/dev.lilzee.cet6listening.${PKG_SUFFIX}.apkprovider/" \
      > "$BETA_MANIFEST"
  MANIFEST_SRC="$BETA_MANIFEST"
  EXTRA_AAPT_ARGS=(--rename-manifest-package "dev.lilzee.cet6listening.${PKG_SUFFIX}")
  # 内测/预览版的云端地址可能是明文 HTTP：仅在构建时把该主机加进网络安全配置，仓库里不写死任何地址
  BETA_HOST="$(printf '%s' "$BETA_API_BASE" | sed -E 's#^[A-Za-z]+://([^/:]+).*#\1#')"
  if [ -n "$BETA_HOST" ]; then
    RES_DIR="$BUILD_DIR/res-built"
    rm -rf "$RES_DIR"
    cp -R "$ROOT_DIR/res" "$RES_DIR"
    awk -v host="$BETA_HOST" '{print} /<\/domain-config>/{print "        <domain includeSubdomains=\"false\">" host "</domain>"}' \
      "$ROOT_DIR/res/xml/network_security_config.xml" > "$RES_DIR/xml/network_security_config.xml"
  fi

  # v1.9.0 起 --beta 与 --qa 统一启用「纸墨书房」界面与最新编译产物
  sed 's/<html lang="zh-CN">/<html lang="zh-CN" data-ywd-preview>/' \
    "$ROOT_DIR/assets/www/index.html" > "$BETA_ASSETS/www/index.html"
  cp "$ROOT_DIR/assets/www/shell.css" "$BETA_ASSETS/www/"
  cp "$ROOT_DIR/assets/www/vocabulary.css" "$BETA_ASSETS/www/"
  cp "$ROOT_DIR/assets/www/reader.css" "$BETA_ASSETS/www/"
  cp "$ROOT_DIR/assets/www/study-room.css" "$ROOT_DIR/assets/www/study-edition.css" "$ROOT_DIR/assets/www/study-focus.css" "$BETA_ASSETS/www/"
  cp "$ROOT_DIR/assets/www/word-card.css" "$BETA_ASSETS/www/"
  cp "$ROOT_DIR/assets/www/ink-layer.js" "$BETA_ASSETS/www/"
  for ink in ink-base ink-vocab ink-tutor ink-pages ink-polish ink-tablet; do
    [ -f "$ROOT_DIR/assets/www/$ink.css" ] && cp "$ROOT_DIR/assets/www/$ink.css" "$BETA_ASSETS/www/"
  done
  cp -R "$ROOT_DIR/assets/www/vendor/." "$BETA_ASSETS/www/vendor/"
  cp -R "$ROOT_DIR/assets/www/js/." "$BETA_ASSETS/www/js/"
  cp "$ROOT_DIR/assets/www/assets/dict-core.json" "$BETA_ASSETS/www/assets/"
  cp "$ROOT_DIR/assets/www/assets/study-river.webp" "$ROOT_DIR/assets/www/assets/study-coast.webp" "$ROOT_DIR/assets/www/assets/lexicon-views.webp" "$ROOT_DIR/assets/www/assets/shelf-prints.webp" "$ROOT_DIR/assets/www/assets/shelf-cloth.webp" "$BETA_ASSETS/www/assets/"
  if [ -f "$ROOT_DIR/assets/www/assets/etymology-roots.json" ]; then
    cp "$ROOT_DIR/assets/www/assets/etymology-roots.json" "$BETA_ASSETS/www/assets/"
  fi
  if [ -d "$ROOT_DIR/assets/www/assets/wordbooks" ]; then
    mkdir -p "$BETA_ASSETS/www/assets/wordbooks"
    cp -R "$ROOT_DIR/assets/www/assets/wordbooks/." "$BETA_ASSETS/www/assets/wordbooks/"
  fi
  if [ -d "$ROOT_DIR/assets/www/assets/market-packs" ]; then
    mkdir -p "$BETA_ASSETS/www/assets/market-packs"
    cp -R "$ROOT_DIR/assets/www/assets/market-packs/." "$BETA_ASSETS/www/assets/market-packs/"
  fi
  if [ -d "$ROOT_DIR/beta-assets/audio" ]; then
    cp -R "$ROOT_DIR/beta-assets/audio/." "$BETA_ASSETS/www/assets/audio/"
  fi
  if [ -d "$ROOT_DIR/beta-assets/pay" ]; then
    mkdir -p "$BETA_ASSETS/www/assets/pay"
    cp -R "$ROOT_DIR/beta-assets/pay/." "$BETA_ASSETS/www/assets/pay/"
  fi

  BETA_EXPIRE_AT="$(node -e "console.log(Date.now() + Number(process.argv[1]) * 86400 * 1000)" "$BETA_DAYS")"
  cat > "$BETA_ASSETS/www/js/build-config.js" <<EOF
window.YWD_BUILD={edition:"beta",versionName:"${VERSION_NAME}",apiBase:"${BETA_API_BASE}",hideByok:true,showInvite:false,betaExpireAt:${BETA_EXPIRE_AT},lockHub:false};
EOF

  # 生成内测版 data.js：直接拼接 beta-demo-data（预置 window.BETA_LISTENING_PAPERS，
  # data.jsx 内部对内测版短路、不再抓取完整题库 JSON，beta 包不携带大题库资源）与 data.jsx（完整保留 helper 工具函数）
  BETA_DATA_TMP="$BUILD_DIR/beta-data-combined.jsx"
  cat "$ROOT_DIR/web-src/beta-demo-data.jsx" "$ROOT_DIR/web-src/reading-notes.jsx" "$ROOT_DIR/web-src/data.jsx" > "$BETA_DATA_TMP"

  "$ESBUILD" "$BETA_DATA_TMP" \
    --target=es2020 \
    --minify \
    --outfile="$BETA_ASSETS/www/js/data.js"

  # 生成内测版 reading-data.js：仅暴露 Beta 阅读示范卷 + 索引辅助函数
  # 卷面指令（Directions / Answer Sheet）在抓取时混进了标题与正文，这里统一净化一次
  cat > "$BETA_ASSETS/www/js/reading-data.js" <<'EOF'
window.CET6_READING_PAPERS=(window.ReadingTextHygiene?window.ReadingTextHygiene.sanitizePapers(window.BETA_READING_PAPERS||[]):window.BETA_READING_PAPERS||[]);window.CET6_READING_INDEX={};window.CET6_READING_PAPERS.forEach(function(p){window.CET6_READING_INDEX[p.id]=p;});window.getReadingPaperAndSection=function(pid,sid){var p=window.CET6_READING_INDEX[pid]||window.CET6_READING_PAPERS[0];if(!p)return{paper:null,section:null};var s=p.sections.find(function(x){return x.id===sid;})||p.sections[0];return{paper:p,section:s};};
EOF

  ASSETS_SRC="$BETA_ASSETS"
  OUT_APK="$DIST_DIR/${APK_PREFIX}-v${VERSION_NAME}.apk"
elif [ "$EDITION" = "oss" ]; then
  PKG_SUFFIX="${OSS_PKG_SUFFIX:-oss}"
  APP_LABEL="${OSS_APP_LABEL:-英味达}"
  APK_PREFIX="YingWeiDa-OSS"
  echo "[1.5/6] 组装开源版资源包（独立包名 dev.lilzee.cet6listening.${PKG_SUFFIX}，自带 API Key，无云端依赖）..."
  OSS_ASSETS="$BUILD_DIR/oss-assets"
  rm -rf "$OSS_ASSETS"
  mkdir -p "$OSS_ASSETS"
  cp -R "$ROOT_DIR/assets/www" "$OSS_ASSETS/www"
  rm -f "$OSS_ASSETS/www/index.html.bak-proto"
  sed 's/<html lang="zh-CN">/<html lang="zh-CN" data-ywd-preview>/' \
    "$ROOT_DIR/assets/www/index.html" > "$OSS_ASSETS/www/index.html"
  cat > "$OSS_ASSETS/www/js/build-config.js" <<EOF
window.YWD_BUILD={edition:"oss",versionName:"${VERSION_NAME}",apiBase:"",hideByok:false,showInvite:false,betaExpireAt:0,lockHub:false};
EOF

  OSS_MANIFEST="$BUILD_DIR/oss-AndroidManifest.xml"
  sed -e "s/android:label=\"英味达\"/android:label=\"${APP_LABEL}\"/" \
      -e 's/android:name="\.MainActivity"/android:name="dev.lilzee.cet6listening.MainActivity"/' \
      -e "s/dev\.lilzee\.cet6listening\.apkprovider/dev.lilzee.cet6listening.${PKG_SUFFIX}.apkprovider/" \
      "$ROOT_DIR/AndroidManifest.xml" > "$OSS_MANIFEST"
  MANIFEST_SRC="$OSS_MANIFEST"
  EXTRA_AAPT_ARGS=(--rename-manifest-package "dev.lilzee.cet6listening.${PKG_SUFFIX}")

  ASSETS_SRC="$OSS_ASSETS"
  OUT_APK="$DIST_DIR/${APK_PREFIX}-v${VERSION_NAME}.apk"
fi

echo "[2/6] 准备构建目录与调试签名证书..."
rm -rf "$GEN_DIR" "$CLASS_DIR" "$DEX_DIR" "$BUILD_DIR/res.zip" "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/aligned.apk"
mkdir -p "$GEN_DIR" "$CLASS_DIR" "$DEX_DIR" "$DIST_DIR"

if [ ! -f "$KEYSTORE" ]; then
  if [ -n "${SPARKREAD_KEYSTORE:-}" ]; then
    printf 'Signing keystore not found: %s\n' "$KEYSTORE" >&2
    exit 1
  fi
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -storepass android \
    -keypass android \
    -alias androiddebugkey \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -dname "CN=SparkRead CET6,O=Lilzee,C=CN" >/dev/null 2>&1
fi

echo "[3/6] 编译 Android 资源与 Manifest..."
"$AAPT2" compile --dir "${RES_DIR:-$ROOT_DIR/res}" -o "$BUILD_DIR/res.zip"
"$AAPT2" link \
  -I "$ANDROID_JAR" \
  --manifest "$MANIFEST_SRC" \
  ${EXTRA_AAPT_ARGS[@]+"${EXTRA_AAPT_ARGS[@]}"} \
  -A "$ASSETS_SRC" \
  -0 .mp3 -0 .m4a -0 .json \
  --java "$GEN_DIR" \
  -o "$BUILD_DIR/unaligned.apk" \
  "$BUILD_DIR/res.zip"

echo "[4/6] 编译 Java 源码 (javac --release 11)..."
mkdir -p "$GEN_DIR/dev/lilzee/cet6listening"
CLOUD_BASE_VALUE="$BETA_API_BASE"
if [ "$EDITION" = "oss" ] || [ "$EDITION" = "personal" ]; then
  CLOUD_BASE_VALUE=""
fi
CLOUD_BASE_JAVA="${CLOUD_BASE_VALUE//\\/\\\\}"
CLOUD_BASE_JAVA="${CLOUD_BASE_JAVA//\"/\\\"}"
OTA_PUBKEY_B64=""
if [ -f "$ROOT_DIR/ota-public-key.spki.b64" ]; then
  OTA_PUBKEY_B64="$(tr -d '\r\n ' < "$ROOT_DIR/ota-public-key.spki.b64")"
fi
cat > "$GEN_DIR/dev/lilzee/cet6listening/YwdBuildEnv.java" <<EOF
package dev.lilzee.cet6listening;

final class YwdBuildEnv {
    static final String CLOUD_BASE = "${CLOUD_BASE_JAVA}";
    static final String OTA_PUBLIC_KEY_B64 = "${OTA_PUBKEY_B64}";
}
EOF
javac --release 11 \
  -classpath "$ANDROID_JAR" \
  -d "$CLASS_DIR" \
  $(find "$GEN_DIR" "$ROOT_DIR/src" -name "*.java")

echo "[5/6] 转换 Dalvik 字节码 (d8 --min-api 26)..."
"$D8" --min-api 26 --lib "$ANDROID_JAR" --output "$DEX_DIR" $(find "$CLASS_DIR" -name "*.class")

echo "[6/6] 注入 classes.dex，Zipalign 对齐并签名 APK..."
(cd "$DEX_DIR" && zip -q -r "$BUILD_DIR/unaligned.apk" classes*.dex)
"$ZIPALIGN" -p -f 4 "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/aligned.apk"

"$APKSIGNER" sign \
  --ks "$KEYSTORE" \
  --ks-pass "pass:${SPARKREAD_STORE_PASS:-android}" \
  --key-pass "pass:${SPARKREAD_KEY_PASS:-android}" \
  --ks-key-alias "${SPARKREAD_KEY_ALIAS:-androiddebugkey}" \
  --out "$OUT_APK" \
  "$BUILD_DIR/aligned.apk"

"$APKSIGNER" verify --print-certs "$OUT_APK" | head -n 4
ls -lh "$OUT_APK"

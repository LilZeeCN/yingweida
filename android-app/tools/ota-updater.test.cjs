const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

function loadCloudClient(buildCfg, androidApp) {
  const ctx = {
    window: {
      YWD_BUILD: { ...buildCfg },
      AndroidApp: androidApp,
      addEventListener() {},
      dispatchEvent() {},
      open() {}
    },
    localStorage: { getItem: () => null, setItem() {} },
    CustomEvent: class CustomEvent { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    AbortController: globalThis.AbortController,
    URL: globalThis.URL,
    console,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout
  };
  ctx.window.window = ctx.window;
  const code = fs.readFileSync(path.join(__dirname, '../web-src/cloud-client.jsx'), 'utf8');
  vm.runInNewContext(code, ctx);
  return ctx.window;
}

test('build-ota-bundle excludes static media/config and builds valid signed manifest', async () => {
  const { buildOtaBundle, verifyManifest } = await import('./build-ota-bundle.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ywd-ota-test-'));
  try {
    const src = path.join(tmp, 'www');
    fs.mkdirSync(path.join(src, 'js'), { recursive: true });
    fs.mkdirSync(path.join(src, 'assets', 'audio'), { recursive: true });
    fs.mkdirSync(path.join(src, 'vendor', 'pdfjs'), { recursive: true });
    fs.mkdirSync(path.join(src, 'assets', 'pay'), { recursive: true });

    fs.writeFileSync(path.join(src, 'index.html'), '<html><body>v1.9.9</body></html>');
    fs.writeFileSync(path.join(src, 'index.html.bak'), 'backup');
    fs.writeFileSync(path.join(src, 'js', 'app.js'), 'console.log("app");');
    fs.writeFileSync(path.join(src, 'js', 'build-config.js'), 'window.YWD_BUILD={};');
    fs.writeFileSync(path.join(src, 'assets', 'audio', 'clip.mp3'), 'mp3bytes');
    fs.writeFileSync(path.join(src, 'vendor', 'pdfjs', 'pdf.js'), 'pdfjs');
    fs.writeFileSync(path.join(src, 'assets', 'pay', 'qr.png'), 'png');

    const res = buildOtaBundle({
      sourceDir: src,
      outDir: path.join(tmp, 'out'),
      baseDir: tmp,
      version: '1.9.9',
      minNativeCode: 105,
      notes: 'test bundle'
    });

    const payload = JSON.parse(res.manifest.payload);
    assert.equal(payload.version, '1.9.9');
    assert.equal(payload.minNativeCode, 105);
    assert.ok(payload.files['index.html']);
    assert.ok(payload.files['js/app.js']);
    assert.equal(payload.files['js/build-config.js'], undefined);
    assert.equal(payload.files['assets/audio/clip.mp3'], undefined);
    assert.equal(payload.files['vendor/pdfjs/pdf.js'], undefined);
    assert.equal(payload.files['assets/pay/qr.png'], undefined);
    assert.equal(payload.files['index.html.bak'], undefined);

    for (const [rel, meta] of Object.entries(payload.files)) {
      const objBuf = fs.readFileSync(path.join(res.outDir, 'objects', meta.sha256));
      const expectedSha = crypto.createHash('sha256').update(objBuf).digest('hex');
      assert.equal(expectedSha, meta.sha256, `hash mismatch for ${rel}`);
      assert.equal(objBuf.length, meta.size);
    }

    assert.equal(verifyManifest(res.manifest, res.publicKeyB64), true);

    const tamperedPayload = { ...res.manifest, payload: res.manifest.payload.replace('1.9.9', '9.9.9') };
    assert.equal(verifyManifest(tamperedPayload, res.publicKeyB64), false);

    const tamperedSig = {
      ...res.manifest,
      signature: 'AA' + res.manifest.signature.slice(2)
    };
    assert.equal(verifyManifest(tamperedSig, res.publicKeyB64), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Java SHA256withECDSA verifies Node-signed OTA manifest and rejects tampered payload', async () => {
  const { buildOtaBundle } = await import('./build-ota-bundle.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ywd-java-ecdsa-'));
  try {
    const src = path.join(tmp, 'www');
    fs.mkdirSync(src, { recursive: true });
    fs.writeFileSync(path.join(src, 'index.html'), '<html>ok</html>');

    const res = buildOtaBundle({
      sourceDir: src,
      outDir: path.join(tmp, 'out'),
      // 密钥对放在临时目录：不要生成到仓库源码目录里，否则干净克隆每跑一次测试都会改写受跟踪的公钥文件
      baseDir: tmp,
      version: '1.9.8',
      minNativeCode: 105,
      notes: 'interop check'
    });

    const javaSrc = path.join(tmp, 'VerifyCheck.java');
    fs.writeFileSync(javaSrc, `
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;

public class VerifyCheck {
    public static void main(String[] args) throws Exception {
        byte[] spki = Base64.getDecoder().decode(args[0].trim());
        PublicKey pub = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(spki));
        byte[] payload = Files.readAllBytes(Paths.get(args[1]));
        byte[] sigBytes = Base64.getDecoder().decode(args[2].trim());
        Signature sig = Signature.getInstance("SHA256withECDSA");
        sig.initVerify(pub);
        sig.update(payload);
        System.out.print(sig.verify(sigBytes) ? "VALID" : "INVALID");
    }
}
`);
    execFileSync('javac', ['--release', '11', javaSrc], { stdio: 'pipe' });
    const payloadFile = path.join(tmp, 'payload.txt');
    fs.writeFileSync(payloadFile, res.manifest.payload, 'utf8');
    const pubB64 = res.publicKeyB64;

    const validOut = execFileSync('java', ['-cp', tmp, 'VerifyCheck', pubB64, payloadFile, res.manifest.signature], { encoding: 'utf8' });
    assert.equal(validOut, 'VALID');

    const badFile = path.join(tmp, 'bad-payload.txt');
    fs.writeFileSync(badFile, res.manifest.payload.replace('1.9.8', '1.9.9'), 'utf8');
    const invalidOut = execFileSync('java', ['-cp', tmp, 'VerifyCheck', pubB64, badFile, res.manifest.signature], { encoding: 'utf8' });
    assert.equal(invalidOut, 'INVALID');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('cloud-client getAvailableUpdate selects OTA vs APK vs none accurately', () => {
  const bridge = {
    getEffectiveVersionName: () => '1.9.8',
    getNativeVersionCode: () => 105,
    startOtaUpdate() {},
    startApkUpdate() {},
    applyOtaAndReload() {},
    resumeApkInstall() {}
  };
  const win = loadCloudClient({ edition: 'beta', versionName: '1.9.8', apiBase: 'http://152.32.210.66' }, bridge);

  const otaPreferred = win.getAvailableUpdate({
    latestApp: { version: '1.9.9', sizeMB: '40.0', sha256: 'a'.repeat(64) },
    latestOta: { version: '1.9.9', minNativeCode: 105, notes: 'tiny delta' }
  });
  assert.equal(otaPreferred.available, true);
  assert.equal(otaPreferred.mode, 'ota');
  assert.equal(otaPreferred.version, '1.9.9');

  const needApk = win.getAvailableUpdate({
    latestApp: { version: '2.0.0', sizeMB: '41.0', sha256: 'b'.repeat(64) },
    latestOta: { version: '2.0.0', minNativeCode: 106, notes: 'needs native' }
  });
  assert.equal(needApk.available, true);
  assert.equal(needApk.mode, 'apk');
  assert.equal(needApk.canInApp, true);

  const upToDate = win.getAvailableUpdate({
    latestApp: { version: '1.9.8', sizeMB: '40.0' },
    latestOta: { version: '1.9.8', minNativeCode: 105 }
  });
  assert.equal(upToDate.available, false);

  const webWin = loadCloudClient({ edition: 'beta', versionName: '1.9.8', webFullscreen: true }, bridge);
  assert.equal(webWin.getAvailableUpdate({ latestOta: { version: '1.9.9', minNativeCode: 105 } }).available, false);

  const readyUi = win.getUpdateUiModel(
    { latestOta: { version: '1.9.9', minNativeCode: 105, notes: 'UI 优化' } },
    { mode: 'ota', phase: 'ready', version: '1.9.9', changedFiles: 3, totalBytes: 186 * 1024 }
  );
  assert.equal(readyUi.visible, true);
  assert.equal(readyUi.primaryLabel, '立即生效');
  assert.match(readyUi.title, /186 KB/);

  const permUi = win.getUpdateUiModel({}, { mode: 'apk', phase: 'need_permission', version: '2.0.0' });
  assert.equal(permUi.visible, true);
  assert.equal(permUi.primaryLabel, '继续安装');
});

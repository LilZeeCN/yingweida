#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_DIR = path.resolve(__dirname, '..');

export function defaultKeyPaths(baseDir = ANDROID_DIR) {
  return {
    privateKeyPath: path.join(baseDir, 'build', 'ota-signing-key.pem'),
    publicKeyPath: path.join(baseDir, 'ota-public-key.spki.b64'),
  };
}

export function ensureKeypair(opts = {}) {
  const defaults = defaultKeyPaths(opts.baseDir || ANDROID_DIR);
  const privateKeyPath = opts.privateKeyPath || defaults.privateKeyPath;
  const publicKeyPath = opts.publicKeyPath || defaults.publicKeyPath;
  fs.mkdirSync(path.dirname(privateKeyPath), { recursive: true });
  fs.mkdirSync(path.dirname(publicKeyPath), { recursive: true });

  let privatePem;
  let spkiB64;
  if (fs.existsSync(privateKeyPath)) {
    privatePem = fs.readFileSync(privateKeyPath, 'utf8');
    const pubKey = crypto.createPublicKey(privatePem);
    spkiB64 = pubKey.export({ type: 'spki', format: 'der' }).toString('base64');
  } else {
    const pair = crypto.generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
      publicKeyEncoding: { type: 'spki', format: 'der' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    privatePem = pair.privateKey;
    spkiB64 = Buffer.from(pair.publicKey).toString('base64');
    fs.writeFileSync(privateKeyPath, privatePem, { mode: 0o600 });
  }
  fs.writeFileSync(publicKeyPath, spkiB64 + '\n', 'utf8');
  return { privateKeyPath, publicKeyPath, privatePem, publicKeyB64: spkiB64 };
}

export function shouldExcludeOtaPath(relPath) {
  const rel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!rel) return true;
  const base = path.posix.basename(rel);
  if (base === '.DS_Store' || /\.bak(?:[-._]|$)/i.test(base)) return true;
  if (rel === 'js/build-config.js') return true;
  if (rel.startsWith('assets/audio/') || rel === 'assets/audio') return true;
  if (rel.startsWith('vendor/') || rel === 'vendor') return true;
  if (rel.startsWith('assets/pay/') || rel === 'assets/pay') return true;
  return false;
}

export function collectOtaFiles(sourceDir) {
  const out = [];
  function walk(absDir, relPrefix) {
    const entries = fs.readdirSync(absDir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      const absPath = path.join(absDir, ent.name);
      const relPath = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        if (shouldExcludeOtaPath(relPath + '/')) continue;
        walk(absPath, relPath);
      } else if (ent.isFile()) {
        if (shouldExcludeOtaPath(relPath)) continue;
        out.push({ absPath, relPath });
      }
    }
  }
  walk(path.resolve(sourceDir), '');
  out.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return out;
}

export function verifyManifest(manifest, publicKeyB64) {
  if (!manifest || typeof manifest.payload !== 'string' || typeof manifest.signature !== 'string') {
    return false;
  }
  const spkiDer = Buffer.from(String(publicKeyB64 || '').trim(), 'base64');
  const pubKey = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
  const sigBuf = Buffer.from(manifest.signature.trim(), 'base64');
  return crypto.verify('sha256', Buffer.from(manifest.payload, 'utf8'), pubKey, sigBuf);
}

function readManifestMeta() {
  const manifestPath = path.join(ANDROID_DIR, 'AndroidManifest.xml');
  const txt = fs.readFileSync(manifestPath, 'utf8');
  const vName = /android:versionName="([^"]+)"/.exec(txt)?.[1] || '1.9.8';
  const vCode = Number(/android:versionCode="(\d+)"/.exec(txt)?.[1] || '105');
  return { version: vName, minNativeCode: vCode };
}

export function buildOtaBundle(opts = {}) {
  const meta = readManifestMeta();
  const sourceDir = path.resolve(opts.sourceDir || path.join(ANDROID_DIR, 'build', 'beta-assets', 'www'));
  const outDir = path.resolve(opts.outDir || path.join(ANDROID_DIR, 'dist', 'ota'));
  const version = String(opts.version || meta.version).trim();
  const minNativeCode = Number(opts.minNativeCode ?? meta.minNativeCode);
  const notes = String(opts.notes || '').trim();
  const channel = String(opts.channel || 'beta').trim();
  const publishedAt = Number(opts.publishedAt || Date.now());

  if (!fs.existsSync(sourceDir)) {
    throw new Error(`OTA source directory does not exist: ${sourceDir}`);
  }
  const { privatePem, publicKeyB64 } = ensureKeypair({
    privateKeyPath: opts.privateKeyPath,
    publicKeyPath: opts.publicKeyPath,
    baseDir: opts.baseDir,
  });

  const objectsDir = path.join(outDir, 'objects');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(objectsDir, { recursive: true });

  const entries = collectOtaFiles(sourceDir);
  const files = {};
  let totalBytes = 0;
  for (const item of entries) {
    const buf = fs.readFileSync(item.absPath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const dst = path.join(objectsDir, sha256);
    if (!fs.existsSync(dst)) {
      fs.writeFileSync(dst, buf);
    }
    files[item.relPath] = { sha256, size: buf.length };
    totalBytes += buf.length;
  }

  const payloadObj = {
    schema: 1,
    channel,
    version,
    minNativeCode,
    notes,
    publishedAt,
    files,
  };
  const payload = JSON.stringify(payloadObj);
  const signature = crypto.sign('sha256', Buffer.from(payload, 'utf8'), privatePem).toString('base64');
  const manifest = { payload, signature };
  if (!verifyManifest(manifest, publicKeyB64)) {
    throw new Error('Self-verification of signed OTA manifest failed');
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return {
    outDir,
    manifestPath: path.join(outDir, 'manifest.json'),
    version,
    minNativeCode,
    fileCount: entries.length,
    uniqueObjects: fs.readdirSync(objectsDir).length,
    totalBytes,
    publicKeyB64,
    manifest,
  };
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--keygen-only') args.keygenOnly = true;
    else if (a === '--source') args.sourceDir = argv[++i];
    else if (a === '--out') args.outDir = argv[++i];
    else if (a === '--version') args.version = argv[++i];
    else if (a === '--min-native') args.minNativeCode = Number(argv[++i]);
    else if (a === '--notes') args.notes = argv[++i];
    else if (a === '--channel') args.channel = argv[++i];
    else throw new Error(`Unknown CLI flag: ${a}`);
  }
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.keygenOnly) {
    const keys = ensureKeypair();
    console.log(`OTA keypair ready: private=${keys.privateKeyPath}, public=${keys.publicKeyPath}`);
  } else {
    const res = buildOtaBundle(opts);
    console.log(
      `OTA bundle built: v${res.version} (minNative=${res.minNativeCode}), ${res.fileCount} files, `
      + `${res.uniqueObjects} objects, ${(res.totalBytes / 1024).toFixed(1)} KB -> ${res.outDir}`
    );
  }
}

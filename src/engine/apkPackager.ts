import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { crc32 } from './pngGenerator';
import { parseAxmlManifest } from './axml';
import { verifyResourcesArsc } from './arsc';
import { verifyDexBinary } from './dex';

const APK_SIG_BLOCK_MAGIC = Buffer.from('APK Sig Block 42', 'ascii');
const APK_SIGNATURE_SCHEME_V2_BLOCK_ID = 0x7109871a;
const APK_SIGNATURE_SCHEME_V3_BLOCK_ID = 0xf05368c0;
const SIG_ALG_RSA_PKCS1_V1_5_WITH_SHA256 = 0x0103;
const CHUNK_SIZE = 1024 * 1024; // 1MB

export interface ApkInputEntry {
  path: string;
  data: Buffer;
  compress?: boolean;
}

export interface SigningKeyMaterial {
  privateKeyPem: string;
  certPem: string;
  certDerBase64: string;
  publicKeyDerBase64: string;
  pkcs12Base64: string;
  alias: string;
  password: string;
  sha256Fingerprint: string;
}

export function generateSigningKeyMaterial(
  commonName: string,
  alias = 'droidforge_release',
  password = 'droidforge-keystore',
): SigningKeyMaterial {
  const safeCn = commonName.replace(/[^a-zA-Z0-9 ._-]/g, '').slice(0, 48) || 'DroidForge App';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'df-key-'));

  try {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'der' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const privPath = path.join(tmpDir, 'key.pem');
    const certPemPath = path.join(tmpDir, 'cert.pem');
    const certDerPath = path.join(tmpDir, 'cert.der');
    const p12Path = path.join(tmpDir, 'keystore.p12');

    fs.writeFileSync(privPath, privateKey, { mode: 0o600 });

    execFileSync(
      'openssl',
      [
        'req',
        '-new',
        '-x509',
        '-key',
        privPath,
        '-out',
        certPemPath,
        '-days',
        '10000',
        '-subj',
        `/CN=${safeCn}/O=DroidForge Studio/C=US`,
      ],
      { stdio: 'pipe' },
    );

    execFileSync(
      'openssl',
      ['x509', '-in', certPemPath, '-outform', 'DER', '-out', certDerPath],
      { stdio: 'pipe' },
    );

    execFileSync(
      'openssl',
      [
        'pkcs12',
        '-export',
        '-inkey',
        privPath,
        '-in',
        certPemPath,
        '-name',
        alias,
        '-passout',
        `pass:${password}`,
        '-out',
        p12Path,
      ],
      { stdio: 'pipe' },
    );

    const certPem = fs.readFileSync(certPemPath, 'utf8');
    const certDer = fs.readFileSync(certDerPath);
    const p12Buf = fs.readFileSync(p12Path);
    const fpRaw = crypto.createHash('sha256').update(certDer).digest('hex').toUpperCase();
    const sha256Fingerprint = fpRaw.match(/.{2}/g)?.join(':') ?? fpRaw;

    return {
      privateKeyPem: privateKey,
      certPem,
      certDerBase64: certDer.toString('base64'),
      publicKeyDerBase64: Buffer.from(publicKey).toString('base64'),
      pkcs12Base64: p12Buf.toString('base64'),
      alias,
      password,
      sha256Fingerprint,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function generatePkcs7Signature(certSfBuf: Buffer, keyMaterial: SigningKeyMaterial): Buffer {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'df-cms-'));
  try {
    const sfPath = path.join(tmpDir, 'CERT.SF');
    const keyPath = path.join(tmpDir, 'key.pem');
    const certPath = path.join(tmpDir, 'cert.pem');
    const outPath = path.join(tmpDir, 'CERT.RSA');

    fs.writeFileSync(sfPath, certSfBuf);
    fs.writeFileSync(keyPath, keyMaterial.privateKeyPem, { mode: 0o600 });
    fs.writeFileSync(certPath, keyMaterial.certPem);

    execFileSync(
      'openssl',
      [
        'cms',
        '-sign',
        '-binary',
        '-noattr',
        '-in',
        sfPath,
        '-signer',
        certPath,
        '-inkey',
        keyPath,
        '-outform',
        'DER',
        '-md',
        'sha256',
        '-out',
        outPath,
      ],
      { stdio: 'pipe' },
    );

    return fs.readFileSync(outPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function shouldKeepUncompressed(entryPath: string, explicit?: boolean): boolean {
  if (explicit === false) return true;
  if (explicit === true) return false;
  const lower = entryPath.toLowerCase();
  return (
    lower === 'resources.arsc' ||
    lower.endsWith('.so') ||
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.webp') ||
    lower.startsWith('assets/')
  );
}

interface BuiltZipSections {
  section1: Buffer;
  centralDir: Buffer;
  eocd: Buffer;
  entriesMeta: Array<{
    path: string;
    uncompressed: boolean;
    dataOffset: number;
    compressedSize: number;
    uncompressedSize: number;
  }>;
}

function buildZipSections(entries: ApkInputEntry[]): BuiltZipSections {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  const entriesMeta: BuiltZipSections['entriesMeta'] = [];
  let offset = 0;

  // Fixed DOS timestamp for deterministic reproducible builds
  const dosTime = 0x5800;
  const dosDate = 0x5d79; // 2026-11-25

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.path, 'utf8');
    const keepUncompressed = shouldKeepUncompressed(entry.path, entry.compress);
    const method = keepUncompressed ? 0 : 8;
    const compressedData = keepUncompressed ? entry.data : zlib.deflateRawSync(entry.data, { level: 6 });
    const entryCrc = crc32(entry.data);

    // ZipAlign: ensure data payload for uncompressed entries starts on a 4-byte boundary
    const padLen = keepUncompressed
      ? (4 - ((offset + 30 + nameBuf.length) % 4)) % 4
      : 0;
    const extraBuf = padLen > 0 ? Buffer.alloc(padLen) : Buffer.alloc(0);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(entryCrc, 14);
    localHeader.writeUInt32LE(compressedData.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(extraBuf.length, 28);

    const dataOffset = offset + 30 + nameBuf.length + extraBuf.length;
    localParts.push(localHeader, nameBuf, extraBuf, compressedData);

    const cdHeader = Buffer.alloc(46);
    cdHeader.writeUInt32LE(0x02014b50, 0);
    cdHeader.writeUInt16LE(20, 4); // version made by
    cdHeader.writeUInt16LE(20, 6); // version needed
    cdHeader.writeUInt16LE(0x0800, 8); // UTF-8
    cdHeader.writeUInt16LE(method, 10);
    cdHeader.writeUInt16LE(dosTime, 12);
    cdHeader.writeUInt16LE(dosDate, 14);
    cdHeader.writeUInt32LE(entryCrc, 16);
    cdHeader.writeUInt32LE(compressedData.length, 20);
    cdHeader.writeUInt32LE(entry.data.length, 24);
    cdHeader.writeUInt16LE(nameBuf.length, 28);
    cdHeader.writeUInt16LE(0, 30); // extra len
    cdHeader.writeUInt16LE(0, 32); // comment len
    cdHeader.writeUInt16LE(0, 34); // disk start
    cdHeader.writeUInt16LE(0, 36); // internal attrs
    cdHeader.writeUInt32LE(0, 38); // external attrs
    cdHeader.writeUInt32LE(offset, 42); // local header offset

    cdParts.push(cdHeader, nameBuf);

    entriesMeta.push({
      path: entry.path,
      uncompressed: keepUncompressed,
      dataOffset,
      compressedSize: compressedData.length,
      uncompressedSize: entry.data.length,
    });

    offset = dataOffset + compressedData.length;
  }

  const section1 = Buffer.concat(localParts);
  const centralDir = Buffer.concat(cdParts);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(section1.length, 16);
  eocd.writeUInt16LE(0, 20);

  return { section1, centralDir, eocd, entriesMeta };
}

function lp(buf: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32LE(buf.length, 0);
  return Buffer.concat([len, buf]);
}

function u32le(v: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v >>> 0, 0);
  return b;
}

function computeApkSectionDigest(section1: Buffer, centralDir: Buffer, eocd: Buffer): Buffer {
  const chunkDigests: Buffer[] = [];
  for (const section of [section1, centralDir, eocd]) {
    let pos = 0;
    if (section.length === 0) {
      const prefix = Buffer.alloc(5);
      prefix[0] = 0xa5;
      prefix.writeUInt32LE(0, 1);
      chunkDigests.push(crypto.createHash('sha256').update(prefix).digest());
      continue;
    }
    while (pos < section.length) {
      const slice = section.subarray(pos, Math.min(pos + CHUNK_SIZE, section.length));
      const prefix = Buffer.alloc(5);
      prefix[0] = 0xa5;
      prefix.writeUInt32LE(slice.length, 1);
      chunkDigests.push(crypto.createHash('sha256').update(prefix).update(slice).digest());
      pos += slice.length;
    }
  }

  const topPrefix = Buffer.alloc(5);
  topPrefix[0] = 0x5a;
  topPrefix.writeUInt32LE(chunkDigests.length, 1);
  const hasher = crypto.createHash('sha256').update(topPrefix);
  for (const d of chunkDigests) hasher.update(d);
  return hasher.digest();
}

function buildV2AndV3SignedBlock(
  digest: Buffer,
  certDer: Buffer,
  publicKeyDer: Buffer,
  privateKeyPem: string,
): Buffer {
  const digestsSeq = lp(Buffer.concat([u32le(SIG_ALG_RSA_PKCS1_V1_5_WITH_SHA256), lp(digest)]));
  const certsSeq = lp(lp(certDer));
  const emptyAttrs = lp(Buffer.alloc(0));

  // v2 signedData
  const v2SignedData = Buffer.concat([digestsSeq, certsSeq, emptyAttrs]);
  const v2Signature = crypto.sign('RSA-SHA256', v2SignedData, privateKeyPem);
  const v2SigsSeq = lp(Buffer.concat([u32le(SIG_ALG_RSA_PKCS1_V1_5_WITH_SHA256), lp(v2Signature)]));
  const v2Signer = Buffer.concat([lp(v2SignedData), v2SigsSeq, lp(publicKeyDer)]);
  const v2BlockValue = lp(lp(v2Signer));

  // v3 signedData (includes minSdk, maxSdk)
  const minSdk = 24;
  const maxSdk = 0x7fffffff;
  const v3SignedData = Buffer.concat([
    digestsSeq,
    certsSeq,
    u32le(minSdk),
    u32le(maxSdk),
    emptyAttrs,
  ]);
  const v3Signature = crypto.sign('RSA-SHA256', v3SignedData, privateKeyPem);
  const v3SigsSeq = lp(Buffer.concat([u32le(SIG_ALG_RSA_PKCS1_V1_5_WITH_SHA256), lp(v3Signature)]));
  const v3Signer = Buffer.concat([
    lp(v3SignedData),
    u32le(minSdk),
    u32le(maxSdk),
    v3SigsSeq,
    lp(publicKeyDer),
  ]);
  const v3BlockValue = lp(lp(v3Signer));

  const makePair = (id: number, value: Buffer): Buffer => {
    const pairLen = Buffer.alloc(8);
    pairLen.writeBigUInt64LE(BigInt(4 + value.length), 0);
    return Buffer.concat([pairLen, u32le(id), value]);
  };

  const pairs = Buffer.concat([
    makePair(APK_SIGNATURE_SCHEME_V2_BLOCK_ID, v2BlockValue),
    makePair(APK_SIGNATURE_SCHEME_V3_BLOCK_ID, v3BlockValue),
  ]);

  const sizeOfBlock = BigInt(pairs.length + 8 + 16); // excluding leading 8-byte size
  const sizeBuf = Buffer.alloc(8);
  sizeBuf.writeBigUInt64LE(sizeOfBlock, 0);

  return Buffer.concat([sizeBuf, pairs, sizeBuf, APK_SIG_BLOCK_MAGIC]);
}

function buildV1MetaInfEntries(
  entries: ApkInputEntry[],
  keyMaterial: SigningKeyMaterial,
): ApkInputEntry[] {
  const manifestLines: string[] = [
    'Manifest-Version: 1.0',
    'Created-By: DroidForge Studio APK Signer 2.0',
    '',
  ];
  const sfSections: string[] = [];

  for (const entry of entries) {
    if (entry.path.startsWith('META-INF/')) continue;
    const digestB64 = crypto.createHash('sha256').update(entry.data).digest('base64');
    const block = `Name: ${entry.path}\r\nSHA-256-Digest: ${digestB64}\r\n\r\n`;
    manifestLines.push(block.trimEnd());
    manifestLines.push('');

    const blockDigest = crypto.createHash('sha256').update(Buffer.from(block, 'utf8')).digest('base64');
    sfSections.push(`Name: ${entry.path}\r\nSHA-256-Digest: ${blockDigest}\r\n\r\n`);
  }

  const manifestBuf = Buffer.from(manifestLines.join('\r\n'), 'utf8');
  const manifestDigest = crypto.createHash('sha256').update(manifestBuf).digest('base64');
  const sfHeader =
    `Signature-Version: 1.0\r\n` +
    `Created-By: DroidForge Studio APK Signer 2.0\r\n` +
    `SHA-256-Digest-Manifest: ${manifestDigest}\r\n` +
    `X-Android-APK-Signed: 2, 3\r\n\r\n`;
  const sfBuf = Buffer.from(sfHeader + sfSections.join(''), 'utf8');
  const rsaBuf = generatePkcs7Signature(sfBuf, keyMaterial);

  return [
    { path: 'META-INF/MANIFEST.MF', data: manifestBuf, compress: true },
    { path: 'META-INF/CERT.SF', data: sfBuf, compress: true },
    { path: 'META-INF/CERT.RSA', data: rsaBuf, compress: true },
  ];
}

/**
 * Packages entries into a 4-byte zipaligned APK.
 * If keyMaterial is supplied, adds v1 JAR signature (META-INF/*) AND APK Signature Scheme v2 + v3 block.
 */
export function packageApk(
  entries: ApkInputEntry[],
  keyMaterial?: SigningKeyMaterial,
): Buffer {
  const cleanEntries = entries.filter((e) => !e.path.startsWith('META-INF/'));

  if (!keyMaterial) {
    const { section1, centralDir, eocd } = buildZipSections(cleanEntries);
    return Buffer.concat([section1, centralDir, eocd]);
  }

  const metaEntries = buildV1MetaInfEntries(cleanEntries, keyMaterial);
  const allEntries = [...cleanEntries, ...metaEntries];
  const { section1, centralDir, eocd } = buildZipSections(allEntries);

  const certDer = Buffer.from(keyMaterial.certDerBase64, 'base64');
  const publicKeyDer = Buffer.from(keyMaterial.publicKeyDerBase64, 'base64');

  // Compute exact signing block size first using a dummy 32-byte digest
  const dummyDigest = Buffer.alloc(32);
  const probeBlock = buildV2AndV3SignedBlock(
    dummyDigest,
    certDer,
    publicKeyDer,
    keyMaterial.privateKeyPem,
  );
  const signingBlockLen = probeBlock.length;

  // Update EOCD Central Directory offset to account for APK Signing Block before CD
  const updatedEocd = Buffer.from(eocd);
  updatedEocd.writeUInt32LE(section1.length + signingBlockLen, 16);

  // Compute exact 1MB chunk Merkle digest over [section1, centralDir, updatedEocd]
  const realDigest = computeApkSectionDigest(section1, centralDir, updatedEocd);
  const signingBlock = buildV2AndV3SignedBlock(
    realDigest,
    certDer,
    publicKeyDer,
    keyMaterial.privateKeyPem,
  );

  if (signingBlock.length !== signingBlockLen) {
    throw new Error('APK Signing Block length invariant violated');
  }

  return Buffer.concat([section1, signingBlock, centralDir, updatedEocd]);
}

export interface ApkBinaryVerification {
  validZip: boolean;
  entryCount: number;
  aligned4Byte: boolean;
  uncompressedEntries: number;
  hasManifest: boolean;
  hasResourcesArsc: boolean;
  hasClassesDex: boolean;
  manifest: ReturnType<typeof parseAxmlManifest> | null;
  resources: ReturnType<typeof verifyResourcesArsc> | null;
  dex: ReturnType<typeof verifyDexBinary> | null;
  v1JarPresent: boolean;
  v2SignatureValid: boolean;
  v3SignatureValid: boolean;
  sha256Fingerprint: string | null;
  errors: string[];
}

function readLp(buf: Buffer, pos: number): { slice: Buffer; next: number } {
  const len = buf.readUInt32LE(pos);
  const start = pos + 4;
  const end = start + len;
  if (end > buf.length) throw new Error('Length-prefixed slice out of bounds');
  return { slice: buf.subarray(start, end), next: end };
}

function verifySignerSequence(
  pairValue: Buffer,
  expectedDigest: Buffer,
  isV3: boolean,
): { valid: boolean; certFingerprint: string | null } {
  const { slice: signersSeq } = readLp(pairValue, 0);
  if (signersSeq.length === 0) return { valid: false, certFingerprint: null };
  const { slice: signer } = readLp(signersSeq, 0);

  let p = 0;
  const { slice: signedData, next: p1 } = readLp(signer, p);
  p = p1;
  if (isV3) p += 8; // minSdk + maxSdk
  const { slice: signaturesSeq, next: p2 } = readLp(signer, p);
  const { slice: publicKeyDer } = readLp(signer, p2);

  // Parse signedData: digestsSeq, certsSeq
  const { slice: digestsSeq } = readLp(signedData, 0);
  // First digest item: sigAlgId (4) + lp(digest)
  const digestItemAlg = digestsSeq.readUInt32LE(0);
  const { slice: actualDigest } = readLp(digestsSeq, 4);
  if (digestItemAlg !== SIG_ALG_RSA_PKCS1_V1_5_WITH_SHA256 || !actualDigest.equals(expectedDigest)) {
    return { valid: false, certFingerprint: null };
  }

  const { slice: certsSeq } = readLp(signedData, 4 + digestsSeq.length);
  const { slice: firstCert } = readLp(certsSeq, 0);
  const fpRaw = crypto.createHash('sha256').update(firstCert).digest('hex').toUpperCase();
  const certFingerprint = fpRaw.match(/.{2}/g)?.join(':') ?? fpRaw;

  // Parse signature
  const sigAlg = signaturesSeq.readUInt32LE(0);
  const { slice: sigBytes } = readLp(signaturesSeq, 4);
  if (sigAlg !== SIG_ALG_RSA_PKCS1_V1_5_WITH_SHA256) {
    return { valid: false, certFingerprint: null };
  }

  const pubKeyObj = crypto.createPublicKey({ key: publicKeyDer, format: 'der', type: 'spki' });
  const ok = crypto.verify('RSA-SHA256', signedData, pubKeyObj, sigBytes);
  return { valid: ok, certFingerprint };
}

export function verifyApkBinary(apkBuf: Buffer): ApkBinaryVerification {
  const errors: string[] = [];

  // Locate EOCD
  let eocdOff = -1;
  const minSearch = Math.max(0, apkBuf.length - 65557);
  for (let i = apkBuf.length - 22; i >= minSearch; i--) {
    if (apkBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }

  if (eocdOff < 0) {
    return {
      validZip: false,
      entryCount: 0,
      aligned4Byte: false,
      uncompressedEntries: 0,
      hasManifest: false,
      hasResourcesArsc: false,
      hasClassesDex: false,
      manifest: null,
      resources: null,
      dex: null,
      v1JarPresent: false,
      v2SignatureValid: false,
      v3SignatureValid: false,
      sha256Fingerprint: null,
      errors: ['Missing ZIP End of Central Directory'],
    };
  }

  const entryCount = apkBuf.readUInt16LE(eocdOff + 10);
  const cdSize = apkBuf.readUInt32LE(eocdOff + 12);
  const cdOffset = apkBuf.readUInt32LE(eocdOff + 16);

  if (cdOffset + cdSize > eocdOff) {
    errors.push('Central Directory bounds exceed EOCD');
  }

  // Parse entries
  let cdPos = cdOffset;
  let aligned4Byte = true;
  let uncompressedEntries = 0;
  const extracted = new Map<string, Buffer>();

  for (let i = 0; i < entryCount && cdPos + 46 <= eocdOff; i++) {
    if (apkBuf.readUInt32LE(cdPos) !== 0x02014b50) {
      errors.push(`Invalid Central Directory header at index ${i}`);
      break;
    }
    const method = apkBuf.readUInt16LE(cdPos + 10);
    const expectedCrc = apkBuf.readUInt32LE(cdPos + 16);
    const compSize = apkBuf.readUInt32LE(cdPos + 20);
    const nameLen = apkBuf.readUInt16LE(cdPos + 28);
    const extraLen = apkBuf.readUInt16LE(cdPos + 30);
    const commentLen = apkBuf.readUInt16LE(cdPos + 32);
    const localHeaderOff = apkBuf.readUInt32LE(cdPos + 42);
    const name = apkBuf.subarray(cdPos + 46, cdPos + 46 + nameLen).toString('utf8');

    const localNameLen = apkBuf.readUInt16LE(localHeaderOff + 26);
    const localExtraLen = apkBuf.readUInt16LE(localHeaderOff + 28);
    const dataStart = localHeaderOff + 30 + localNameLen + localExtraLen;
    const payload = apkBuf.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      uncompressedEntries++;
      if (dataStart % 4 !== 0) {
        aligned4Byte = false;
        errors.push(`Unaligned uncompressed entry: ${name} at offset ${dataStart}`);
      }
    }

    const raw = method === 0 ? payload : zlib.inflateRawSync(payload);
    if (crc32(raw) !== expectedCrc) {
      errors.push(`CRC-32 mismatch for ${name}`);
    }
    extracted.set(name, raw);

    cdPos += 46 + nameLen + extraLen + commentLen;
  }

  const manifestBuf = extracted.get('AndroidManifest.xml');
  const arscBuf = extracted.get('resources.arsc');
  const dexBuf = extracted.get('classes.dex');

  const manifest = manifestBuf ? parseAxmlManifest(manifestBuf) : null;
  const resources = arscBuf ? verifyResourcesArsc(arscBuf) : null;
  const dex = dexBuf ? verifyDexBinary(dexBuf) : null;

  const v1JarPresent =
    extracted.has('META-INF/MANIFEST.MF') &&
    extracted.has('META-INF/CERT.SF') &&
    extracted.has('META-INF/CERT.RSA');

  // Verify APK Signature Scheme v2 & v3 if APK Sig Block 42 is present before CD
  let v2SignatureValid = false;
  let v3SignatureValid = false;
  let sha256Fingerprint: string | null = null;

  if (cdOffset >= 32) {
    const magic = apkBuf.subarray(cdOffset - 16, cdOffset);
    if (magic.equals(APK_SIG_BLOCK_MAGIC)) {
      const bottomSize = Number(apkBuf.readBigUInt64LE(cdOffset - 24));
      const blockStart = cdOffset - bottomSize - 8;
      if (blockStart >= 0) {
        const topSize = Number(apkBuf.readBigUInt64LE(blockStart));
        if (topSize === bottomSize) {
          const section1 = apkBuf.subarray(0, blockStart);
          const centralDir = apkBuf.subarray(cdOffset, cdOffset + cdSize);
          const eocd = apkBuf.subarray(eocdOff, eocdOff + 22);
          const digest = computeApkSectionDigest(section1, centralDir, eocd);

          let p = blockStart + 8;
          const pairsEnd = cdOffset - 24;
          while (p + 12 <= pairsEnd) {
            const pairLen = Number(apkBuf.readBigUInt64LE(p));
            const id = apkBuf.readUInt32LE(p + 8);
            const value = apkBuf.subarray(p + 12, p + 8 + pairLen);
            if (id === APK_SIGNATURE_SCHEME_V2_BLOCK_ID) {
              const res = verifySignerSequence(value, digest, false);
              v2SignatureValid = res.valid;
              if (res.certFingerprint) sha256Fingerprint = res.certFingerprint;
            } else if (id === APK_SIGNATURE_SCHEME_V3_BLOCK_ID) {
              const res = verifySignerSequence(value, digest, true);
              v3SignatureValid = res.valid;
              if (res.certFingerprint) sha256Fingerprint = res.certFingerprint;
            }
            p += 8 + pairLen;
          }
        }
      }
    }
  }

  return {
    validZip: errors.length === 0,
    entryCount,
    aligned4Byte,
    uncompressedEntries,
    hasManifest: !!manifestBuf,
    hasResourcesArsc: !!arscBuf,
    hasClassesDex: !!dexBuf,
    manifest,
    resources,
    dex,
    v1JarPresent,
    v2SignatureValid,
    v3SignatureValid,
    sha256Fingerprint,
    errors,
  };
}

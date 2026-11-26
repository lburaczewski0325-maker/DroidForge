import crypto from 'node:crypto';

export function adler32(buf: Buffer): number {
  const MOD = 65521;
  let a = 1;
  let b = 0;
  for (let i = 0; i < buf.length; i++) {
    a = (a + buf[i]) % MOD;
    b = (b + a) % MOD;
  }
  return ((b << 16) | a) >>> 0;
}

function writeUleb128(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v !== 0) byte |= 0x80;
    bytes.push(byte);
  } while (v !== 0);
  return Buffer.from(bytes);
}

function align4(offset: number): number {
  return (offset + 3) & ~3;
}

interface MethodSpec {
  classDesc: string;
  name: string;
  params: string[];
  returnType: string;
  shorty: string;
}

function buildCodeItem(
  registersSize: number,
  insSize: number,
  outsSize: number,
  insns: number[],
): Buffer {
  const headerLen = 16;
  const bodyLen = insns.length * 2;
  const totalUnaligned = headerLen + bodyLen;
  const totalLen = align4(totalUnaligned);
  const buf = Buffer.alloc(totalLen);
  buf.writeUInt16LE(registersSize, 0);
  buf.writeUInt16LE(insSize, 2);
  buf.writeUInt16LE(outsSize, 4);
  buf.writeUInt16LE(0, 6); // tries_size
  buf.writeUInt32LE(0, 8); // debug_info_off
  buf.writeUInt32LE(insns.length, 12);
  for (let i = 0; i < insns.length; i++) {
    buf.writeUInt16LE(insns[i] & 0xffff, 16 + i * 2);
  }
  return buf;
}

function pkgToDescriptor(packageName: string, className = 'MainActivity'): string {
  return `L${packageName.replace(/\./g, '/')}/${className};`;
}

/**
 * Assembles a complete, spec-compliant DEX 035 `classes.dex` binary for Android 7-16+.
 * Defines `<package>.MainActivity` extending `android.app.Activity`, initializing a
 * hardened `android.webkit.WebView` loading `file:///android_asset/app.html`.
 */
export function assembleMainActivityDex(packageName: string): Buffer {
  const mainClassDesc = pkgToDescriptor(packageName, 'MainActivity');
  const assetUrl = 'file:///android_asset/app.html';

  const methodSpecs: MethodSpec[] = [
    {
      classDesc: mainClassDesc,
      name: '<init>',
      params: [],
      returnType: 'V',
      shorty: 'V',
    },
    {
      classDesc: mainClassDesc,
      name: 'onCreate',
      params: ['Landroid/os/Bundle;'],
      returnType: 'V',
      shorty: 'VL',
    },
    {
      classDesc: 'Landroid/app/Activity;',
      name: '<init>',
      params: [],
      returnType: 'V',
      shorty: 'V',
    },
    {
      classDesc: 'Landroid/app/Activity;',
      name: 'onCreate',
      params: ['Landroid/os/Bundle;'],
      returnType: 'V',
      shorty: 'VL',
    },
    {
      classDesc: 'Landroid/app/Activity;',
      name: 'setContentView',
      params: ['Landroid/view/View;'],
      returnType: 'V',
      shorty: 'VL',
    },
    {
      classDesc: 'Landroid/webkit/WebView;',
      name: '<init>',
      params: ['Landroid/content/Context;'],
      returnType: 'V',
      shorty: 'VL',
    },
    {
      classDesc: 'Landroid/webkit/WebView;',
      name: 'getSettings',
      params: [],
      returnType: 'Landroid/webkit/WebSettings;',
      shorty: 'L',
    },
    {
      classDesc: 'Landroid/webkit/WebView;',
      name: 'loadUrl',
      params: ['Ljava/lang/String;'],
      returnType: 'V',
      shorty: 'VL',
    },
    {
      classDesc: 'Landroid/webkit/WebSettings;',
      name: 'setJavaScriptEnabled',
      params: ['Z'],
      returnType: 'V',
      shorty: 'VZ',
    },
    {
      classDesc: 'Landroid/webkit/WebSettings;',
      name: 'setDomStorageEnabled',
      params: ['Z'],
      returnType: 'V',
      shorty: 'VZ',
    },
    {
      classDesc: 'Landroid/webkit/WebSettings;',
      name: 'setAllowFileAccess',
      params: ['Z'],
      returnType: 'V',
      shorty: 'VZ',
    },
    {
      classDesc: 'Landroid/webkit/WebSettings;',
      name: 'setAllowContentAccess',
      params: ['Z'],
      returnType: 'V',
      shorty: 'VZ',
    },
  ];

  // 1. Collect and sort all strings in UTF-8 lexicographical order
  const stringSet = new Set<string>([
    'MainActivity.kt',
    assetUrl,
    mainClassDesc,
    'Landroid/app/Activity;',
    'Landroid/content/Context;',
    'Landroid/os/Bundle;',
    'Landroid/view/View;',
    'Landroid/webkit/WebSettings;',
    'Landroid/webkit/WebView;',
    'Ljava/lang/String;',
    'V',
    'Z',
  ]);
  for (const m of methodSpecs) {
    stringSet.add(m.classDesc);
    stringSet.add(m.name);
    stringSet.add(m.returnType);
    stringSet.add(m.shorty);
    for (const p of m.params) stringSet.add(p);
  }

  const strings = Array.from(stringSet).sort((a, b) =>
    Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')),
  );
  const strIdx = new Map<string, number>();
  strings.forEach((s, i) => strIdx.set(s, i));

  // 2. Collect and sort type_ids by descriptor_idx
  const typeDescriptors = [
    mainClassDesc,
    'Landroid/app/Activity;',
    'Landroid/content/Context;',
    'Landroid/os/Bundle;',
    'Landroid/view/View;',
    'Landroid/webkit/WebSettings;',
    'Landroid/webkit/WebView;',
    'Ljava/lang/String;',
    'V',
    'Z',
  ].sort((a, b) => strIdx.get(a)! - strIdx.get(b)!);
  const typeIdx = new Map<string, number>();
  typeDescriptors.forEach((t, i) => typeIdx.set(t, i));

  // 3. Collect unique protos and sort by return_type_idx, then parameter type_idx list
  interface ProtoDef {
    key: string;
    shorty: string;
    returnType: string;
    params: string[];
  }
  const protoMap = new Map<string, ProtoDef>();
  for (const m of methodSpecs) {
    const key = `${m.shorty}|${m.returnType}|${m.params.join(',')}`;
    if (!protoMap.has(key)) {
      protoMap.set(key, {
        key,
        shorty: m.shorty,
        returnType: m.returnType,
        params: m.params,
      });
    }
  }
  const protos = Array.from(protoMap.values()).sort((a, b) => {
    const rDiff = typeIdx.get(a.returnType)! - typeIdx.get(b.returnType)!;
    if (rDiff !== 0) return rDiff;
    const minLen = Math.min(a.params.length, b.params.length);
    for (let i = 0; i < minLen; i++) {
      const pDiff = typeIdx.get(a.params[i])! - typeIdx.get(b.params[i])!;
      if (pDiff !== 0) return pDiff;
    }
    return a.params.length - b.params.length;
  });
  const protoIdx = new Map<string, number>();
  protos.forEach((p, i) => protoIdx.set(p.key, i));

  // 4. Sort method_ids by class_idx, name_idx, proto_idx
  const sortedMethods = [...methodSpecs].sort((a, b) => {
    const cDiff = typeIdx.get(a.classDesc)! - typeIdx.get(b.classDesc)!;
    if (cDiff !== 0) return cDiff;
    const nDiff = strIdx.get(a.name)! - strIdx.get(b.name)!;
    if (nDiff !== 0) return nDiff;
    const pkA = `${a.shorty}|${a.returnType}|${a.params.join(',')}`;
    const pkB = `${b.shorty}|${b.returnType}|${b.params.join(',')}`;
    return protoIdx.get(pkA)! - protoIdx.get(pkB)!;
  });

  const getMethodIdx = (classDesc: string, name: string, returnType: string, params: string[]) => {
    const idx = sortedMethods.findIndex(
      (m) =>
        m.classDesc === classDesc &&
        m.name === name &&
        m.returnType === returnType &&
        m.params.join(',') === params.join(','),
    );
    if (idx < 0) throw new Error(`Missing method ${classDesc}->${name}`);
    return idx;
  };

  // Layout offsets
  const headerSize = 0x70;
  const stringIdsOff = headerSize;
  const stringIdsSize = strings.length;
  const typeIdsOff = stringIdsOff + stringIdsSize * 4;
  const typeIdsSize = typeDescriptors.length;
  const protoIdsOff = typeIdsOff + typeIdsSize * 4;
  const protoIdsSize = protos.length;
  const methodIdsOff = protoIdsOff + protoIdsSize * 12;
  const methodIdsSize = sortedMethods.length;
  const classDefsOff = methodIdsOff + methodIdsSize * 8;
  const classDefsSize = 1;
  const dataOff = align4(classDefsOff + classDefsSize * 32);

  // Build data section sequentially
  const dataChunks: Buffer[] = [];
  let cursor = dataOff;

  const pushAlignedData = (buf: Buffer): number => {
    const aligned = align4(cursor);
    if (aligned > cursor) {
      dataChunks.push(Buffer.alloc(aligned - cursor));
      cursor = aligned;
    }
    const startOff = cursor;
    dataChunks.push(buf);
    cursor += buf.length;
    return startOff;
  };

  const pushRawData = (buf: Buffer): number => {
    const startOff = cursor;
    dataChunks.push(buf);
    cursor += buf.length;
    return startOff;
  };

  // A. Type lists (4-byte aligned)
  const typeListOffsets = new Map<string, number>();
  const uniqueParamLists = new Map<string, string[]>();
  for (const p of protos) {
    if (p.params.length > 0) {
      uniqueParamLists.set(p.params.join(','), p.params);
    }
  }
  const typeListStartOff = align4(cursor);
  let typeListCount = 0;
  for (const [key, params] of uniqueParamLists.entries()) {
    const tlBuf = Buffer.alloc(align4(4 + params.length * 2));
    tlBuf.writeUInt32LE(params.length, 0);
    params.forEach((p, idx) => tlBuf.writeUInt16LE(typeIdx.get(p)!, 4 + idx * 2));
    const off = pushAlignedData(tlBuf);
    typeListOffsets.set(key, off);
    typeListCount++;
  }

  // B. Code items (4-byte aligned)
  const codeItemStartOff = align4(cursor);
  const initInsns = [
    // invoke-direct {v0}, Landroid/app/Activity;-><init>()V
    0x1070,
    getMethodIdx('Landroid/app/Activity;', '<init>', 'V', []),
    0x0000,
    // return-void
    0x000e,
  ];
  const initCodeOff = pushAlignedData(buildCodeItem(1, 1, 1, initInsns));

  const onCreateInsns = [
    // invoke-super {v4, v5}, Landroid/app/Activity;->onCreate(Landroid/os/Bundle;)V
    0x206f,
    getMethodIdx('Landroid/app/Activity;', 'onCreate', 'V', ['Landroid/os/Bundle;']),
    0x0054,
    // new-instance v0, Landroid/webkit/WebView;
    0x0022,
    typeIdx.get('Landroid/webkit/WebView;')!,
    // invoke-direct {v0, v4}, Landroid/webkit/WebView;-><init>(Landroid/content/Context;)V
    0x2070,
    getMethodIdx('Landroid/webkit/WebView;', '<init>', 'V', ['Landroid/content/Context;']),
    0x0040,
    // invoke-virtual {v0}, Landroid/webkit/WebView;->getSettings()Landroid/webkit/WebSettings;
    0x106e,
    getMethodIdx('Landroid/webkit/WebView;', 'getSettings', 'Landroid/webkit/WebSettings;', []),
    0x0000,
    // move-result-object v1
    0x010c,
    // const/4 v2, 1
    0x1212,
    // invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setJavaScriptEnabled(Z)V
    0x206e,
    getMethodIdx('Landroid/webkit/WebSettings;', 'setJavaScriptEnabled', 'V', ['Z']),
    0x0021,
    // invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setDomStorageEnabled(Z)V
    0x206e,
    getMethodIdx('Landroid/webkit/WebSettings;', 'setDomStorageEnabled', 'V', ['Z']),
    0x0021,
    // const/4 v2, 0
    0x0212,
    // invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setAllowFileAccess(Z)V
    0x206e,
    getMethodIdx('Landroid/webkit/WebSettings;', 'setAllowFileAccess', 'V', ['Z']),
    0x0021,
    // invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setAllowContentAccess(Z)V
    0x206e,
    getMethodIdx('Landroid/webkit/WebSettings;', 'setAllowContentAccess', 'V', ['Z']),
    0x0021,
    // const-string v2, "file:///android_asset/app.html"
    0x021a,
    strIdx.get(assetUrl)!,
    // invoke-virtual {v0, v2}, Landroid/webkit/WebView;->loadUrl(Ljava/lang/String;)V
    0x206e,
    getMethodIdx('Landroid/webkit/WebView;', 'loadUrl', 'V', ['Ljava/lang/String;']),
    0x0020,
    // invoke-virtual {v4, v0}, Landroid/app/Activity;->setContentView(Landroid/view/View;)V
    0x206e,
    getMethodIdx('Landroid/app/Activity;', 'setContentView', 'V', ['Landroid/view/View;']),
    0x0004,
    // return-void
    0x000e,
  ];
  const onCreateCodeOff = pushAlignedData(buildCodeItem(6, 2, 2, onCreateInsns));

  // C. String data items
  const stringDataStartOff = cursor;
  const stringDataOffsets: number[] = [];
  for (const s of strings) {
    const utf8 = Buffer.from(s, 'utf8');
    const lenPrefix = writeUleb128(s.length);
    const item = Buffer.concat([lenPrefix, utf8, Buffer.from([0])]);
    stringDataOffsets.push(pushRawData(item));
  }

  // D. Class data item
  const mainInitIdx = getMethodIdx(mainClassDesc, '<init>', 'V', []);
  const mainOnCreateIdx = getMethodIdx(mainClassDesc, 'onCreate', 'V', ['Landroid/os/Bundle;']);
  const classDataBuf = Buffer.concat([
    writeUleb128(0), // static_fields_size
    writeUleb128(0), // instance_fields_size
    writeUleb128(1), // direct_methods_size
    writeUleb128(1), // virtual_methods_size
    // direct_method[0]: <init> (ACC_PUBLIC | ACC_CONSTRUCTOR = 0x10001)
    writeUleb128(mainInitIdx),
    writeUleb128(0x10001),
    writeUleb128(initCodeOff),
    // virtual_method[0]: onCreate (ACC_PUBLIC = 0x0001)
    writeUleb128(mainOnCreateIdx),
    writeUleb128(0x0001),
    writeUleb128(onCreateCodeOff),
  ]);
  const classDataOff = pushRawData(classDataBuf);

  // E. Map list (4-byte aligned)
  const mapItems: Array<{ type: number; count: number; off: number }> = [
    { type: 0x0000, count: 1, off: 0 }, // HEADER_ITEM
    { type: 0x0001, count: stringIdsSize, off: stringIdsOff },
    { type: 0x0002, count: typeIdsSize, off: typeIdsOff },
    { type: 0x0003, count: protoIdsSize, off: protoIdsOff },
    { type: 0x0005, count: methodIdsSize, off: methodIdsOff },
    { type: 0x0006, count: classDefsSize, off: classDefsOff },
  ];
  if (typeListCount > 0) {
    mapItems.push({ type: 0x1001, count: typeListCount, off: typeListStartOff });
  }
  mapItems.push(
    { type: 0x2001, count: 2, off: codeItemStartOff },
    { type: 0x2002, count: strings.length, off: stringDataStartOff },
    { type: 0x2000, count: 1, off: classDataOff },
  );

  const alignedMapOff = align4(cursor);
  mapItems.push({ type: 0x1000, count: 1, off: alignedMapOff });

  const mapBuf = Buffer.alloc(4 + mapItems.length * 12);
  mapBuf.writeUInt32LE(mapItems.length, 0);
  mapItems.forEach((item, i) => {
    const o = 4 + i * 12;
    mapBuf.writeUInt16LE(item.type, o);
    mapBuf.writeUInt16LE(0, o + 2);
    mapBuf.writeUInt32LE(item.count, o + 4);
    mapBuf.writeUInt32LE(item.off, o + 8);
  });
  const mapOff = pushAlignedData(mapBuf);
  const fileSize = cursor;

  // Assemble full DEX buffer
  const dex = Buffer.alloc(fileSize);

  // Magic
  Buffer.from('dex\n035\0', 'ascii').copy(dex, 0);
  dex.writeUInt32LE(fileSize, 32);
  dex.writeUInt32LE(headerSize, 36);
  dex.writeUInt32LE(0x12345678, 40); // endian_tag
  dex.writeUInt32LE(0, 44); // link_size
  dex.writeUInt32LE(0, 48); // link_off
  dex.writeUInt32LE(mapOff, 52);
  dex.writeUInt32LE(stringIdsSize, 56);
  dex.writeUInt32LE(stringIdsOff, 60);
  dex.writeUInt32LE(typeIdsSize, 64);
  dex.writeUInt32LE(typeIdsOff, 68);
  dex.writeUInt32LE(protoIdsSize, 72);
  dex.writeUInt32LE(protoIdsOff, 76);
  dex.writeUInt32LE(0, 80); // field_ids_size
  dex.writeUInt32LE(0, 84); // field_ids_off
  dex.writeUInt32LE(methodIdsSize, 88);
  dex.writeUInt32LE(methodIdsOff, 92);
  dex.writeUInt32LE(classDefsSize, 96);
  dex.writeUInt32LE(classDefsOff, 100);
  dex.writeUInt32LE(fileSize - dataOff, 104); // data_size
  dex.writeUInt32LE(dataOff, 108); // data_off

  // string_ids
  for (let i = 0; i < stringDataOffsets.length; i++) {
    dex.writeUInt32LE(stringDataOffsets[i], stringIdsOff + i * 4);
  }

  // type_ids
  for (let i = 0; i < typeDescriptors.length; i++) {
    dex.writeUInt32LE(strIdx.get(typeDescriptors[i])!, typeIdsOff + i * 4);
  }

  // proto_ids
  for (let i = 0; i < protos.length; i++) {
    const p = protos[i];
    const o = protoIdsOff + i * 12;
    dex.writeUInt32LE(strIdx.get(p.shorty)!, o);
    dex.writeUInt32LE(typeIdx.get(p.returnType)!, o + 4);
    dex.writeUInt32LE(
      p.params.length > 0 ? typeListOffsets.get(p.params.join(','))! : 0,
      o + 8,
    );
  }

  // method_ids
  for (let i = 0; i < sortedMethods.length; i++) {
    const m = sortedMethods[i];
    const o = methodIdsOff + i * 8;
    const pk = `${m.shorty}|${m.returnType}|${m.params.join(',')}`;
    dex.writeUInt16LE(typeIdx.get(m.classDesc)!, o);
    dex.writeUInt16LE(protoIdx.get(pk)!, o + 2);
    dex.writeUInt32LE(strIdx.get(m.name)!, o + 4);
  }

  // class_defs[0]
  dex.writeUInt32LE(typeIdx.get(mainClassDesc)!, classDefsOff); // class_idx
  dex.writeUInt32LE(0x0001, classDefsOff + 4); // ACC_PUBLIC
  dex.writeUInt32LE(typeIdx.get('Landroid/app/Activity;')!, classDefsOff + 8);
  dex.writeUInt32LE(0, classDefsOff + 12); // interfaces_off
  dex.writeUInt32LE(strIdx.get('MainActivity.kt')!, classDefsOff + 16);
  dex.writeUInt32LE(0, classDefsOff + 20); // annotations_off
  dex.writeUInt32LE(classDataOff, classDefsOff + 24);
  dex.writeUInt32LE(0, classDefsOff + 28); // static_values_off

  // Copy data section
  Buffer.concat(dataChunks).copy(dex, dataOff);

  // Compute SHA-1 signature (bytes 32..end) and Adler-32 checksum (bytes 12..end)
  const sha1 = crypto.createHash('sha1').update(dex.subarray(32)).digest();
  sha1.copy(dex, 12);
  const csum = adler32(dex.subarray(12));
  dex.writeUInt32LE(csum, 8);

  return dex;
}

export interface DexVerificationResult {
  validMagic: boolean;
  fileSize: number;
  checksumValid: boolean;
  sha1Valid: boolean;
  classCount: number;
  methodCount: number;
  errors: string[];
}

export function verifyDexBinary(buf: Buffer): DexVerificationResult {
  const errors: string[] = [];
  if (buf.length < 0x70) {
    return {
      validMagic: false,
      fileSize: buf.length,
      checksumValid: false,
      sha1Valid: false,
      classCount: 0,
      methodCount: 0,
      errors: ['DEX file smaller than 112-byte header'],
    };
  }

  const magic = buf.subarray(0, 8).toString('ascii');
  const validMagic = /^dex\n03[5789]\0$/.test(magic);
  if (!validMagic) errors.push(`Invalid DEX magic: ${JSON.stringify(magic)}`);

  const headerFileSize = buf.readUInt32LE(32);
  if (headerFileSize !== buf.length) {
    errors.push(`DEX file_size header=${headerFileSize} != actual=${buf.length}`);
  }

  const expectedChecksum = buf.readUInt32LE(8);
  const actualChecksum = adler32(buf.subarray(12));
  const checksumValid = expectedChecksum === actualChecksum;
  if (!checksumValid) errors.push('DEX Adler-32 checksum mismatch');

  const expectedSha1 = buf.subarray(12, 32);
  const actualSha1 = crypto.createHash('sha1').update(buf.subarray(32)).digest();
  const sha1Valid = expectedSha1.equals(actualSha1);
  if (!sha1Valid) errors.push('DEX SHA-1 signature mismatch');

  const classCount = buf.readUInt32LE(96);
  const methodCount = buf.readUInt32LE(88);

  return {
    validMagic,
    fileSize: buf.length,
    checksumValid,
    sha1Valid,
    classCount,
    methodCount,
    errors,
  };
}

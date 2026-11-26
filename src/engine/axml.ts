export const ANDROID_NS = 'http://schemas.android.com/apk/res/android';

const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_TYPE = 0x0003;
const RES_XML_START_NAMESPACE_TYPE = 0x0100;
const RES_XML_END_NAMESPACE_TYPE = 0x0101;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const RES_XML_END_ELEMENT_TYPE = 0x0103;
const RES_XML_RESOURCE_MAP_TYPE = 0x0180;

export const ATTR_TYPE = {
  REFERENCE: 0x01,
  STRING: 0x03,
  INT_DEC: 0x10,
  INT_BOOLEAN: 0x12,
} as const;

export const ANDROID_ATTR_IDS: Record<string, number> = {
  theme: 0x01010000,
  label: 0x01010001,
  icon: 0x01010002,
  name: 0x01010003,
  exported: 0x01010010,
  configChanges: 0x0101001f,
  minSdkVersion: 0x0101020c,
  versionCode: 0x0101021b,
  versionName: 0x0101021c,
  windowSoftInputMode: 0x0101022b,
  targetSdkVersion: 0x01010270,
  allowBackup: 0x01010280,
  hardwareAccelerated: 0x010102d3,
  usesCleartextTraffic: 0x010104ec,
  resizeableActivity: 0x010104f6,
  networkSecurityConfig: 0x01010527,
  compileSdkVersion: 0x01010572,
  compileSdkVersionCodename: 0x01010573,
  enableOnBackInvokedCallback: 0x01010668,
};

export interface XmlAttr {
  ns?: string;
  name: string;
  resId?: number;
  type: number;
  value: string | number | boolean;
}

export interface XmlElementNode {
  tag: string;
  attrs: XmlAttr[];
  children?: XmlElementNode[];
}

export interface ManifestCompileOptions {
  packageName: string;
  versionCode: number;
  versionName: string;
  minSdkVersion: number;
  targetSdkVersion: number;
  appName: string;
  mainActivityClass?: string;
  permissions?: string[];
  cleartextTraffic?: boolean;
  allowBackup?: boolean;
  includeNetworkSecurityConfig?: boolean;
}

export function buildStringPoolChunk(strings: string[]): Buffer {
  const count = strings.length;
  const offsets: number[] = [];
  const encodedParts: Buffer[] = [];
  let currentOffset = 0;

  for (const s of strings) {
    offsets.push(currentOffset);
    const charLen = s.length;
    // UTF-16LE length prefix (2 bytes if < 0x8000) + chars + 2-byte null terminator
    const itemBuf = Buffer.alloc(2 + charLen * 2 + 2);
    itemBuf.writeUInt16LE(charLen, 0);
    if (charLen > 0) {
      itemBuf.write(s, 2, charLen * 2, 'utf16le');
    }
    itemBuf.writeUInt16LE(0, 2 + charLen * 2);
    encodedParts.push(itemBuf);
    currentOffset += itemBuf.length;
  }

  const rawData = Buffer.concat(encodedParts);
  const unpaddedLen = 28 + count * 4 + rawData.length;
  const padLen = (4 - (unpaddedLen % 4)) % 4;
  const chunkSize = unpaddedLen + padLen;

  const buf = Buffer.alloc(chunkSize);
  buf.writeUInt16LE(RES_STRING_POOL_TYPE, 0);
  buf.writeUInt16LE(28, 2); // headerSize
  buf.writeUInt32LE(chunkSize, 4);
  buf.writeUInt32LE(count, 8);
  buf.writeUInt32LE(0, 12); // styleCount
  buf.writeUInt32LE(0, 16); // flags = UTF-16
  buf.writeUInt32LE(28 + count * 4, 20); // stringsStart
  buf.writeUInt32LE(0, 24); // stylesStart

  for (let i = 0; i < count; i++) {
    buf.writeUInt32LE(offsets[i], 28 + i * 4);
  }
  rawData.copy(buf, 28 + count * 4);
  return buf;
}

export function compileAxmlTree(root: XmlElementNode): Buffer {
  // 1. Collect all resource-backed attributes first so StringPool indices 0..K-1 match ResourceMap
  const resAttrEntries = new Map<string, number>();
  const otherStrings = new Set<string>();

  otherStrings.add('android');
  otherStrings.add(ANDROID_NS);

  function collect(node: XmlElementNode) {
    otherStrings.add(node.tag);
    for (const attr of node.attrs) {
      const resolvedId = attr.resId ?? (attr.ns === ANDROID_NS ? ANDROID_ATTR_IDS[attr.name] : undefined);
      if (resolvedId !== undefined) {
        resAttrEntries.set(attr.name, resolvedId);
      } else {
        otherStrings.add(attr.name);
      }
      if (attr.type === ATTR_TYPE.STRING) {
        otherStrings.add(String(attr.value));
      }
    }
    for (const child of node.children ?? []) {
      collect(child);
    }
  }
  collect(root);

  const sortedResAttrs = Array.from(resAttrEntries.entries()).sort((a, b) => a[1] - b[1]);
  const strings: string[] = [];
  const stringIndex = new Map<string, number>();
  const resourceIds: number[] = [];

  for (const [name, resId] of sortedResAttrs) {
    stringIndex.set(name, strings.length);
    strings.push(name);
    resourceIds.push(resId);
  }
  for (const s of otherStrings) {
    if (!stringIndex.has(s)) {
      stringIndex.set(s, strings.length);
      strings.push(s);
    }
  }

  const stringPoolChunk = buildStringPoolChunk(strings);

  const resMapSize = 8 + resourceIds.length * 4;
  const resMapChunk = Buffer.alloc(resMapSize);
  resMapChunk.writeUInt16LE(RES_XML_RESOURCE_MAP_TYPE, 0);
  resMapChunk.writeUInt16LE(8, 2);
  resMapChunk.writeUInt32LE(resMapSize, 4);
  for (let i = 0; i < resourceIds.length; i++) {
    resMapChunk.writeUInt32LE(resourceIds[i], 8 + i * 4);
  }

  const chunks: Buffer[] = [stringPoolChunk, resMapChunk];
  let lineNumber = 1;

  const prefixIdx = stringIndex.get('android')!;
  const uriIdx = stringIndex.get(ANDROID_NS)!;

  // Start namespace
  const startNs = Buffer.alloc(24);
  startNs.writeUInt16LE(RES_XML_START_NAMESPACE_TYPE, 0);
  startNs.writeUInt16LE(16, 2);
  startNs.writeUInt32LE(24, 4);
  startNs.writeUInt32LE(lineNumber, 8);
  startNs.writeInt32LE(-1, 12);
  startNs.writeUInt32LE(prefixIdx, 16);
  startNs.writeUInt32LE(uriIdx, 20);
  chunks.push(startNs);

  function emitNode(node: XmlElementNode) {
    lineNumber++;
    // Sort attributes by nameIdx (resource-backed attrs come first sorted by resId)
    const sortedAttrs = [...node.attrs].sort((a, b) => {
      const ia = stringIndex.get(a.name)!;
      const ib = stringIndex.get(b.name)!;
      return ia - ib;
    });

    const elSize = 36 + sortedAttrs.length * 20;
    const startEl = Buffer.alloc(elSize);
    startEl.writeUInt16LE(RES_XML_START_ELEMENT_TYPE, 0);
    startEl.writeUInt16LE(16, 2);
    startEl.writeUInt32LE(elSize, 4);
    startEl.writeUInt32LE(lineNumber, 8);
    startEl.writeInt32LE(-1, 12);
    startEl.writeInt32LE(-1, 16); // nsIdx
    startEl.writeUInt32LE(stringIndex.get(node.tag)!, 20);
    startEl.writeUInt16LE(20, 24); // attributeStart
    startEl.writeUInt16LE(20, 26); // attributeSize
    startEl.writeUInt16LE(sortedAttrs.length, 28);
    startEl.writeUInt16LE(0, 30); // idIndex
    startEl.writeUInt16LE(0, 32); // classIndex
    startEl.writeUInt16LE(0, 34); // styleIndex

    sortedAttrs.forEach((attr, idx) => {
      const off = 36 + idx * 20;
      const attrNsIdx = attr.ns ? stringIndex.get(attr.ns)! : -1;
      const attrNameIdx = stringIndex.get(attr.name)!;

      startEl.writeInt32LE(attrNsIdx, off);
      startEl.writeUInt32LE(attrNameIdx, off + 4);

      if (attr.type === ATTR_TYPE.STRING) {
        const valIdx = stringIndex.get(String(attr.value))!;
        startEl.writeInt32LE(valIdx, off + 8); // rawValue
        startEl.writeUInt16LE(8, off + 12); // Res_value.size
        startEl.writeUInt8(0, off + 14); // res0
        startEl.writeUInt8(ATTR_TYPE.STRING, off + 15);
        startEl.writeUInt32LE(valIdx, off + 16);
      } else if (attr.type === ATTR_TYPE.INT_BOOLEAN) {
        startEl.writeInt32LE(-1, off + 8);
        startEl.writeUInt16LE(8, off + 12);
        startEl.writeUInt8(0, off + 14);
        startEl.writeUInt8(ATTR_TYPE.INT_BOOLEAN, off + 15);
        startEl.writeUInt32LE(attr.value ? 0xffffffff : 0, off + 16);
      } else {
        startEl.writeInt32LE(-1, off + 8);
        startEl.writeUInt16LE(8, off + 12);
        startEl.writeUInt8(0, off + 14);
        startEl.writeUInt8(attr.type, off + 15);
        startEl.writeUInt32LE(Number(attr.value) >>> 0, off + 16);
      }
    });
    chunks.push(startEl);

    for (const child of node.children ?? []) {
      emitNode(child);
    }

    lineNumber++;
    const endEl = Buffer.alloc(24);
    endEl.writeUInt16LE(RES_XML_END_ELEMENT_TYPE, 0);
    endEl.writeUInt16LE(16, 2);
    endEl.writeUInt32LE(24, 4);
    endEl.writeUInt32LE(lineNumber, 8);
    endEl.writeInt32LE(-1, 12);
    endEl.writeInt32LE(-1, 16);
    endEl.writeUInt32LE(stringIndex.get(node.tag)!, 20);
    chunks.push(endEl);
  }

  emitNode(root);

  const endNs = Buffer.alloc(24);
  endNs.writeUInt16LE(RES_XML_END_NAMESPACE_TYPE, 0);
  endNs.writeUInt16LE(16, 2);
  endNs.writeUInt32LE(24, 4);
  endNs.writeUInt32LE(lineNumber + 1, 8);
  endNs.writeInt32LE(-1, 12);
  endNs.writeUInt32LE(prefixIdx, 16);
  endNs.writeUInt32LE(uriIdx, 20);
  chunks.push(endNs);

  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(8);
  header.writeUInt16LE(RES_XML_TYPE, 0);
  header.writeUInt16LE(8, 2);
  header.writeUInt32LE(8 + body.length, 4);

  return Buffer.concat([header, body]);
}

export function compileAndroidManifestAxml(opts: ManifestCompileOptions): Buffer {
  const activityClass = opts.mainActivityClass ?? `${opts.packageName}.MainActivity`;
  const permissions = Array.from(new Set(opts.permissions ?? []));
  const cleartext = opts.cleartextTraffic ?? false;
  const allowBackup = opts.allowBackup ?? false;

  const permissionNodes: XmlElementNode[] = permissions.map((perm) => ({
    tag: 'uses-permission',
    attrs: [
      { ns: ANDROID_NS, name: 'name', type: ATTR_TYPE.STRING, value: perm },
    ],
  }));

  const appAttrs: XmlAttr[] = [
    { ns: ANDROID_NS, name: 'label', type: ATTR_TYPE.REFERENCE, value: 0x7f010000 },
    { ns: ANDROID_NS, name: 'icon', type: ATTR_TYPE.REFERENCE, value: 0x7f020000 },
    { ns: ANDROID_NS, name: 'theme', type: ATTR_TYPE.REFERENCE, value: 0x01030224 }, // Theme.Material.NoActionBar
    { ns: ANDROID_NS, name: 'allowBackup', type: ATTR_TYPE.INT_BOOLEAN, value: allowBackup },
    { ns: ANDROID_NS, name: 'hardwareAccelerated', type: ATTR_TYPE.INT_BOOLEAN, value: true },
    { ns: ANDROID_NS, name: 'usesCleartextTraffic', type: ATTR_TYPE.INT_BOOLEAN, value: cleartext },
    { ns: ANDROID_NS, name: 'resizeableActivity', type: ATTR_TYPE.INT_BOOLEAN, value: true },
    { ns: ANDROID_NS, name: 'enableOnBackInvokedCallback', type: ATTR_TYPE.INT_BOOLEAN, value: true },
  ];

  if (opts.includeNetworkSecurityConfig !== false) {
    appAttrs.push({
      ns: ANDROID_NS,
      name: 'networkSecurityConfig',
      type: ATTR_TYPE.REFERENCE,
      value: 0x7f030000,
    });
  }

  const manifestNode: XmlElementNode = {
    tag: 'manifest',
    attrs: [
      { ns: ANDROID_NS, name: 'versionCode', type: ATTR_TYPE.INT_DEC, value: opts.versionCode },
      { ns: ANDROID_NS, name: 'versionName', type: ATTR_TYPE.STRING, value: opts.versionName },
      { ns: ANDROID_NS, name: 'compileSdkVersion', type: ATTR_TYPE.INT_DEC, value: opts.targetSdkVersion },
      { ns: ANDROID_NS, name: 'compileSdkVersionCodename', type: ATTR_TYPE.STRING, value: String(opts.targetSdkVersion) },
      { name: 'package', type: ATTR_TYPE.STRING, value: opts.packageName },
    ],
    children: [
      {
        tag: 'uses-sdk',
        attrs: [
          { ns: ANDROID_NS, name: 'minSdkVersion', type: ATTR_TYPE.INT_DEC, value: opts.minSdkVersion },
          { ns: ANDROID_NS, name: 'targetSdkVersion', type: ATTR_TYPE.INT_DEC, value: opts.targetSdkVersion },
        ],
      },
      ...permissionNodes,
      {
        tag: 'application',
        attrs: appAttrs,
        children: [
          {
            tag: 'activity',
            attrs: [
              { ns: ANDROID_NS, name: 'name', type: ATTR_TYPE.STRING, value: activityClass },
              { ns: ANDROID_NS, name: 'exported', type: ATTR_TYPE.INT_BOOLEAN, value: true },
              { ns: ANDROID_NS, name: 'configChanges', type: ATTR_TYPE.INT_DEC, value: 0x0fb0 },
              { ns: ANDROID_NS, name: 'windowSoftInputMode', type: ATTR_TYPE.INT_DEC, value: 0x10 },
            ],
            children: [
              {
                tag: 'intent-filter',
                attrs: [],
                children: [
                  {
                    tag: 'action',
                    attrs: [{ ns: ANDROID_NS, name: 'name', type: ATTR_TYPE.STRING, value: 'android.intent.action.MAIN' }],
                  },
                  {
                    tag: 'category',
                    attrs: [{ ns: ANDROID_NS, name: 'name', type: ATTR_TYPE.STRING, value: 'android.intent.category.LAUNCHER' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  return compileAxmlTree(manifestNode);
}

export function compileNetworkSecurityConfigAxml(): Buffer {
  return compileAxmlTree({
    tag: 'network-security-config',
    attrs: [],
    children: [
      {
        tag: 'base-config',
        attrs: [
          { name: 'cleartextTrafficPermitted', type: ATTR_TYPE.INT_BOOLEAN, value: false },
        ],
      },
    ],
  });
}

export interface ParsedAxmlManifest {
  valid: boolean;
  packageName: string | null;
  versionCode: number | null;
  versionName: string | null;
  minSdkVersion: number | null;
  targetSdkVersion: number | null;
  exportedActivities: string[];
  usesCleartextTraffic: boolean | null;
  permissions: string[];
  errors: string[];
}

export function parseAxmlManifest(buf: Buffer): ParsedAxmlManifest {
  const errors: string[] = [];
  if (buf.length < 16) {
    return {
      valid: false,
      packageName: null,
      versionCode: null,
      versionName: null,
      minSdkVersion: null,
      targetSdkVersion: null,
      exportedActivities: [],
      usesCleartextTraffic: null,
      permissions: [],
      errors: ['Buffer too small to be AXML'],
    };
  }

  const rootType = buf.readUInt16LE(0);
  const rootHeader = buf.readUInt16LE(2);
  const rootSize = buf.readUInt32LE(4);
  if (rootType !== RES_XML_TYPE || rootSize !== buf.length) {
    errors.push(`Invalid AXML header type=0x${rootType.toString(16)} size=${rootSize} vs ${buf.length}`);
  }

  let offset = rootHeader;
  const strings: string[] = [];
  let packageName: string | null = null;
  let versionCode: number | null = null;
  let versionName: string | null = null;
  let minSdkVersion: number | null = null;
  let targetSdkVersion: number | null = null;
  const exportedActivities: string[] = [];
  let usesCleartextTraffic: boolean | null = null;
  const permissions: string[] = [];

  while (offset + 8 <= buf.length) {
    const chunkType = buf.readUInt16LE(offset);
    const chunkHeaderSize = buf.readUInt16LE(offset + 2);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkSize < 8 || offset + chunkSize > buf.length) {
      errors.push(`Corrupt chunk at offset ${offset}`);
      break;
    }

    if (chunkType === RES_STRING_POOL_TYPE) {
      const stringCount = buf.readUInt32LE(offset + 8);
      const flags = buf.readUInt32LE(offset + 16);
      const stringsStart = buf.readUInt32LE(offset + 20);
      const isUtf8 = (flags & (1 << 8)) !== 0;

      for (let i = 0; i < stringCount; i++) {
        const strOff = offset + stringsStart + buf.readUInt32LE(offset + 28 + i * 4);
        if (isUtf8) {
          let p = strOff;
          // Skip UTF-16 length (1 or 2 bytes)
          if ((buf[p] & 0x80) !== 0) p += 2; else p += 1;
          let byteLen = buf[p++];
          if ((byteLen & 0x80) !== 0) {
            byteLen = ((byteLen & 0x7f) << 8) | buf[p++];
          }
          strings.push(buf.subarray(p, p + byteLen).toString('utf8'));
        } else {
          const charLen = buf.readUInt16LE(strOff);
          strings.push(buf.subarray(strOff + 2, strOff + 2 + charLen * 2).toString('utf16le'));
        }
      }
    } else if (chunkType === RES_XML_START_ELEMENT_TYPE) {
      const tagIdx = buf.readUInt32LE(offset + 20);
      const tag = strings[tagIdx] ?? '';
      const attrStart = buf.readUInt16LE(offset + 24);
      const attrSize = buf.readUInt16LE(offset + 26);
      const attrCount = buf.readUInt16LE(offset + 28);

      const attrs: Record<string, string | number | boolean> = {};
      for (let i = 0; i < attrCount; i++) {
        const aOff = offset + chunkHeaderSize + attrStart + i * attrSize;
        if (aOff + 20 > offset + chunkSize) break;
        const nameIdx = buf.readUInt32LE(aOff + 4);
        const attrName = strings[nameIdx] ?? '';
        const dataType = buf.readUInt8(aOff + 15);
        const dataVal = buf.readUInt32LE(aOff + 16);
        if (dataType === ATTR_TYPE.STRING) {
          attrs[attrName] = strings[dataVal] ?? '';
        } else if (dataType === ATTR_TYPE.INT_BOOLEAN) {
          attrs[attrName] = dataVal !== 0;
        } else {
          attrs[attrName] = dataVal;
        }
      }

      if (tag === 'manifest') {
        if (typeof attrs['package'] === 'string') packageName = attrs['package'];
        if (typeof attrs['versionCode'] === 'number') versionCode = attrs['versionCode'];
        if (typeof attrs['versionName'] === 'string') versionName = attrs['versionName'];
      } else if (tag === 'uses-sdk') {
        if (typeof attrs['minSdkVersion'] === 'number') minSdkVersion = attrs['minSdkVersion'];
        if (typeof attrs['targetSdkVersion'] === 'number') targetSdkVersion = attrs['targetSdkVersion'];
      } else if (tag === 'uses-permission') {
        if (typeof attrs['name'] === 'string') permissions.push(attrs['name']);
      } else if (tag === 'application') {
        if (typeof attrs['usesCleartextTraffic'] === 'boolean') {
          usesCleartextTraffic = attrs['usesCleartextTraffic'];
        }
      } else if (tag === 'activity') {
        if (attrs['exported'] === true && typeof attrs['name'] === 'string') {
          exportedActivities.push(attrs['name']);
        }
      }
    }

    offset += chunkSize;
  }

  return {
    valid: errors.length === 0 && packageName !== null,
    packageName,
    versionCode,
    versionName,
    minSdkVersion,
    targetSdkVersion,
    exportedActivities,
    usesCleartextTraffic,
    permissions,
    errors,
  };
}

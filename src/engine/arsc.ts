import { buildStringPoolChunk } from './axml';

const RES_TABLE_TYPE = 0x0002;
const RES_TABLE_PACKAGE_TYPE = 0x0200;
const RES_TABLE_TYPE_TYPE = 0x0201;
const RES_TABLE_TYPE_SPEC_TYPE = 0x0202;

export interface ArscBuildOptions {
  packageName: string;
  appName: string;
  includeNetworkSecurityConfig?: boolean;
}

function buildTypeSpecChunk(typeId: number, entryCount: number): Buffer {
  const size = 16 + entryCount * 4;
  const buf = Buffer.alloc(size);
  buf.writeUInt16LE(RES_TABLE_TYPE_SPEC_TYPE, 0);
  buf.writeUInt16LE(16, 2);
  buf.writeUInt32LE(size, 4);
  buf.writeUInt8(typeId, 8);
  buf.writeUInt8(0, 9);
  buf.writeUInt16LE(0, 10);
  buf.writeUInt32LE(entryCount, 12);
  return buf;
}

function buildTypeChunk(
  typeId: number,
  keyIndex: number,
  globalStringIndex: number,
): Buffer {
  const headerSize = 84; // 20 + 64 (ResTable_config)
  const offsetsSize = 4; // 1 entry
  const entrySize = 16; // ResTable_entry (8) + Res_value (8)
  const totalSize = headerSize + offsetsSize + entrySize;

  const buf = Buffer.alloc(totalSize);
  buf.writeUInt16LE(RES_TABLE_TYPE_TYPE, 0);
  buf.writeUInt16LE(headerSize, 2);
  buf.writeUInt32LE(totalSize, 4);
  buf.writeUInt8(typeId, 8);
  buf.writeUInt8(0, 9);
  buf.writeUInt16LE(0, 10);
  buf.writeUInt32LE(1, 12); // entryCount
  buf.writeUInt32LE(headerSize + offsetsSize, 16); // entriesStart

  // ResTable_config (64 bytes starting at offset 20)
  buf.writeUInt32LE(64, 20);

  // Entry offset[0] = 0
  buf.writeUInt32LE(0, headerSize);

  // ResTable_entry + Res_value at headerSize + offsetsSize
  const eOff = headerSize + offsetsSize;
  buf.writeUInt16LE(8, eOff); // ResTable_entry.size
  buf.writeUInt16LE(0, eOff + 2); // flags
  buf.writeUInt32LE(keyIndex, eOff + 4); // key.index

  buf.writeUInt16LE(8, eOff + 8); // Res_value.size
  buf.writeUInt8(0, eOff + 10); // res0
  buf.writeUInt8(0x03, eOff + 11); // TYPE_STRING
  buf.writeUInt32LE(globalStringIndex, eOff + 12);

  return buf;
}

/**
 * Compiles a spec-valid Android resources.arsc table defining:
 * - 0x7f010000: string/app_name
 * - 0x7f020000: mipmap/ic_launcher
 * - 0x7f030000: xml/network_security_config
 */
export function compileResourcesArsc(opts: ArscBuildOptions): Buffer {
  const globalStrings = [
    opts.appName,
    'res/mipmap-xxxhdpi-v4/ic_launcher.png',
    'res/xml/network_security_config.xml',
  ];
  const globalPool = buildStringPoolChunk(globalStrings);

  const typeStrings = opts.includeNetworkSecurityConfig === false
    ? ['string', 'mipmap']
    : ['string', 'mipmap', 'xml'];
  const typePool = buildStringPoolChunk(typeStrings);

  const keyStrings = opts.includeNetworkSecurityConfig === false
    ? ['app_name', 'ic_launcher']
    : ['app_name', 'ic_launcher', 'network_security_config'];
  const keyPool = buildStringPoolChunk(keyStrings);

  const typeChunks: Buffer[] = [
    buildTypeSpecChunk(1, 1),
    buildTypeChunk(1, 0, 0),
    buildTypeSpecChunk(2, 1),
    buildTypeChunk(2, 1, 1),
  ];

  if (opts.includeNetworkSecurityConfig !== false) {
    typeChunks.push(buildTypeSpecChunk(3, 1));
    typeChunks.push(buildTypeChunk(3, 2, 2));
  }

  const pkgHeaderSize = 288;
  const pkgBody = Buffer.concat([typePool, keyPool, ...typeChunks]);
  const pkgSize = pkgHeaderSize + pkgBody.length;

  const pkgHeader = Buffer.alloc(pkgHeaderSize);
  pkgHeader.writeUInt16LE(RES_TABLE_PACKAGE_TYPE, 0);
  pkgHeader.writeUInt16LE(pkgHeaderSize, 2);
  pkgHeader.writeUInt32LE(pkgSize, 4);
  pkgHeader.writeUInt32LE(0x7f, 8); // package id

  // UTF-16LE name (128 chars = 256 bytes at offset 12)
  const cleanPkg = opts.packageName.slice(0, 127);
  pkgHeader.write(cleanPkg, 12, cleanPkg.length * 2, 'utf16le');

  pkgHeader.writeUInt32LE(pkgHeaderSize, 268); // typeStrings offset
  pkgHeader.writeUInt32LE(typeStrings.length, 272); // lastPublicType
  pkgHeader.writeUInt32LE(pkgHeaderSize + typePool.length, 276); // keyStrings offset
  pkgHeader.writeUInt32LE(keyStrings.length, 280); // lastPublicKey
  pkgHeader.writeUInt32LE(0, 284); // typeIdOffset

  const pkgChunk = Buffer.concat([pkgHeader, pkgBody]);

  const tableHeaderSize = 12;
  const totalSize = tableHeaderSize + globalPool.length + pkgChunk.length;
  const tableHeader = Buffer.alloc(tableHeaderSize);
  tableHeader.writeUInt16LE(RES_TABLE_TYPE, 0);
  tableHeader.writeUInt16LE(tableHeaderSize, 2);
  tableHeader.writeUInt32LE(totalSize, 4);
  tableHeader.writeUInt32LE(1, 8); // packageCount

  return Buffer.concat([tableHeader, globalPool, pkgChunk]);
}

export function verifyResourcesArsc(buf: Buffer): { valid: boolean; packageCount: number; errors: string[] } {
  const errors: string[] = [];
  if (buf.length < 16) {
    return { valid: false, packageCount: 0, errors: ['resources.arsc too small'] };
  }
  const type = buf.readUInt16LE(0);
  const headerSize = buf.readUInt16LE(2);
  const size = buf.readUInt32LE(4);
  const packageCount = buf.readUInt32LE(8);
  if (type !== RES_TABLE_TYPE) {
    errors.push(`Expected RES_TABLE_TYPE (0x0002), got 0x${type.toString(16)}`);
  }
  if (headerSize !== 12) {
    errors.push(`Unexpected RES_TABLE headerSize=${headerSize}`);
  }
  if (size !== buf.length) {
    errors.push(`RES_TABLE size mismatch: header=${size}, actual=${buf.length}`);
  }
  if (packageCount < 1) {
    errors.push('No resource packages found');
  }
  return { valid: errors.length === 0, packageCount, errors };
}

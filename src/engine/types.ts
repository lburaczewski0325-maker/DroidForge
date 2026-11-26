export type SigningMode = 'signed' | 'unsigned';

export type BuildSourceType = 'prompt' | 'zip' | 'update' | 'studio';

export type TargetDeviceProfile =
  | 'android-16-samsung'
  | 'android-15-universal'
  | 'android-14-enterprise';

export interface AutoFixRecord {
  id: string;
  category: 'manifest' | 'security' | 'resources' | 'alignment' | 'bytecode';
  issue: string;
  fixApplied: string;
  severity: 'critical' | 'recommended';
}

export interface VerificationCheck {
  id: string;
  suite: 'manifest' | 'dex' | 'resources' | 'alignment' | 'signature' | 'security' | 'functional';
  name: string;
  status: 'passed' | 'fixed' | 'failed';
  detail: string;
  metric?: string;
}

export interface VerificationReport {
  passed: boolean;
  totalChecks: number;
  passedCount: number;
  autoFixedCount: number;
  checks: VerificationCheck[];
  manifestInfo: {
    packageName: string;
    versionCode: number;
    versionName: string;
    minSdkVersion: number;
    targetSdkVersion: number;
    exportedActivities: string[];
    cleartextDisabled: boolean;
  };
  dexInfo: {
    validMagic: boolean;
    fileSize: number;
    checksumValid: boolean;
    sha1Valid: boolean;
    classCount: number;
    methodCount: number;
  };
  signatureInfo: {
    signed: boolean;
    v1Jar: boolean;
    v2ApkSig: boolean;
    v3ApkSig: boolean;
    sha256Fingerprint: string | null;
    keyAlgorithm: string | null;
  };
  alignmentInfo: {
    aligned4Byte: boolean;
    uncompressedEntries: number;
  };
}

export interface GeneratedFile {
  path: string;
  language: 'kotlin' | 'xml' | 'gradle' | 'html' | 'proguard' | 'properties';
  content: string;
}

export interface BuildVersionRecord {
  versionCode: number;
  versionName: string;
  builtAt: string;
  summary: string;
  signingMode: SigningMode;
  signedApkSize: number | null;
  unsignedApkSize: number;
  sha256Apk: string;
  verification: VerificationReport;
  autoFixes: AutoFixRecord[];
}

export interface BuiltAppRecord {
  id: string;
  appName: string;
  packageName: string;
  description: string;
  sourceType: BuildSourceType;
  targetProfile: TargetDeviceProfile;
  themeColor: string;
  accentColor: string;
  permissions: string[];
  currentVersionCode: number;
  currentVersionName: string;
  createdAt: string;
  updatedAt: string;
  keystoreFingerprint: string | null;
  keystoreAlias: string | null;
  hasKeystore: boolean;
  latestVerification: VerificationReport;
  latestAutoFixes: AutoFixRecord[];
  history: BuildVersionRecord[];
  sourceFiles: GeneratedFile[];
  runtimeHtml: string;
  promptHistory: string[];
}

export interface ZipInspectionResult {
  totalFiles: number;
  totalCompressedBytes: number;
  totalUncompressedBytes: number;
  hasClassesDex: boolean;
  hasManifest: boolean;
  manifestFormat: 'binary-axml' | 'text-xml' | 'missing';
  hasResourcesArsc: boolean;
  hasNativeLibs: boolean;
  nativeAbis: string[];
  hasWebAssets: boolean;
  detectedPackageName: string | null;
  detectedAppName: string | null;
  detectedFiles: string[];
}

export interface StudioVersionInfo {
  currentVersion: string;
  currentVersionCode: number;
  latestVersion: string;
  latestVersionCode: number;
  updateAvailable: boolean;
  releaseChannel: string;
  targetAndroidSdk: number;
  supportedDevices: string[];
  releaseNotes: string;
  checkedAt: string;
}

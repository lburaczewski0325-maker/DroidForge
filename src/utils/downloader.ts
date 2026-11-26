export interface DownloadOptions {
  url: string;
  filename: string;
  mimeType?: string;
  onProgress?: (percent: number) => void;
}

export interface DownloadResult {
  success: boolean;
  shared?: boolean;
  blobUrl?: string;
  error?: string;
}

/**
 * Robust multi-strategy downloader for Android devices, mobile browsers,
 * and sandboxed iframe environments.
 */
export async function downloadFileWithFallbacks(opts: DownloadOptions): Promise<DownloadResult> {
  const mime = opts.mimeType || 'application/vnd.android.package-archive';

  try {
    // 1. Fetch file as Blob to monitor real-time progress and prepare local memory buffer
    const response = await fetch(opts.url, {
      method: 'GET',
      headers: {
        Accept: '*/*',
      },
    });

    if (!response.ok) {
      throw new Error(`Server returned HTTP ${response.status} when downloading file.`);
    }

    const contentLength = Number(response.headers.get('content-length')) || 0;
    let blob: Blob;

    if (response.body && contentLength > 0 && opts.onProgress) {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let receivedBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          receivedBytes += value.length;
          opts.onProgress(Math.min(100, Math.round((receivedBytes / contentLength) * 100)));
        }
      }
      blob = new Blob(chunks as unknown as BlobPart[], { type: mime });
    } else {
      blob = await response.blob();
    }

    // 2. Object URL click strategy (creates local blob URL in current origin)
    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.style.display = 'none';
    link.href = blobUrl;
    link.setAttribute('download', opts.filename);
    link.setAttribute('target', '_blank');
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();

    setTimeout(() => {
      try {
        if (document.body.contains(link)) {
          document.body.removeChild(link);
        }
        window.URL.revokeObjectURL(blobUrl);
      } catch {}
    }, 15000);

    return { success: true, blobUrl };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'Download failed.';

    // 3. Fallback: Direct Anchor navigation with absolute URL
    try {
      const directA = document.createElement('a');
      directA.style.display = 'none';
      directA.href = opts.url;
      directA.setAttribute('download', opts.filename);
      directA.setAttribute('target', '_blank');
      directA.rel = 'noopener noreferrer';
      document.body.appendChild(directA);
      directA.click();
      setTimeout(() => {
        if (document.body.contains(directA)) {
          document.body.removeChild(directA);
        }
      }, 3000);
      return { success: true };
    } catch {
      return { success: false, error: errorMsg };
    }
  }
}

/**
 * Checks if the Web Share API with file attachments is supported on the client
 */
export function isWebShareSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/**
 * Native Android file sharing: triggers Android's system share sheet,
 * letting the user tap "Save to Files", "Google Drive", or send to their phone.
 */
export async function shareFileViaAndroidShare(opts: {
  url: string;
  filename: string;
  mimeType?: string;
}): Promise<{ success: boolean; error?: string }> {
  const mime = opts.mimeType || 'application/vnd.android.package-archive';
  try {
    const res = await fetch(opts.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const file = new File([blob], opts.filename, { type: mime });

    if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
      throw new Error('Your browser or device does not support file sharing.');
    }

    await navigator.share({
      files: [file],
      title: opts.filename,
      text: `Install ${opts.filename} on Android device`,
    });
    return { success: true };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { success: true }; // User cancelled share sheet
    }
    return { success: false, error: err instanceof Error ? err.message : 'Share failed.' };
  }
}

/**
 * Copies the absolute download URL to clipboard for direct download outside iframe
 */
export function copyDownloadLinkToClipboard(url: string): Promise<boolean> {
  const fullUrl = url.startsWith('http') ? url : `${window.location.origin}${url}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(fullUrl).then(
      () => true,
      () => fallbackCopyText(fullUrl),
    );
  }
  return Promise.resolve(fallbackCopyText(fullUrl));
}

function fallbackCopyText(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

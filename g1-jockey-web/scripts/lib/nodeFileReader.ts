/** Minimal FileReader for running three.js GLTFExporter under Node (build scripts only). */
class NodeFileReader {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  onload: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  readAsArrayBuffer(blob: Blob): void {
    blob.arrayBuffer().then(
      (b) => {
        this.result = b;
        this.onload?.();
        this.onloadend?.();
      },
      (e) => this.onerror?.(e),
    );
  }
  readAsDataURL(blob: Blob): void {
    blob.arrayBuffer().then(
      (b) => {
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(b).toString('base64')}`;
        this.onload?.();
        this.onloadend?.();
      },
      (e) => this.onerror?.(e),
    );
  }
}

export function installFileReader(): void {
  const g = globalThis as { FileReader?: unknown };
  if (!g.FileReader) g.FileReader = NodeFileReader;
}

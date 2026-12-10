// The engine is shared with the browser and names a few canvas types in code
// paths the hosted tools never reach (image re-encoding, icons, scans). The
// Worker has no canvas, so these stand-ins only satisfy the type checker.
/// <reference path="../src/types/utif.d.ts" />
declare class OffscreenCanvas {
  constructor(width: number, height: number);
  width: number;
  height: number;
  getContext(kind: string, options?: unknown): any;
  convertToBlob(options?: unknown): Promise<Blob>;
}
declare type ImageBitmap = { width: number; height: number; close(): void };
declare class ImageData {
  constructor(data: Uint8ClampedArray, width: number, height?: number);
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}
declare function createImageBitmap(source: unknown, options?: unknown): Promise<ImageBitmap>;
declare type BlobPart = ArrayBuffer | ArrayBufferView | Blob | string;

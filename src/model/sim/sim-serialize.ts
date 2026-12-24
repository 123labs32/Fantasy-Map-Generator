import type { WorldCellsSim } from "./world-dynamics";

const BASE64_CHUNK = 8192;

/** Compact base64 serialization for TypedArrays (works in both browser and Node without dependencies) */
export function encodeTypedArray(arr: ArrayBufferView): string {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  if (bytes.length === 0) return "";
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + BASE64_CHUNK, bytes.length));
    chunks.push(String.fromCharCode.apply(null, slice as unknown as number[]));
  }
  return btoa(chunks.join(""));
}

export function decodeUint8Array(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function decodeUint16Array(encoded: string): Uint16Array {
  const bytes = decodeUint8Array(encoded);
  return new Uint16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

export interface CompactWorldCells {
  count: number;
  soilFertility: string;
  forestCover: string;
  wildlife: string;
  oreReserve: string;
  stoneReserve: string;
  freshWater: string;
  disasterMask: string;
  plagueLoad: string;
  dominantPeople: string;
  devastation: string;
  ruinFlag: string;
}

export function serializeWorldCells(cells: WorldCellsSim): CompactWorldCells {
  return {
    count: cells.count,
    soilFertility: encodeTypedArray(cells.soilFertility),
    forestCover: encodeTypedArray(cells.forestCover),
    wildlife: encodeTypedArray(cells.wildlife),
    oreReserve: encodeTypedArray(cells.oreReserve),
    stoneReserve: encodeTypedArray(cells.stoneReserve),
    freshWater: encodeTypedArray(cells.freshWater),
    disasterMask: encodeTypedArray(cells.disasterMask),
    plagueLoad: encodeTypedArray(cells.plagueLoad),
    dominantPeople: encodeTypedArray(cells.dominantPeople),
    devastation: encodeTypedArray(cells.devastation),
    ruinFlag: encodeTypedArray(cells.ruinFlag)
  };
}

export function deserializeWorldCells(data: CompactWorldCells): WorldCellsSim {
  return {
    count: data.count,
    soilFertility: decodeUint8Array(data.soilFertility),
    forestCover: decodeUint8Array(data.forestCover),
    wildlife: decodeUint8Array(data.wildlife),
    oreReserve: decodeUint16Array(data.oreReserve),
    stoneReserve: decodeUint16Array(data.stoneReserve),
    freshWater: decodeUint8Array(data.freshWater),
    disasterMask: decodeUint16Array(data.disasterMask),
    plagueLoad: decodeUint8Array(data.plagueLoad),
    dominantPeople: decodeUint16Array(data.dominantPeople),
    devastation: decodeUint8Array(data.devastation),
    ruinFlag: decodeUint8Array(data.ruinFlag)
  };
}

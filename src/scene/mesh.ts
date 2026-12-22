import * as THREE from "three";

interface AttributeHeader { name: string; size: number; low: number[]; span: number[] }
interface MeshHeader { count: number; index: number; wide: boolean; attributes: AttributeHeader[] }

/** Undoes the byte-plane split and delta coding done by art/pack.py. */
function readColumn(bytes: Uint8Array, offset: number, count: number, read: (at: number, value: number) => void): void {
  let value = 0;
  for (let i = 0; i < count; i++) {
    value = (value + bytes[offset + i]! + (bytes[offset + count + i]! << 8)) & 0xffff;
    read(i, value);
  }
}

export function parseMesh(data: ArrayBuffer): THREE.BufferGeometry {
  const headerLength = new DataView(data).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, headerLength))) as MeshHeader;
  const bytes = new Uint8Array(data);
  const geometry = new THREE.BufferGeometry();
  let offset = 4 + headerLength;
  for (const { name, size, low, span } of header.attributes) {
    const values = new Float32Array(header.count * size);
    for (let axis = 0; axis < size; axis++) {
      readColumn(bytes, offset, header.count, (at, value) => { values[at * size + axis] = low[axis]! + (value / 65535) * span[axis]!; });
      offset += header.count * 2;
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(values, size));
  }
  const width = header.wide ? 4 : 2;
  const stored = data.slice(offset, offset + header.index * width);
  const index = header.wide ? new Uint32Array(stored) : new Uint16Array(stored);
  for (let i = 1; i < index.length; i++) index[i]! += index[i - 1]!;
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

export async function loadMesh(url: string): Promise<THREE.BufferGeometry> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Could not load ${url}: ${response.status}`);
  const unpacked = response.body.pipeThrough(new DecompressionStream("gzip"));
  return parseMesh(await new Response(unpacked).arrayBuffer());
}

export async function loadTexture(url: string, repeat = false): Promise<THREE.Texture> {
  const texture = await new THREE.TextureLoader().loadAsync(url);
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

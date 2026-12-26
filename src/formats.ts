// Minimal, dependency-free glTF 2.0 binary (.glb) writer.
// Emits the subset standard glTF viewers and C++ loaders consume: named node
// hierarchy (TRS), indexed triangle meshes with POSITION +
// NORMAL + uint16/uint32 indices, and metallic-roughness PBR materials.

import * as fs from "node:fs";
import * as path from "node:path";
import {
  DEG,
  type CompiledAsset,
  type CompiledNode,
  type CompiledPart,
  type Mat4,
  type MapSize,
  type ResolvedMaterial,
  type TextureKind,
  applyNormalMatrix,
  composeMatrix,
  linearToSrgb,
  mat4Identity,
  mat4Multiply,
  normalMatrix,
  parseColor,
  quatLookAt,
  rgbToHex,
  transformDirection,
  transformPoint,
} from "./core.ts";
import { TEXTURE_PNG_BASE64 } from "./texture-data.ts";
import { computeTangents, ensureGeometryUv } from "./geometry.ts";
import { encodeRgbaPng, getMapPng, type MapChannel } from "./maps.ts";

export const GENERATOR = "tideforge 0.4.0";

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const COMPONENT_UNSIGNED_BYTE = 5121;
const COMPONENT_UNSIGNED_SHORT = 5123;
const COMPONENT_UNSIGNED_INT = 5125;
const COMPONENT_FLOAT = 5126;
const TARGET_ARRAY_BUFFER = 34962;
const TARGET_ELEMENT_ARRAY_BUFFER = 34963;

export interface GltfBufferView {
  buffer: number;
  byteOffset: number;
  byteLength: number;
  target?: number;
}

export interface GltfAccessor {
  bufferView: number;
  componentType: number;
  count: number;
  type: "SCALAR" | "VEC2" | "VEC3" | "VEC4" | "MAT4";
  min?: number[];
  max?: number[];
}

export interface GltfTextureRef {
  index: number;
  scale?: number;
  strength?: number;
}

export interface GltfMaterial {
  name: string;
  pbrMetallicRoughness: {
    baseColorFactor: [number, number, number, number];
    metallicFactor: number;
    roughnessFactor: number;
    baseColorTexture?: { index: number };
    metallicRoughnessTexture?: { index: number };
  };
  normalTexture?: GltfTextureRef;
  occlusionTexture?: GltfTextureRef;
  emissiveFactor?: [number, number, number];
  extensions?: Record<string, unknown>;
  alphaMode?: "OPAQUE" | "MASK" | "BLEND";
  alphaCutoff?: number;
  doubleSided?: boolean;
}

export interface TextureImageInfo {
  name: string;
  role: string;
  kind: TextureKind | "baked";
  size: number;
  width: number;
  height: number;
  bytes: number;
}

export interface TextureSummary {
  count: number;
  bytes: number;
  images: TextureImageInfo[];
}

/** Embedded texture inventory for manifest, inspect and budget checks. */
export function textureSummary(asset: CompiledAsset): TextureSummary {
  const seen = new Map<string, TextureImageInfo>();
  const add = (kind: TextureKind, channel: MapChannel | "legacy", size: number): void => {
    const legacy = channel === "legacy";
    const key = legacy ? `legacy:${kind}` : `${kind}:${channel}:${size}`;
    if (seen.has(key)) return;
    const bytes = legacy ? texturePng(kind).byteLength : getMapPng(kind, channel, size).byteLength;
    const dim = legacy ? 128 : size;
    seen.set(key, {
      name: legacy ? `procedural_${kind}` : `procedural_${kind}_${channel}_${size}`,
      role: legacy ? "legacy" : channel,
      kind,
      size: dim,
      width: dim,
      height: dim,
      bytes,
    });
  };
  for (const m of asset.materials) {
    const hasMaps = m.maps.albedo !== null || m.maps.normal !== null || m.maps.orm !== null;
    if (m.maps.albedo) add(m.maps.albedo, "albedo", m.mapSize);
    if (m.maps.normal) add(m.maps.normal, "normal", m.mapSize);
    if (m.maps.orm) add(m.maps.orm, "orm", m.mapSize);
    if (!m.maps.albedo && m.texture) add(m.texture, "legacy", 128);
    void hasMaps;
  }
  for (const m of asset.materials) {
    const b = m.baked;
    const entries: Array<[MapChannel, Uint8Array | null]> = [["albedo", b.albedo], ["normal", b.normal], ["orm", b.orm]];
    for (const [channel, rgba] of entries) {
      if (!rgba) continue;
      const key = `baked:${m.name}:${channel}:${b.size}`;
      if (seen.has(key)) continue;
      seen.set(key, {
        name: `baked_${m.name}_${channel}`,
        role: `baked-${channel}`,
        kind: "baked",
        size: b.size,
        width: b.size,
        height: b.size,
        bytes: encodeRgbaPng(b.size, b.size, rgba).byteLength,
      });
    }
  }
  const images = [...seen.values()];
  let bytes = 0;
  for (const img of images) bytes += img.bytes;
  return { count: images.length, bytes, images };
}

export interface GltfPrimitive {
  attributes: Record<string, number>;
  indices: number;
  material: number;
  mode: 4;
}

export interface GltfMesh {
  name: string;
  primitives: GltfPrimitive[];
}

export interface GltfSkin {
  name?: string;
  inverseBindMatrices?: number;
  skeleton?: number;
  joints: number[];
}

export interface GltfNode {
  name: string;
  mesh?: number;
  skin?: number;
  camera?: number;
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
  children?: number[];
}

export interface GltfCamera {
  name: string;
  type: "perspective";
  perspective: {
    yfov: number;
    znear: number;
    zfar?: number;
  };
}

export interface GltfAnimation {
  name: string;
  samplers: Array<{ input: number; output: number; interpolation: "LINEAR" }>;
  channels: Array<{ sampler: number; target: { node: number; path: "rotation" | "translation" } }>;
}

export interface GltfDocument {
  asset: { version: "2.0"; generator: string };
  scene: 0;
  scenes: Array<{ name: string; nodes: number[] }>;
  nodes: GltfNode[];
  skins?: GltfSkin[];
  cameras?: GltfCamera[];
  meshes: GltfMesh[];
  materials: GltfMaterial[];
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
  buffers: Array<{ byteLength: number; uri?: string }>;
  textures?: Array<{ sampler?: number; source?: number; name?: string }>;
  images?: Array<{ bufferView?: number; mimeType?: string; name?: string }>;
  samplers?: Array<{ magFilter?: number; minFilter?: number; wrapS?: number; wrapT?: number }>;
  extensionsUsed?: string[];
  animations?: GltfAnimation[];
}

export interface GlbBuildResult {
  glb: Uint8Array;
  json: GltfDocument;
  binBytes: number;
}

class BinWriter {
  private chunks: Uint8Array[] = [];
  private length = 0;

  push(data: Uint8Array): { byteOffset: number; byteLength: number } {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad > 0) {
      this.chunks.push(new Uint8Array(pad));
      this.length += pad;
    }
    const byteOffset = this.length;
    this.chunks.push(data);
    this.length += data.byteLength;
    return { byteOffset, byteLength: data.byteLength };
  }

  /** Returns the padded buffer and its 4-byte aligned length. */
  finish(): { bytes: Uint8Array; length: number } {
    const pad = (4 - (this.length % 4)) % 4;
    const out = new Uint8Array(this.length + pad);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { bytes: out, length: out.byteLength };
  }
}

function cleanZero(v: number): number {
  return v === 0 ? 0 : v;
}

function normalizeDir(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]);
  if (l < 1e-12) return [1, 0, 0];
  return [v[0] / l, v[1] / l, v[2] / l];
}

type EnsureTexture = (kind: TextureKind, channel: MapChannel | "legacy", size: MapSize) => number;

type EnsureBaked = (matName: string, channel: MapChannel, rgba: Uint8Array, size: number) => number;

function materialToGltf(m: ResolvedMaterial, extensionsUsed: Set<string>, ensureTexture?: EnsureTexture, ensureBaked?: EnsureBaked): GltfMaterial {
  const pbr: GltfMaterial["pbrMetallicRoughness"] = {
    baseColorFactor: [
      cleanZero(m.linear[0]),
      cleanZero(m.linear[1]),
      cleanZero(m.linear[2]),
      cleanZero(m.alpha),
    ],
    metallicFactor: cleanZero(m.metallic),
    roughnessFactor: cleanZero(m.roughness),
  };
  const baked = m.baked;
  const bakedAlbedo = ensureBaked && baked.albedo ? ensureBaked(m.name, "albedo", baked.albedo, baked.size) : undefined;
  const bakedNormal = ensureBaked && baked.normal ? ensureBaked(m.name, "normal", baked.normal, baked.size) : undefined;
  const bakedOrm = ensureBaked && baked.orm ? ensureBaked(m.name, "orm", baked.orm, baked.size) : undefined;
  if (ensureTexture) {
    if (bakedAlbedo !== undefined) {
      pbr.baseColorTexture = { index: bakedAlbedo };
      pbr.baseColorFactor = [1, 1, 1, cleanZero(m.alpha)];
    } else if (m.maps.albedo) {
      pbr.baseColorTexture = { index: ensureTexture(m.maps.albedo, "albedo", m.mapSize) };
    } else if (m.texture) {
      pbr.baseColorTexture = { index: ensureTexture(m.texture, "legacy", m.mapSize) };
    }
    if (bakedOrm !== undefined) {
      pbr.metallicRoughnessTexture = { index: bakedOrm };
      pbr.metallicFactor = 1;
      pbr.roughnessFactor = 1;
    } else if (m.maps.orm) {
      const orm = ensureTexture(m.maps.orm, "orm", m.mapSize);
      pbr.metallicRoughnessTexture = { index: orm };
      // ORM drives roughness/metallic directly; keep factors neutral.
      pbr.metallicFactor = 1;
      pbr.roughnessFactor = 1;
    }
  }
  const out: GltfMaterial = { name: m.name, pbrMetallicRoughness: pbr };
  if (ensureTexture) {
    if (bakedNormal !== undefined) {
      out.normalTexture = { index: bakedNormal };
    } else if (m.maps.normal) {
      const idx = ensureTexture(m.maps.normal, "normal", m.mapSize);
      out.normalTexture = m.maps.normalScale !== 1 ? { index: idx, scale: cleanZero(m.maps.normalScale) } : { index: idx };
    }
  }
  if (ensureTexture) {
    if (bakedOrm !== undefined) {
      out.occlusionTexture = { index: bakedOrm };
    } else if (m.maps.orm) {
      out.occlusionTexture = { index: pbr.metallicRoughnessTexture!.index };
    }
  }
  if (m.emissiveLinear) {
    const e = m.emissiveLinear;
    out.emissiveFactor = [cleanZero(e[0]), cleanZero(e[1]), cleanZero(e[2])];
    if (m.emissiveStrength > 1.0001) {
      out.extensions = { KHR_materials_emissive_strength: { emissiveStrength: m.emissiveStrength } };
      extensionsUsed.add("KHR_materials_emissive_strength");
    }
  }
  if (m.alpha < 1) out.alphaMode = "BLEND";
  if (m.doubleSided) out.doubleSided = true;
  return out;
}

function nodeToGltf(node: CompiledNode, emitChildren: (node: CompiledNode) => number[]): GltfNode {
  const out: GltfNode = { name: node.name };
  if (node.kind === "part" && node.partIndex !== undefined) out.mesh = node.partIndex;
  const { t, q, s } = node.trs;
  if (Math.abs(t[0]) > 1e-9 || Math.abs(t[1]) > 1e-9 || Math.abs(t[2]) > 1e-9) {
    out.translation = [cleanZero(t[0]), cleanZero(t[1]), cleanZero(t[2])];
  }
  const qIsIdentity =
    Math.abs(q[3] - 1) < 1e-9 && Math.abs(q[0]) < 1e-9 && Math.abs(q[1]) < 1e-9 && Math.abs(q[2]) < 1e-9;
  if (!qIsIdentity) out.rotation = [cleanZero(q[0]), cleanZero(q[1]), cleanZero(q[2]), cleanZero(q[3])];
  if (Math.abs(s[0] - 1) > 1e-9 || Math.abs(s[1] - 1) > 1e-9 || Math.abs(s[2] - 1) > 1e-9) {
    out.scale = [cleanZero(s[0]), cleanZero(s[1]), cleanZero(s[2])];
  }
  const children = emitChildren(node);
  if (children.length > 0) out.children = children;
  return out;
}

function addPartMesh(
  part: CompiledPart,
  w: BinWriter,
  doc: Pick<GltfDocument, "accessors" | "bufferViews" | "meshes">,
  withTangents: boolean,
): void {
  const { geometry } = part;
  const vCount = geometry.positions.length / 3;
  const iCount = geometry.indices.length;
  const skinned = part.skin !== undefined;

  // Skinned mesh vertices are baked into world rest space (glTF ignores a skinned
  // mesh node's transform; bone inverse bind matrices live in the same space).
  let srcPositions = geometry.positions;
  let srcNormals = geometry.normals;
  if (skinned) {
    const wp = new Float32Array(geometry.positions.length);
    const wn = new Float32Array(geometry.normals.length);
    for (let i = 0; i < vCount; i++) {
      const p = transformPoint(part.worldMatrix, [
        geometry.positions[i * 3],
        geometry.positions[i * 3 + 1],
        geometry.positions[i * 3 + 2],
      ]);
      wp[i * 3] = p[0];
      wp[i * 3 + 1] = p[1];
      wp[i * 3 + 2] = p[2];
      const n = applyNormalMatrix(part.normalMatrix, [
        geometry.normals[i * 3],
        geometry.normals[i * 3 + 1],
        geometry.normals[i * 3 + 2],
      ]);
      wn[i * 3] = n[0];
      wn[i * 3 + 1] = n[1];
      wn[i * 3 + 2] = n[2];
    }
    srcPositions = wp;
    srcNormals = wn;
  }

  // POSITION (with required min/max)
  const pos = new Float32Array(srcPositions);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = pos[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  const posSpan = w.push(new Uint8Array(pos.buffer, pos.byteOffset, pos.byteLength));
  const posView = doc.bufferViews.length;
  doc.bufferViews.push({ buffer: 0, ...posSpan, target: TARGET_ARRAY_BUFFER });
  const posAcc = doc.accessors.length;
  doc.accessors.push({
    bufferView: posView,
    componentType: COMPONENT_FLOAT,
    count: vCount,
    type: "VEC3",
    min: min.map(cleanZero),
    max: max.map(cleanZero),
  });

  // NORMAL
  const nrm = new Float32Array(srcNormals);
  const nrmSpan = w.push(new Uint8Array(nrm.buffer, nrm.byteOffset, nrm.byteLength));
  const nrmView = doc.bufferViews.length;
  doc.bufferViews.push({ buffer: 0, ...nrmSpan, target: TARGET_ARRAY_BUFFER });
  const nrmAcc = doc.accessors.length;
  doc.accessors.push({
    bufferView: nrmView,
    componentType: COMPONENT_FLOAT,
    count: vCount,
    type: "VEC3",
  });

  // TEXCOORD_0: authored UVs when present, otherwise box-projected (1 UV = 1 m).
  const uv = geometry.uv && geometry.uv.length === vCount * 2 ? geometry.uv : ensureGeometryUv(geometry);
  const uvOut = new Float32Array(uv);
  const uvSpan = w.push(new Uint8Array(uvOut.buffer, uvOut.byteOffset, uvOut.byteLength));
  const uvView = doc.bufferViews.length;
  doc.bufferViews.push({ buffer: 0, ...uvSpan, target: TARGET_ARRAY_BUFFER });
  const uvAcc = doc.accessors.length;
  doc.accessors.push({ bufferView: uvView, componentType: COMPONENT_FLOAT, count: vCount, type: "VEC2" });

  // TANGENT (VEC4) is emitted whenever the material uses a normal map.
  let tanAcc: number | undefined;
  if (withTangents) {
    const tan =
      geometry.tangents && geometry.tangents.length === vCount * 4
        ? geometry.tangents
        : computeTangents({ ...geometry, uv });
    let tanOut = new Float32Array(tan);
    if (skinned) {
      const det =
        part.worldMatrix[0] * (part.worldMatrix[5] * part.worldMatrix[10] - part.worldMatrix[9] * part.worldMatrix[6]) -
        part.worldMatrix[4] * (part.worldMatrix[1] * part.worldMatrix[10] - part.worldMatrix[9] * part.worldMatrix[2]) +
        part.worldMatrix[8] * (part.worldMatrix[1] * part.worldMatrix[6] - part.worldMatrix[5] * part.worldMatrix[2]);
      const sign = det < 0 ? -1 : 1;
      const out = new Float32Array(vCount * 4);
      for (let i = 0; i < vCount; i++) {
        const t = transformDirection(part.worldMatrix, [tan[i * 4], tan[i * 4 + 1], tan[i * 4 + 2]]);
        const n = normalizeDir(t);
        out[i * 4] = n[0];
        out[i * 4 + 1] = n[1];
        out[i * 4 + 2] = n[2];
        out[i * 4 + 3] = tan[i * 4 + 3] * sign;
      }
      tanOut = out;
    }
    const tanSpan = w.push(new Uint8Array(tanOut.buffer, tanOut.byteOffset, tanOut.byteLength));
    const tanView = doc.bufferViews.length;
    doc.bufferViews.push({ buffer: 0, ...tanSpan, target: TARGET_ARRAY_BUFFER });
    tanAcc = doc.accessors.length;
    doc.accessors.push({ bufferView: tanView, componentType: COMPONENT_FLOAT, count: vCount, type: "VEC4" });
  }

  // JOINTS_0 + WEIGHTS_0 for skinned parts (4 influences, normalized weights).
  let jointsAcc: number | undefined;
  let weightsAcc: number | undefined;
  if (part.skin) {
    const { joints, weights } = part.skin;
    let maxJoint = 0;
    for (let i = 0; i < joints.length; i++) if (joints[i] > maxJoint) maxJoint = joints[i];
    const useByte = maxJoint <= 255;
    let jointBytes: Uint8Array;
    if (useByte) {
      const j8 = new Uint8Array(joints.length);
      for (let i = 0; i < joints.length; i++) j8[i] = joints[i];
      jointBytes = j8;
    } else {
      const j16 = new Uint16Array(joints.length);
      for (let i = 0; i < joints.length; i++) j16[i] = joints[i];
      jointBytes = new Uint8Array(j16.buffer, j16.byteOffset, j16.byteLength);
    }
    const jSpan = w.push(jointBytes);
    const jView = doc.bufferViews.length;
    doc.bufferViews.push({ buffer: 0, ...jSpan, target: TARGET_ARRAY_BUFFER });
    jointsAcc = doc.accessors.length;
    doc.accessors.push({
      bufferView: jView,
      componentType: useByte ? COMPONENT_UNSIGNED_BYTE : COMPONENT_UNSIGNED_SHORT,
      count: vCount,
      type: "VEC4",
    });
    const wOut = new Float32Array(weights);
    const wSpan = w.push(new Uint8Array(wOut.buffer, wOut.byteOffset, wOut.byteLength));
    const wView = doc.bufferViews.length;
    doc.bufferViews.push({ buffer: 0, ...wSpan, target: TARGET_ARRAY_BUFFER });
    weightsAcc = doc.accessors.length;
    doc.accessors.push({ bufferView: wView, componentType: COMPONENT_FLOAT, count: vCount, type: "VEC4" });
  }

  // Indices: uint16 when the vertex count fits, otherwise uint32.
  let idxBytes: Uint8Array;
  let idxComponent: number;
  if (vCount <= 65536) {
    const idx16 = new Uint16Array(iCount);
    for (let i = 0; i < iCount; i++) idx16[i] = geometry.indices[i];
    idxBytes = new Uint8Array(idx16.buffer, idx16.byteOffset, idx16.byteLength);
    idxComponent = COMPONENT_UNSIGNED_SHORT;
  } else {
    const idx32 = new Uint32Array(geometry.indices);
    idxBytes = new Uint8Array(idx32.buffer, idx32.byteOffset, idx32.byteLength);
    idxComponent = COMPONENT_UNSIGNED_INT;
  }
  const idxSpan = w.push(idxBytes);
  const idxView = doc.bufferViews.length;
  doc.bufferViews.push({ buffer: 0, ...idxSpan, target: TARGET_ELEMENT_ARRAY_BUFFER });
  const idxAcc = doc.accessors.length;
  doc.accessors.push({
    bufferView: idxView,
    componentType: idxComponent,
    count: iCount,
    type: "SCALAR",
  });

  const attributes: Record<string, number> = { POSITION: posAcc, NORMAL: nrmAcc, TEXCOORD_0: uvAcc };
  if (tanAcc !== undefined) attributes.TANGENT = tanAcc;
  if (jointsAcc !== undefined && weightsAcc !== undefined) {
    attributes.JOINTS_0 = jointsAcc;
    attributes.WEIGHTS_0 = weightsAcc;
  }
  doc.meshes.push({
    name: part.name,
    primitives: [
      {
        attributes,
        indices: idxAcc,
        material: part.material,
        mode: 4,
      },
    ],
  });
}

const texturePngCache = new Map<TextureKind, Uint8Array>();

// Pre-generated from texturePattern() + encodePng(128, 128, rgba, 9); see src/texture-data.ts.
function texturePng(kind: TextureKind): Uint8Array {
  let png = texturePngCache.get(kind);
  if (png) return png;
  png = new Uint8Array(Buffer.from(TEXTURE_PNG_BASE64[kind], "base64"));
  texturePngCache.set(kind, png);
  return png;
}

/** Build the glTF document + packed binary buffer for a compiled asset. */
export function buildGltfDocument(asset: CompiledAsset): { doc: GltfDocument; bin: Uint8Array } {
  const w = new BinWriter();
  const extensionsUsed = new Set<string>();
  let doc!: GltfDocument;
  const textureIndexMap = new Map<string, number>();
  const registerTexture = (key: string, name: string, png: Uint8Array): number => {
    const span = w.push(png);
    const viewIdx = doc.bufferViews.length;
    doc.bufferViews.push({ buffer: 0, ...span });
    if (!doc.images) doc.images = [];
    if (!doc.textures) doc.textures = [];
    if (!doc.samplers) doc.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
    const imageIdx = doc.images.length;
    doc.images.push({ bufferView: viewIdx, mimeType: "image/png", name });
    const texIdx = doc.textures.length;
    doc.textures.push({ sampler: 0, source: imageIdx, name });
    textureIndexMap.set(key, texIdx);
    return texIdx;
  };
  const ensureTexture: EnsureTexture = (kind, channel, size) => {
    const legacy = channel === "legacy";
    const key = legacy ? `legacy:${kind}` : `${kind}:${channel}:${size}`;
    const existing = textureIndexMap.get(key);
    if (existing !== undefined) return existing;
    const png = legacy ? texturePng(kind) : getMapPng(kind, channel, size);
    const name = legacy ? `procedural_${kind}` : `procedural_${kind}_${channel}_${size}`;
    return registerTexture(key, name, png);
  };
  const ensureBaked: EnsureBaked = (matName, channel, rgba, size) => {
    const key = `baked:${matName}:${channel}:${size}`;
    const existing = textureIndexMap.get(key);
    if (existing !== undefined) return existing;
    return registerTexture(key, `baked_${matName}_${channel}`, encodeRgbaPng(size, size, rgba));
  };

  doc = {
    asset: { version: "2.0", generator: GENERATOR },
    scene: 0,
    scenes: [{ name: asset.name, nodes: [0] }],
    nodes: [],
    meshes: [],
    materials: [],
    accessors: [],
    bufferViews: [],
    buffers: [{ byteLength: 0 }],
  };
  doc.materials = asset.materials.map((m) => materialToGltf(m, extensionsUsed, ensureTexture, ensureBaked));

  // Meshes are emitted in part order, so mesh index == part index.
  for (const part of asset.parts) {
    const mat = asset.materials[part.material];
    addPartMesh(part, w, doc, mat?.maps.normal != null || mat?.baked.normal != null);
  }

  const emitNode = (node: CompiledNode): number => {
    const index = doc.nodes.length;
    doc.nodes.push({ name: node.name });
    const childIndices: number[] = [];
    for (const child of node.children) childIndices.push(emitNode(child));
    doc.nodes[index] = nodeToGltf(node, () => childIndices);
    return index;
  };
  const rootIndex = emitNode(asset.root);
  if (rootIndex !== 0) throw new Error("internal error: root node must be index 0");
  doc.scenes[0].nodes = [rootIndex];

  // Rig bones + one shared skin (all rig bones as joints; JOINTS_0 indexes this list).
  let boneBase = -1;
  if (asset.rig) {
    const base = doc.nodes.length;
    boneBase = base;
    for (let i = 0; i < asset.rig.bones.length; i++) {
      const bone = asset.rig.bones[i];
      const boneNode: GltfNode = { name: bone.name };
      const t = bone.localTranslation;
      if (Math.abs(t[0]) > 1e-9 || Math.abs(t[1]) > 1e-9 || Math.abs(t[2]) > 1e-9) {
        boneNode.translation = [cleanZero(t[0]), cleanZero(t[1]), cleanZero(t[2])];
      }
      const q = bone.localQuat;
      const identity =
        Math.abs(q[3] - 1) < 1e-9 && Math.abs(q[0]) < 1e-9 && Math.abs(q[1]) < 1e-9 && Math.abs(q[2]) < 1e-9;
      if (!identity) boneNode.rotation = [cleanZero(q[0]), cleanZero(q[1]), cleanZero(q[2]), cleanZero(q[3])];
      if (bone.children.length > 0) boneNode.children = bone.children.map((ci) => base + ci);
      doc.nodes.push(boneNode);
    }
    for (const root of asset.rig.roots) doc.scenes[0].nodes.push(base + root);

    const hasSkinnedParts = asset.parts.some((p) => p.skin !== undefined);
    if (hasSkinnedParts) {
      const boneCount = asset.rig.bones.length;
      const ibm = new Float32Array(boneCount * 16);
      for (let i = 0; i < boneCount; i++) {
        const src = asset.rig.bones[i].inverseBindMatrix;
        for (let k = 0; k < 16; k++) ibm[i * 16 + k] = src[k];
      }
      const ibmSpan = w.push(new Uint8Array(ibm.buffer, ibm.byteOffset, ibm.byteLength));
      const ibmView = doc.bufferViews.length;
      doc.bufferViews.push({ buffer: 0, ...ibmSpan });
      const ibmAcc = doc.accessors.length;
      doc.accessors.push({
        bufferView: ibmView,
        componentType: COMPONENT_FLOAT,
        count: boneCount,
        type: "MAT4",
      });
      const skin: GltfSkin = {
        name: `${asset.name}_skin`,
        joints: asset.rig.bones.map((_, i) => base + i),
        inverseBindMatrices: ibmAcc,
      };
      if (asset.rig.roots.length > 0) skin.skeleton = base + asset.rig.roots[0];
      doc.skins = [skin];
      for (const node of doc.nodes) {
        if (node.mesh !== undefined && asset.parts[node.mesh]?.skin) {
          // Vertices were baked to world rest space; glTF ignores skinned node TRS.
          delete node.translation;
          delete node.rotation;
          delete node.scale;
          node.skin = 0;
        }
      }
    }
  }

  // Animation clips: LINEAR samplers over each track's times/values accessors,
  // targeting the rig bone nodes appended above.
  if (asset.animations && asset.animations.length > 0) {
    if (boneBase < 0) throw new Error("internal error: animations need rig bone nodes");
    doc.animations = asset.animations.map((anim) => {
      const samplers: GltfAnimation["samplers"] = [];
      const channels: GltfAnimation["channels"] = [];
      for (const tr of anim.tracks) {
        const tSpan = w.push(new Uint8Array(tr.times.buffer, tr.times.byteOffset, tr.times.byteLength));
        const tView = doc.bufferViews.length;
        doc.bufferViews.push({ buffer: 0, ...tSpan });
        let tMin = Infinity, tMax = -Infinity;
        for (let i = 0; i < tr.times.length; i++) {
          if (tr.times[i] < tMin) tMin = tr.times[i];
          if (tr.times[i] > tMax) tMax = tr.times[i];
        }
        const tAcc = doc.accessors.length;
        doc.accessors.push({ bufferView: tView, componentType: COMPONENT_FLOAT, count: tr.times.length, type: "SCALAR", min: [tMin], max: [tMax] });
        const vSpan = w.push(new Uint8Array(tr.values.buffer, tr.values.byteOffset, tr.values.byteLength));
        const vView = doc.bufferViews.length;
        doc.bufferViews.push({ buffer: 0, ...vSpan });
        const vAcc = doc.accessors.length;
        doc.accessors.push({
          bufferView: vView,
          componentType: COMPONENT_FLOAT,
          count: tr.times.length,
          type: tr.path === "rotation" ? "VEC4" : "VEC3",
        });
        const samplerIndex = samplers.length;
        samplers.push({ input: tAcc, output: vAcc, interpolation: "LINEAR" });
        channels.push({ sampler: samplerIndex, target: { node: boneBase + tr.bone, path: tr.path } });
      }
      return { name: anim.name, samplers, channels };
    });
  }

  // Recipe camera presets -> glTF cameras + scene nodes (viewable in any glTF viewer).
  if (asset.views.length > 0) {
    doc.cameras = [];
    for (const view of asset.views) {
      const cameraIndex = doc.cameras.length;
      doc.cameras.push({
        name: `view_${view.name}`,
        type: "perspective",
        perspective: {
          yfov: Number((view.fov * DEG).toFixed(6)),
          znear: 0.05,
          zfar: 2000,
        },
      });
      const q = quatLookAt(view.eye, view.target);
      const nodeIndex = doc.nodes.length;
      doc.nodes.push({
        name: `view_${view.name}`,
        camera: cameraIndex,
        translation: [cleanZero(view.eye[0]), cleanZero(view.eye[1]), cleanZero(view.eye[2])],
        rotation: [cleanZero(q[0]), cleanZero(q[1]), cleanZero(q[2]), cleanZero(q[3])],
      });
      doc.scenes[0].nodes.push(nodeIndex);
    }
  }

  if (extensionsUsed.size > 0) doc.extensionsUsed = [...extensionsUsed].sort();

  const { bytes: bin, length: binLength } = w.finish();
  doc.buffers[0].byteLength = binLength;
  return { doc, bin };
}

/** Build a glTF 2.0 binary (.glb) from a compiled asset. */
export function buildGlb(asset: CompiledAsset): GlbBuildResult {
  const { doc, bin } = buildGltfDocument(asset);

  // JSON chunk, padded with spaces to 4 bytes.
  const jsonRaw = new TextEncoder().encode(JSON.stringify(doc));
  const jsonPad = (4 - (jsonRaw.byteLength % 4)) % 4;
  const jsonLength = jsonRaw.byteLength + jsonPad;

  const totalLength = 12 + 8 + jsonLength + 8 + bin.byteLength;
  const out = new Uint8Array(totalLength);
  const view = new DataView(out.buffer);

  // GLB header
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLength, true);

  // JSON chunk
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, CHUNK_JSON, true);
  out.set(jsonRaw, 20);
  out.fill(0x20, 20 + jsonRaw.byteLength, 20 + jsonLength);

  // BIN chunk
  const binHeader = 20 + jsonLength;
  view.setUint32(binHeader, bin.byteLength, true);
  view.setUint32(binHeader + 4, CHUNK_BIN, true);
  out.set(bin, binHeader + 8);

  return { glb: out, json: doc, binBytes: bin.byteLength };
}

/** Build a JSON glTF (.gltf) + external binary buffer (.bin). */
export function buildGltf(asset: CompiledAsset, binUri: string): { json: GltfDocument; jsonText: string; bin: Uint8Array } {
  const { doc, bin } = buildGltfDocument(asset);
  doc.buffers[0].uri = binUri;
  return { json: doc, jsonText: JSON.stringify(doc, null, 2) + "\n", bin };
}

/** Parse a GLB container back into its JSON document and BIN bytes (for tests/tools). */
export function readGlb(bytes: Uint8Array): { json: GltfDocument; bin: Uint8Array; version: number } {
  if (bytes.byteLength < 20) throw new Error("GLB too small");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new Error("bad GLB magic");
  const version = view.getUint32(4, true);
  const declared = view.getUint32(8, true);
  if (declared !== bytes.byteLength) throw new Error(`GLB length mismatch: header ${declared}, file ${bytes.byteLength}`);
  let offset = 12;
  let json: GltfDocument | null = null;
  let bin: Uint8Array = new Uint8Array(0);
  while (offset + 8 <= declared) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    offset += 8;
    if (offset + length > declared) throw new Error("GLB chunk overruns declared length");
    if (type === CHUNK_JSON && !json) {
      const text = new TextDecoder().decode(bytes.subarray(offset, offset + length)).trimEnd();
      json = JSON.parse(text) as GltfDocument;
    } else if (type === CHUNK_BIN) {
      bin = bytes.subarray(offset, offset + length);
    }
    offset += length;
  }
  if (!json) throw new Error("GLB missing JSON chunk");
  return { json, bin, version };
}

// ---------------------------------------------------------------------------
// World-space baking (OBJ / STL / PLY export + analysis)
// ---------------------------------------------------------------------------

export interface BakedPart {
  name: string;
  material: number;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export function bakeParts(asset: CompiledAsset): BakedPart[] {
  return asset.parts.map((p) => {
    const src = p.geometry;
    const count = src.positions.length / 3;
    const positions = new Float32Array(src.positions.length);
    const normals = new Float32Array(src.positions.length);
    for (let i = 0; i < count; i++) {
      const wp = transformPoint(p.worldMatrix, [src.positions[i * 3], src.positions[i * 3 + 1], src.positions[i * 3 + 2]]);
      positions[i * 3] = wp[0];
      positions[i * 3 + 1] = wp[1];
      positions[i * 3 + 2] = wp[2];
      const wn = applyNormalMatrix(p.normalMatrix, [src.normals[i * 3], src.normals[i * 3 + 1], src.normals[i * 3 + 2]]);
      normals[i * 3] = wn[0];
      normals[i * 3 + 1] = wn[1];
      normals[i * 3 + 2] = wn[2];
    }
    const uvs = new Float32Array(src.uv && src.uv.length === count * 2 ? src.uv : ensureGeometryUv(src));
    return { name: p.name, material: p.material, positions, normals, uvs, indices: src.indices };
  });
}

function fmtNum(v: number, digits = 5): string {
  if (Object.is(v, -0)) v = 0;
  let s = v.toFixed(digits);
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return s === "-0" ? "0" : s;
}

function mtlName(s: string): string {
  return s.trim().replace(/\s+/g, "_") || "material";
}

function srgbOf(hex: string): [number, number, number] {
  return parseColor(hex);
}

function emissiveSrgb(m: ResolvedMaterial): [number, number, number] | null {
  if (!m.emissiveHex) return null;
  return srgbOf(m.emissiveHex);
}

function roughnessExponent(rough: number): number {
  const r = Math.max(0.04, Math.min(1, rough));
  return Math.max(2, Math.min(1000, 2 / Math.pow(r, 4) - 2));
}

// ---------------------------------------------------------------------------
// Format writers: glTF (.gltf+.bin), OBJ+MTL, binary STL, binary PLY
// ---------------------------------------------------------------------------

export type FormatName = "glb" | "gltf" | "obj" | "stl" | "ply";
export const FORMAT_NAMES: FormatName[] = ["glb", "gltf", "obj", "stl", "ply"];

export function exportMtl(asset: CompiledAsset): string {
  const lines: string[] = [`# Tideforge ${GENERATOR} materials for ${asset.name}`];
  for (const m of asset.materials) {
    const [r, g, b] = srgbOf(m.colorHex);
    const em = emissiveSrgb(m);
    lines.push("", `newmtl ${mtlName(m.name)}`);
    lines.push(`Kd ${fmtNum(r, 4)} ${fmtNum(g, 4)} ${fmtNum(b, 4)}`);
    lines.push("Ka 0 0 0");
    // Specular colour: 4% dielectric -> base colour for metals.
    lines.push(`Ks ${fmtNum(0.04 + (m.linear[0] - 0.04) * m.metallic, 4)} ${fmtNum(0.04 + (m.linear[1] - 0.04) * m.metallic, 4)} ${fmtNum(0.04 + (m.linear[2] - 0.04) * m.metallic, 4)}`);
    lines.push(`Ns ${fmtNum(roughnessExponent(m.roughness), 2)}`);
    lines.push(`Pr ${fmtNum(m.roughness, 4)}`);
    lines.push(`Pm ${fmtNum(m.metallic, 4)}`);
    lines.push(`d ${fmtNum(m.alpha, 4)}`);
    if (em) lines.push(`Ke ${fmtNum(em[0], 4)} ${fmtNum(em[1], 4)} ${fmtNum(em[2], 4)}`);
    if (m.baked.albedo || m.maps.albedo) lines.push(`map_Kd ${mtlTextureName(asset.name, m.name, "albedo")}`);
    else if (m.texture) lines.push(`map_Kd ${mtlTextureName(asset.name, m.name, "albedo")}`);
    if (m.baked.normal || m.maps.normal) lines.push(`norm ${mtlTextureName(asset.name, m.name, "normal")}`);
    if (m.baked.orm || m.maps.orm) lines.push(`map_Pr ${mtlTextureName(asset.name, m.name, "orm")}`);
    lines.push("illum 2");
  }
  return lines.join("\n") + "\n";
}

function mtlTextureName(assetName: string, materialName: string, channel: MapChannel): string {
  return `${assetName}_${mtlName(materialName)}_${channel}.png`;
}

/** Texture files referenced by exportMtl, for the OBJ sidecar writer. */
export function objSidecarTextures(asset: CompiledAsset): Array<{ file: string; bytes: Uint8Array }> {
  const out: Array<{ file: string; bytes: Uint8Array }> = [];
  const seen = new Set<string>();
  for (const m of asset.materials) {
    const add = (kind: TextureKind, channel: MapChannel, legacy: boolean): void => {
      const file = mtlTextureName(asset.name, m.name, channel);
      if (seen.has(file)) return;
      seen.add(file);
      out.push({
        file,
        bytes: legacy ? texturePng(kind) : getMapPng(kind, channel, m.mapSize),
      });
    };
    const addBaked = (channel: MapChannel, rgba: Uint8Array | null): void => {
      if (!rgba) return;
      const file = mtlTextureName(asset.name, m.name, channel);
      if (seen.has(file)) return;
      seen.add(file);
      out.push({ file, bytes: encodeRgbaPng(m.baked.size, m.baked.size, rgba) });
    };
    if (m.baked.albedo) addBaked("albedo", m.baked.albedo);
    else if (m.maps.albedo) add(m.maps.albedo, "albedo", false);
    else if (m.texture) add(m.texture, "albedo", true);
    if (m.baked.normal) addBaked("normal", m.baked.normal);
    else if (m.maps.normal) add(m.maps.normal, "normal", false);
    if (m.baked.orm) addBaked("orm", m.baked.orm);
    else if (m.maps.orm) add(m.maps.orm, "orm", false);
  }
  return out;
}

export function exportObj(asset: CompiledAsset, mtlFileName: string): string {
  const baked = bakeParts(asset);
  const lines: string[] = [
    `# Tideforge ${GENERATOR}`,
    `# asset: ${asset.name} | +Y up | ${asset.units}`,
    `mtllib ${mtlFileName}`,
  ];
  let base = 1;
  for (const part of baked) {
    const vCount = part.positions.length / 3;
    const m = asset.materials[part.material];
    lines.push(`o ${mtlName(part.name)}`);
    for (let i = 0; i < vCount; i++) {
      lines.push(`v ${fmtNum(part.positions[i * 3])} ${fmtNum(part.positions[i * 3 + 1])} ${fmtNum(part.positions[i * 3 + 2])}`);
    }
    for (let i = 0; i < vCount; i++) {
      lines.push(`vn ${fmtNum(part.normals[i * 3])} ${fmtNum(part.normals[i * 3 + 1])} ${fmtNum(part.normals[i * 3 + 2])}`);
    }
    for (let i = 0; i < vCount; i++) {
      lines.push(`vt ${fmtNum(part.uvs[i * 2])} ${fmtNum(part.uvs[i * 2 + 1])}`);
    }
    lines.push(`usemtl ${mtlName(m.name)}`);
    for (let t = 0; t < part.indices.length; t += 3) {
      const a = base + part.indices[t], b = base + part.indices[t + 1], c = base + part.indices[t + 2];
      lines.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`);
    }
    base += vCount;
  }
  return lines.join("\n") + "\n";
}

export function exportStl(asset: CompiledAsset): Uint8Array {
  const baked = bakeParts(asset);
  let triTotal = 0;
  for (const p of baked) triTotal += p.indices.length / 3;
  const out = new Uint8Array(84 + triTotal * 50);
  const header = `Tideforge ${GENERATOR} ${asset.name} | binary STL | +Y up | ${asset.units}`;
  for (let i = 0; i < 80; i++) out[i] = i < header.length ? header.charCodeAt(i) & 0x7f : 0x20;
  const view = new DataView(out.buffer);
  view.setUint32(80, triTotal, true);
  let off = 84;
  for (const part of baked) {
    const P = part.positions, idx = part.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const ia = idx[t] * 3, ib = idx[t + 1] * 3, ic = idx[t + 2] * 3;
      const ux = P[ib] - P[ia], uy = P[ib + 1] - P[ia + 1], uz = P[ib + 2] - P[ia + 2];
      const vx = P[ic] - P[ia], vy = P[ic + 1] - P[ia + 1], vz = P[ic + 2] - P[ia + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz);
      if (nl > 1e-12) { nx /= nl; ny /= nl; nz /= nl; } else { nx = 0; ny = 1; nz = 0; }
      view.setFloat32(off, nx, true);
      view.setFloat32(off + 4, ny, true);
      view.setFloat32(off + 8, nz, true);
      view.setFloat32(off + 12, P[ia], true);
      view.setFloat32(off + 16, P[ia + 1], true);
      view.setFloat32(off + 20, P[ia + 2], true);
      view.setFloat32(off + 24, P[ib], true);
      view.setFloat32(off + 28, P[ib + 1], true);
      view.setFloat32(off + 32, P[ib + 2], true);
      view.setFloat32(off + 36, P[ic], true);
      view.setFloat32(off + 40, P[ic + 1], true);
      view.setFloat32(off + 44, P[ic + 2], true);
      view.setUint16(off + 48, 0, true);
      off += 50;
    }
  }
  return out;
}

export function exportPly(asset: CompiledAsset): Uint8Array {
  const baked = bakeParts(asset);
  let vertTotal = 0, triTotal = 0;
  for (const p of baked) {
    vertTotal += p.positions.length / 3;
    triTotal += p.indices.length / 3;
  }
  const headerText = [
    "ply",
    "format binary_little_endian 1.0",
    `comment Tideforge ${GENERATOR} ${asset.name}`,
    `comment +Y up, ${asset.units}`,
    `element vertex ${vertTotal}`,
    "property float x",
    "property float y",
    "property float z",
    "property float nx",
    "property float ny",
    "property float nz",
    "property uchar red",
    "property uchar green",
    "property uchar blue",
    "property uchar alpha",
    `element face ${triTotal}`,
    "property list uchar int vertex_indices",
    "end_header",
    "",
  ].join("\n");
  const header = new TextEncoder().encode(headerText);
  const VSTRIDE = 28, FSTRIDE = 13;
  const out = new Uint8Array(header.byteLength + vertTotal * VSTRIDE + triTotal * FSTRIDE);
  out.set(header, 0);
  let off = header.byteLength;
  const view = new DataView(out.buffer);
  for (const part of baked) {
    const m = asset.materials[part.material];
    const [r, g, b] = srgbOf(m.colorHex);
    const R = Math.round(r * 255), G = Math.round(g * 255), B = Math.round(b * 255), A = Math.round(m.alpha * 255);
    const vCount = part.positions.length / 3;
    for (let i = 0; i < vCount; i++) {
      view.setFloat32(off, part.positions[i * 3], true);
      view.setFloat32(off + 4, part.positions[i * 3 + 1], true);
      view.setFloat32(off + 8, part.positions[i * 3 + 2], true);
      view.setFloat32(off + 12, part.normals[i * 3], true);
      view.setFloat32(off + 16, part.normals[i * 3 + 1], true);
      view.setFloat32(off + 20, part.normals[i * 3 + 2], true);
      out[off + 24] = R;
      out[off + 25] = G;
      out[off + 26] = B;
      out[off + 27] = A;
      off += VSTRIDE;
    }
  }
  let base = 0;
  for (const part of baked) {
    for (let t = 0; t < part.indices.length; t += 3) {
      out[off] = 3;
      view.setInt32(off + 1, base + part.indices[t], true);
      view.setInt32(off + 5, base + part.indices[t + 1], true);
      view.setInt32(off + 9, base + part.indices[t + 2], true);
      off += FSTRIDE;
    }
    base += part.positions.length / 3;
  }
  if (off !== out.byteLength) throw new Error("internal error: PLY size mismatch");
  return out;
}

export interface WrittenFormat {
  format: FormatName;
  primary: string;
  files: string[];
  bytes: number;
}

/** Write one format for the asset into outDir (files are created if needed). */
export function writeFormatFiles(asset: CompiledAsset, baseName: string, outDir: string, format: FormatName): WrittenFormat {
  const target = (f: string) => path.join(outDir, f);
  const write = (f: string, data: Uint8Array | string): number => {
    fs.writeFileSync(target(f), data);
    return typeof data === "string" ? Buffer.byteLength(data) : data.byteLength;
  };
  if (format === "glb") {
    const glb = buildGlb(asset).glb;
    write(`${baseName}.glb`, glb);
    return { format, primary: `${baseName}.glb`, files: [`${baseName}.glb`], bytes: glb.byteLength };
  }
  if (format === "gltf") {
    const binName = `${baseName}.bin`;
    const g = buildGltf(asset, binName);
    const a = write(`${baseName}.gltf`, g.jsonText);
    const b = write(binName, g.bin);
    return { format, primary: `${baseName}.gltf`, files: [`${baseName}.gltf`, binName], bytes: a + b };
  }
  if (format === "obj") {
    const mtlName = `${baseName}.mtl`;
    const obj = exportObj(asset, mtlName);
    const mtl = exportMtl(asset);
    const files = [`${baseName}.obj`, mtlName];
    let bytes = write(`${baseName}.obj`, obj) + write(mtlName, mtl);
    for (const tex of objSidecarTextures(asset)) {
      bytes += write(tex.file, tex.bytes);
      files.push(tex.file);
    }
    return { format, primary: `${baseName}.obj`, files, bytes };
  }
  if (format === "stl") {
    const stl = exportStl(asset);
    write(`${baseName}.stl`, stl);
    return { format, primary: `${baseName}.stl`, files: [`${baseName}.stl`], bytes: stl.byteLength };
  }
  const ply = exportPly(asset);
  write(`${baseName}.ply`, ply);
  return { format, primary: `${baseName}.ply`, files: [`${baseName}.ply`], bytes: ply.byteLength };
}

// ---------------------------------------------------------------------------
// Readers for inspect: glTF/GLB, OBJ+MTL, STL, PLY -> common RawScene
// ---------------------------------------------------------------------------

export interface RawMaterial {
  name: string;
  color?: string;
  roughness?: number;
  metallic?: number;
  alpha?: number;
  doubleSided?: boolean;
  emissive?: string;
  emissiveStrength?: number;
  hasTexture?: boolean;
  hasAlbedoMap?: boolean;
  hasNormalMap?: boolean;
  hasOrmMap?: boolean;
  mapSize?: number;
}

export interface RawPrimitive {
  name: string;
  positions: Float32Array;
  normals?: Float32Array;
  uvs?: Float32Array;
  tangents?: Float32Array;
  indices: Uint32Array;
  material?: number;
}

export interface RawRigInfo {
  bones: number;
  skinnedParts: number;
  maxInfluences: number;
  weightSumErrors: number;
  unusedBones: number;
}

export interface RawScene {
  format: FormatName;
  name?: string;
  primitives: RawPrimitive[];
  materials: RawMaterial[];
  nodeCount?: number;
  issues: Array<{ code: string; detail: string }>;
  rig?: RawRigInfo;
}

export interface LoadedScene {
  raw: RawScene;
  bytes: Uint8Array;
  gltf?: { doc: any; bin: Uint8Array };
}

const COMPONENT_BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

function readAccessor(doc: any, bin: Uint8Array, index: number, allowNormalized = true): number[] | null {
  const acc = doc.accessors?.[index];
  if (!acc) return null;
  const bv = doc.bufferViews?.[acc.bufferView];
  if (!bv) return null;
  const comps = TYPE_COMPONENTS[acc.type];
  const compBytes = COMPONENT_BYTES[acc.componentType];
  if (!comps || !compBytes) return null;
  const count = acc.count;
  if (!Number.isInteger(count) || count < 0) return null;
  const stride = bv.byteStride ?? comps * compBytes;
  const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const viewLimit = Math.min(bin.byteLength, (bv.byteOffset ?? 0) + bv.byteLength);
  if (count > 0 && (base < 0 || base + (count - 1) * stride + comps * compBytes > viewLimit)) return null;
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const values = new Array<number>(count * comps);
  for (let i = 0; i < count; i++) {
    const off = base + i * stride;
    for (let k = 0; k < comps; k++) {
      const o = off + k * compBytes;
      let v: number;
      switch (acc.componentType) {
        case 5120: v = view.getInt8(o); if (allowNormalized && acc.normalized) v = Math.max(v / 127, -1); break;
        case 5121: v = view.getUint8(o); if (allowNormalized && acc.normalized) v /= 255; break;
        case 5122: v = view.getInt16(o, true); if (allowNormalized && acc.normalized) v = Math.max(v / 32767, -1); break;
        case 5123: v = view.getUint16(o, true); if (allowNormalized && acc.normalized) v /= 65535; break;
        case 5125: v = view.getUint32(o, true); break;
        case 5126: v = view.getFloat32(o, true); break;
        default: return null;
      }
      values[i * comps + k] = v;
    }
  }
  return values;
}

/** Read a glTF accessor into plain numbers (shared with structural validation). */
export function readGltfAccessor(doc: any, bin: Uint8Array, index: number, allowNormalized = true): number[] | null {
  return readAccessor(doc, bin, index, allowNormalized);
}

/** Decode a glTF JSON document + BIN buffer into world-space primitives. */
export function parseGltfDocument(doc: any, bin: Uint8Array, format: "glb" | "gltf"): RawScene {
  const issues: RawScene["issues"] = [];
  const materials: RawMaterial[] = (doc?.materials ?? []).map((m: any, i: number): RawMaterial => {
    const pbr = m.pbrMetallicRoughness ?? {};
    const f = Array.isArray(pbr.baseColorFactor) ? pbr.baseColorFactor : [1, 1, 1, 1];
    const out: RawMaterial = {
      name: m.name ?? `material_${i}`,
      color: rgbToHex([linearToSrgb(f[0]), linearToSrgb(f[1]), linearToSrgb(f[2])]),
      roughness: pbr.roughnessFactor ?? 1,
      metallic: pbr.metallicFactor ?? 1,
      alpha: f[3] ?? 1,
      doubleSided: !!m.doubleSided,
    };
    if (Array.isArray(m.emissiveFactor)) {
      out.emissive = rgbToHex([linearToSrgb(m.emissiveFactor[0]), linearToSrgb(m.emissiveFactor[1]), linearToSrgb(m.emissiveFactor[2])]);
      const strength = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength;
      if (typeof strength === "number") out.emissiveStrength = strength;
    }
    if (pbr.baseColorTexture) { out.hasTexture = true; out.hasAlbedoMap = true; }
    if (m.normalTexture) { out.hasTexture = true; out.hasNormalMap = true; }
    if (m.occlusionTexture || pbr.metallicRoughnessTexture) { out.hasTexture = true; out.hasOrmMap = true; }
    if (m.emissiveTexture) out.hasTexture = true;
    return out;
  });

  const primitives: RawPrimitive[] = [];
  const nodes = doc?.nodes ?? [];
  const sceneIndex = doc?.scene ?? 0;
  const scene = doc?.scenes?.[sceneIndex];
  const jointNodes = new Set<number>();
  for (const skin of doc?.skins ?? []) {
    for (const j of skin?.joints ?? []) if (Number.isInteger(j)) jointNodes.add(j);
  }
  const usedBoneNodes = new Set<number>();
  let skinnedPrimCount = 0;
  let maxInfluences = 0;
  let weightSumErrors = 0;
  let hadSkinNode = false;
  const visit = (ni: number, parent: Mat4): void => {
    const node = nodes[ni];
    if (!node) {
      issues.push({ code: "TF016", detail: `node[${ni}] is out of range` });
      return;
    }
    const skin = node.skin !== undefined ? doc?.skins?.[node.skin] : undefined;
    if (node.skin !== undefined) hadSkinNode = true;
    const local: Mat4 =
      Array.isArray(node.matrix) && node.matrix.length === 16
        ? node.matrix.map(Number)
        : composeMatrix({ pos: node.translation, quat: node.rotation, scale: node.scale });
    const world = mat4Multiply(parent, local);
    if (node.mesh !== undefined) {
      const mesh = doc.meshes?.[node.mesh];
      if (!mesh) issues.push({ code: "TF016", detail: `node "${node.name ?? ni}" references missing mesh ${node.mesh}` });
      const nm = normalMatrix(world);
      (mesh?.primitives ?? []).forEach((prim: any, _pi: number) => {
        const name = node.name ?? mesh?.name ?? `node_${ni}`;
        if (prim.mode !== undefined && prim.mode !== 4) {
          issues.push({ code: "TF015", detail: `${name}: unsupported primitive mode ${prim.mode}` });
          return;
        }
        const attrs = prim.attributes ?? {};
        if (Object.keys(attrs).some((k) => /^(JOINTS|WEIGHTS)_[1-9]\d*$/.test(k))) {
          issues.push({ code: "TF075", detail: `${name}: more than 4 skin influences (extra JOINTS/WEIGHTS sets)` });
        }
        const posVals = readAccessor(doc, bin, prim.attributes?.POSITION);
        if (!posVals) {
          issues.push({ code: "TF015", detail: `${name}: unreadable POSITION accessor` });
          return;
        }
        const vCount = posVals.length / 3;
        const positions = new Float32Array(vCount * 3);
        for (let i = 0; i < vCount; i++) {
          const p = transformPoint(world, [posVals[i * 3], posVals[i * 3 + 1], posVals[i * 3 + 2]]);
          positions[i * 3] = p[0];
          positions[i * 3 + 1] = p[1];
          positions[i * 3 + 2] = p[2];
        }
        let normals: Float32Array | undefined;
        if (prim.attributes?.NORMAL !== undefined) {
          const nVals = readAccessor(doc, bin, prim.attributes.NORMAL);
          if (nVals && nVals.length / 3 === vCount) {
            normals = new Float32Array(vCount * 3);
            for (let i = 0; i < vCount; i++) {
              const n = applyNormalMatrix(nm, [nVals[i * 3], nVals[i * 3 + 1], nVals[i * 3 + 2]]);
              normals[i * 3] = n[0];
              normals[i * 3 + 1] = n[1];
              normals[i * 3 + 2] = n[2];
            }
          } else {
            issues.push({ code: "TF010", detail: `${name}: NORMAL accessor count/type mismatch` });
          }
        }
        let uvs: Float32Array | undefined;
        if (prim.attributes?.TEXCOORD_0 !== undefined) {
          const uvVals = readAccessor(doc, bin, prim.attributes.TEXCOORD_0);
          if (uvVals && uvVals.length / 2 === vCount) uvs = new Float32Array(uvVals);
        }
        let tangents: Float32Array | undefined;
        if (prim.attributes?.TANGENT !== undefined) {
          const tanVals = readAccessor(doc, bin, prim.attributes.TANGENT);
          if (tanVals && tanVals.length / 4 === vCount) tangents = new Float32Array(tanVals);
        }
        let indices: Uint32Array;
        if (prim.indices !== undefined) {
          const idxVals = readAccessor(doc, bin, prim.indices, false);
          if (!idxVals) {
            issues.push({ code: "TF015", detail: `${name}: unreadable indices accessor` });
            return;
          }
          indices = new Uint32Array(idxVals);
        } else {
          indices = new Uint32Array(vCount);
          for (let i = 0; i < vCount; i++) indices[i] = i;
        }
        const primOut: RawPrimitive = { name, positions, indices };
        if (normals) primOut.normals = normals;
        if (uvs) primOut.uvs = uvs;
        if (tangents) primOut.tangents = tangents;
        if (prim.material !== undefined) primOut.material = prim.material;
        if (attrs.JOINTS_0 !== undefined || attrs.WEIGHTS_0 !== undefined) {
          skinnedPrimCount++;
          const jVals = readAccessor(doc, bin, attrs.JOINTS_0);
          const wVals = readAccessor(doc, bin, attrs.WEIGHTS_0);
          if (jVals && wVals && jVals.length === vCount * 4 && wVals.length === vCount * 4) {
            for (let vi = 0; vi < vCount; vi++) {
              let sum = 0;
              let count = 0;
              let bad = false;
              for (let k = 0; k < 4; k++) {
                const w = wVals[vi * 4 + k];
                const jl = jVals[vi * 4 + k];
                if (!Number.isFinite(w) || w < 0) {
                  bad = true;
                  continue;
                }
                sum += w;
                if (w > 1e-6) {
                  count++;
                  if (skin && Number.isInteger(jl) && jl >= 0 && jl < skin.joints.length) {
                    const bj = skin.joints[jl];
                    if (Number.isInteger(bj)) usedBoneNodes.add(bj);
                  }
                }
              }
              if (count > maxInfluences) maxInfluences = count;
              if (bad || !Number.isFinite(sum) || Math.abs(sum - 1) > 1e-3) weightSumErrors++;
            }
          } else {
            weightSumErrors += vCount;
          }
        }
        primitives.push(primOut);
      });
    }
    for (const child of node.children ?? []) visit(child, world);
  };
  for (const root of scene?.nodes ?? []) visit(root, mat4Identity());
  let rig: RawRigInfo | undefined;
  if (jointNodes.size > 0 || hadSkinNode || skinnedPrimCount > 0) {
    const bones = jointNodes.size;
    const unusedBones = Math.max(0, bones - usedBoneNodes.size);
    if (unusedBones > 0 && skinnedPrimCount > 0) {
      issues.push({ code: "TF076", detail: `${unusedBones} rig bone(s) not referenced by any skin weight` });
    }
    rig = { bones, skinnedParts: skinnedPrimCount, maxInfluences, weightSumErrors, unusedBones };
  }
  const out: RawScene = { format, primitives, materials, nodeCount: nodes.length, issues };
  if (scene?.name) out.name = scene.name;
  if (rig) out.rig = rig;
  return out;
}

// ------------------------------- OBJ + MTL ---------------------------------

export function parseMtl(text: string): RawMaterial[] {
  const out: RawMaterial[] = [];
  let cur: RawMaterial | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const p = line.split(/\s+/);
    if (p[0] === "newmtl") {
      cur = { name: p.slice(1).join(" ") || `material_${out.length}` };
      out.push(cur);
    } else if (!cur) continue;
    else if (p[0] === "Kd" && p.length >= 4) cur.color = rgbToHex([Number(p[1]), Number(p[2]), Number(p[3])]);
    else if (p[0] === "Pr" && p.length >= 2) cur.roughness = Number(p[1]);
    else if (p[0] === "Pm" && p.length >= 2) cur.metallic = Number(p[1]);
    else if (p[0] === "d" && p.length >= 2) cur.alpha = Number(p[1]);
    else if (p[0] === "Ke" && p.length >= 4) cur.emissive = rgbToHex([Number(p[1]), Number(p[2]), Number(p[3])]);
    else if (p[0] === "Ns" && p.length >= 2 && cur.roughness === undefined) {
      cur.roughness = Math.max(0.04, Math.min(1, Math.pow(2 / (Math.max(0, Number(p[1])) + 2), 0.25)));
    } else if (p[0] === "map_Kd") { cur.hasTexture = true; cur.hasAlbedoMap = true; }
    else if (p[0] === "norm" || p[0] === "map_Bump" || p[0] === "bump") { cur.hasTexture = true; cur.hasNormalMap = true; }
    else if (p[0] === "map_Pr" || p[0] === "map_Pm" || p[0] === "map_ao") { cur.hasTexture = true; cur.hasOrmMap = true; }
  }
  return out;
}

function objIndex(token: string, count: number): number {
  const n = Number(token);
  if (!Number.isInteger(n) || n === 0) return NaN;
  return n > 0 ? n - 1 : count + n;
}

export function parseObj(text: string, baseDir?: string): RawScene {
  const issues: RawScene["issues"] = [];
  const verts: number[] = [];
  const norms: number[] = [];
  const texCoords: number[] = [];
  interface ObjRef { vi: number; ni: number; ti: number }
  const groups: Array<{ name: string; faces: Array<{ refs: ObjRef[]; material?: string }> }> = [];
  const mtlMap = new Map<string, RawMaterial>();
  let currentGroup: { name: string; faces: Array<{ refs: ObjRef[]; material?: string }> } | null = null;
  let pendingName: string | undefined;
  let currentMaterial: string | undefined;
  let mtlLoaded = false;

  const group = () => {
    if (!currentGroup) {
      currentGroup = { name: pendingName ?? "mesh", faces: [] };
      groups.push(currentGroup);
    }
    return currentGroup;
  };

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    const tag = parts[0];
    if (tag === "v" && parts.length >= 4) {
      verts.push(Number(parts[1]), Number(parts[2]), Number(parts[3]));
    } else if (tag === "vn" && parts.length >= 4) {
      norms.push(Number(parts[1]), Number(parts[2]), Number(parts[3]));
    } else if (tag === "vt" && parts.length >= 3) {
      texCoords.push(Number(parts[1]), Number(parts[2]));
    } else if (tag === "o" || tag === "g") {
      pendingName = parts.slice(1).join(" ") || undefined;
      currentGroup = null;
    } else if (tag === "usemtl") {
      currentMaterial = parts.slice(1).join(" ") || undefined;
    } else if (tag === "mtllib" && baseDir && !mtlLoaded) {
      mtlLoaded = true;
      const file = parts.slice(1).join(" ");
      const mp = path.resolve(baseDir, file);
      if (fs.existsSync(mp)) {
        for (const m of parseMtl(fs.readFileSync(mp, "utf8"))) mtlMap.set(m.name, m);
      }
    } else if (tag === "f" && parts.length >= 4) {
      const refs: ObjRef[] = [];
      let bad = false;
      for (const tok of parts.slice(1)) {
        const bits = tok.split("/");
        const vi = objIndex(bits[0], verts.length / 3);
        const ti = bits.length >= 2 && bits[1] ? objIndex(bits[1], texCoords.length / 2) : -1;
        const ni = bits.length >= 3 && bits[2] ? objIndex(bits[2], norms.length / 3) : -1;
        if (!Number.isInteger(vi) || vi < 0 || vi >= verts.length / 3) {
          issues.push({ code: "TF012", detail: `face references invalid vertex index "${bits[0]}"` });
          bad = true;
          break;
        }
        if (ti !== -1 && (!Number.isInteger(ti) || ti < 0 || ti >= texCoords.length / 2)) {
          issues.push({ code: "TF012", detail: `face references invalid uv index "${bits[1]}"` });
          bad = true;
          break;
        }
        if (ni !== -1 && (!Number.isInteger(ni) || ni < 0 || ni >= norms.length / 3)) {
          issues.push({ code: "TF012", detail: `face references invalid normal index "${bits[2]}"` });
          bad = true;
          break;
        }
        refs.push({ vi, ni, ti });
      }
      if (bad) continue;
      const g = group();
      for (let k = 1; k + 1 < refs.length; k++) g.faces.push({ refs: [refs[0], refs[k], refs[k + 1]], material: currentMaterial });
    }
  }

  const materials: RawMaterial[] = [];
  const materialIndex = (name?: string): number | undefined => {
    if (!name) return undefined;
    let idx = materials.findIndex((m) => m.name === name);
    if (idx < 0) {
      materials.push(mtlMap.get(name) ?? { name });
      idx = materials.length - 1;
    }
    return idx;
  };

  const primitives: RawPrimitive[] = [];
  for (const g of groups) {
    const remap = new Map<string, number>();
    const posOut: number[] = [];
    const nrmOut: number[] = [];
    const uvOut: number[] = [];
    const idxOut: number[] = [];
    let hasAllNormals = true;
    let hasAllUvs = true;
    for (const face of g.faces) {
      for (const r of face.refs) {
        if (r.ni < 0) hasAllNormals = false;
        if (r.ti < 0) hasAllUvs = false;
      }
    }
    // Group faces by material to keep one material per primitive.
    const byMat = new Map<number | undefined, typeof g.faces>();
    for (const face of g.faces) {
      const mi = materialIndex(face.material);
      const key = mi === undefined ? undefined : mi;
      const list = byMat.get(key);
      if (list) list.push(face);
      else byMat.set(key, [face]);
    }
    for (const [mi, faces] of byMat) {
      remap.clear();
      posOut.length = 0;
      nrmOut.length = 0;
      uvOut.length = 0;
      idxOut.length = 0;
      for (const face of faces) {
        for (const r of face.refs) {
          const key = hasAllNormals || hasAllUvs
            ? `${r.vi}:${hasAllNormals ? r.ni : ""}:${hasAllUvs ? r.ti : ""}`
            : `${r.vi}`;
          let mapped = remap.get(key);
          if (mapped === undefined) {
            mapped = posOut.length / 3;
            remap.set(key, mapped);
            posOut.push(verts[r.vi * 3], verts[r.vi * 3 + 1], verts[r.vi * 3 + 2]);
            if (hasAllNormals) nrmOut.push(norms[r.ni * 3], norms[r.ni * 3 + 1], norms[r.ni * 3 + 2]);
            if (hasAllUvs) uvOut.push(texCoords[r.ti * 2], texCoords[r.ti * 2 + 1]);
          }
          idxOut.push(mapped);
        }
      }
      if (idxOut.length === 0) continue;
      const prim: RawPrimitive = {
        name: g.name,
        positions: new Float32Array(posOut),
        indices: new Uint32Array(idxOut),
      };
      if (hasAllNormals) prim.normals = new Float32Array(nrmOut);
      if (hasAllUvs) prim.uvs = new Float32Array(uvOut);
      if (mi !== undefined) prim.material = mi;
      primitives.push(prim);
    }
  }
  return { format: "obj", primitives, materials, issues };
}

// --------------------------------- STL -------------------------------------

export function parseStl(bytes: Uint8Array, label = "stl"): RawScene {
  if (bytes.byteLength >= 84) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(80, true);
    if (count > 0 && 84 + count * 50 === bytes.byteLength) {
      const positions = new Float32Array(count * 9);
      const normals = new Float32Array(count * 9);
      for (let t = 0; t < count; t++) {
        const off = 84 + t * 50;
        let nx = view.getFloat32(off, true), ny = view.getFloat32(off + 4, true), nz = view.getFloat32(off + 8, true);
        const nl = Math.hypot(nx, ny, nz);
        if (nl < 1e-6) {
          // Recompute missing facet normal from the vertices.
          const ax = view.getFloat32(off + 12, true), ay = view.getFloat32(off + 16, true), az = view.getFloat32(off + 20, true);
          const bx = view.getFloat32(off + 24, true), by = view.getFloat32(off + 28, true), bz = view.getFloat32(off + 32, true);
          const cx = view.getFloat32(off + 36, true), cy = view.getFloat32(off + 40, true), cz = view.getFloat32(off + 44, true);
          const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
          nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
          const l = Math.hypot(nx, ny, nz);
          if (l > 1e-12) { nx /= l; ny /= l; nz /= l; } else { nx = 0; ny = 1; nz = 0; }
        } else {
          nx /= nl; ny /= nl; nz /= nl;
        }
        for (let k = 0; k < 3; k++) {
          const v = t * 9 + k * 3;
          positions[v] = view.getFloat32(off + 12 + k * 12, true);
          positions[v + 1] = view.getFloat32(off + 16 + k * 12, true);
          positions[v + 2] = view.getFloat32(off + 20 + k * 12, true);
          normals[v] = nx; normals[v + 1] = ny; normals[v + 2] = nz;
        }
      }
      const indices = new Uint32Array(count * 3);
      for (let i = 0; i < indices.length; i++) indices[i] = i;
      const name = new TextDecoder().decode(bytes.subarray(0, 80)).replace(/\0/g, "").trim() || undefined;
      const prim: RawPrimitive = { name: "stl_mesh", positions, normals, indices };
      return { format: "stl", ...(name ? { name } : {}), primitives: [prim], materials: [], issues: [] };
    }
  }
  // ASCII STL fallback.
  const text = new TextDecoder().decode(bytes);
  if (!/^\s*solid\b/i.test(text)) throw new Error(`${label}: not a valid binary or ASCII STL`);
  const pos: number[] = [];
  const nrm: number[] = [];
  let facetN: [number, number, number] | null = null;
  let triVerts: number[] = [];
  let solidName: string | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const p = line.split(/\s+/);
    if (p[0].toLowerCase() === "solid" && p.length > 1) solidName = p.slice(1).join(" ");
    else if (p[0].toLowerCase() === "facet" && p[1]?.toLowerCase() === "normal") facetN = [Number(p[2]), Number(p[3]), Number(p[4])];
    else if (p[0].toLowerCase() === "vertex") triVerts.push(Number(p[1]), Number(p[2]), Number(p[3]));
    else if (p[0].toLowerCase() === "endfacet") {
      if (!facetN || triVerts.length !== 9) throw new Error(`${label}: malformed ASCII STL facet`);
      let [nx, ny, nz] = facetN;
      let nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-6 || !Number.isFinite(nl)) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = triVerts;
        const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
        nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
        nl = Math.hypot(nx, ny, nz) || 1;
      }
      for (let k = 0; k < 3; k++) { pos.push(triVerts[k * 3], triVerts[k * 3 + 1], triVerts[k * 3 + 2]); nrm.push(nx / nl, ny / nl, nz / nl); }
      facetN = null;
      triVerts = [];
    }
  }
  const count = pos.length / 9;
  if (count === 0) throw new Error(`${label}: STL contains no triangles`);
  const indices = new Uint32Array(count * 3);
  for (let i = 0; i < indices.length; i++) indices[i] = i;
  const prim: RawPrimitive = { name: "stl_mesh", positions: new Float32Array(pos), normals: new Float32Array(nrm), indices };
  return { format: "stl", ...(solidName ? { name: solidName } : {}), primitives: [prim], materials: [], issues: [] };
}

// --------------------------------- PLY -------------------------------------

const PLY_SIZE: Record<string, number> = {
  char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2,
  int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8,
};

export function parsePly(bytes: Uint8Array, label = "ply"): RawScene {
  const headText = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(bytes.byteLength, 16384)));
  const markerIdx = headText.indexOf("end_header");
  if (markerIdx < 0) throw new Error(`${label}: missing end_header`);
  let dataStart = markerIdx + "end_header".length;
  while (dataStart < bytes.byteLength && (bytes[dataStart] === 13 || bytes[dataStart] === 10)) dataStart++;
  const lines = headText.slice(0, markerIdx).split(/\r?\n/).map((s) => s.trim());
  if (lines[0] !== "ply") throw new Error(`${label}: not a PLY file`);
  let format = "";
  interface PlyProp { name: string; type: string; list?: { countType: string; itemType: string } }
  interface PlyElem { name: string; count: number; props: PlyProp[] }
  const elements: PlyElem[] = [];
  for (const line of lines.slice(1)) {
    if (!line || line.startsWith("comment") || line.startsWith("obj_info")) continue;
    const p = line.split(/\s+/);
    if (p[0] === "format") format = p[1];
    else if (p[0] === "element") elements.push({ name: p[1], count: Number(p[2]), props: [] });
    else if (p[0] === "property" && elements.length > 0) {
      const el = elements[elements.length - 1];
      if (p[1] === "list") el.props.push({ name: p[4], type: "list", list: { countType: p[2], itemType: p[3] } });
      else el.props.push({ name: p[2], type: p[1] });
    }
  }
  if (format !== "binary_little_endian" && format !== "ascii") throw new Error(`${label}: unsupported PLY format "${format}"`);

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = dataStart;
  let tokens: string[] = [];
  let ti = 0;
  if (format === "ascii") tokens = new TextDecoder().decode(bytes.subarray(dataStart)).split(/\s+/).filter((t) => t.length > 0);

  const readScalar = (type: string): number => {
    if (format === "ascii") return Number(tokens[ti++]);
    const o = off;
    off += PLY_SIZE[type];
    switch (type) {
      case "char": case "int8": return view.getInt8(o);
      case "uchar": case "uint8": return view.getUint8(o);
      case "short": case "int16": return view.getInt16(o, true);
      case "ushort": case "uint16": return view.getUint16(o, true);
      case "int": case "int32": return view.getInt32(o, true);
      case "uint": case "uint32": return view.getUint32(o, true);
      case "float": case "float32": return view.getFloat32(o, true);
      case "double": case "float64": return view.getFloat64(o, true);
      default: throw new Error(`${label}: unsupported PLY property type "${type}"`);
    }
  };

  let positions: number[] | null = null;
  let normals: number[] | null = null;
  let colors: number[] | null = null;
  let indices: number[] = [];
  let vertexCount = 0;

  for (const el of elements) {
    if (el.name === "vertex") {
      vertexCount = el.count;
      positions = new Array(el.count * 3);
      const hasN = el.props.some((p) => p.name === "nx") && el.props.some((p) => p.name === "ny") && el.props.some((p) => p.name === "nz");
      normals = hasN ? new Array(el.count * 3) : null;
      const hasC = ["red", "green", "blue"].every((n) => el.props.some((p) => p.name === n));
      colors = hasC ? new Array(el.count * 4).fill(255) : null;
      for (let i = 0; i < el.count; i++) {
        for (const prop of el.props) {
          const v = readScalar(prop.type);
          const o3 = i * 3;
          if (prop.name === "x") positions[o3] = v;
          else if (prop.name === "y") positions[o3 + 1] = v;
          else if (prop.name === "z") positions[o3 + 2] = v;
          else if (prop.name === "nx" && normals) normals[o3] = v;
          else if (prop.name === "ny" && normals) normals[o3 + 1] = v;
          else if (prop.name === "nz" && normals) normals[o3 + 2] = v;
          else if (prop.name === "red" && colors) colors[i * 4] = v;
          else if (prop.name === "green" && colors) colors[i * 4 + 1] = v;
          else if (prop.name === "blue" && colors) colors[i * 4 + 2] = v;
          else if (prop.name === "alpha" && colors) colors[i * 4 + 3] = v;
        }
      }
    } else if (el.name === "face") {
      for (let i = 0; i < el.count; i++) {
        for (const prop of el.props) {
          if (prop.type === "list" && prop.list) {
            const n = readScalar(prop.list.countType);
            const f: number[] = [];
            for (let k = 0; k < n; k++) f.push(readScalar(prop.list.itemType));
            for (let k = 1; k + 1 < f.length; k++) indices.push(f[0], f[k], f[k + 1]);
          } else {
            readScalar(prop.type);
          }
        }
      }
    } else {
      for (let i = 0; i < el.count; i++) {
        for (const prop of el.props) {
          if (prop.type === "list" && prop.list) {
            const n = readScalar(prop.list.countType);
            for (let k = 0; k < n; k++) readScalar(prop.list.itemType);
          } else readScalar(prop.type);
        }
      }
    }
  }
  if (!positions) throw new Error(`${label}: PLY has no vertex element`);
  const prim: RawPrimitive = {
    name: "ply_mesh",
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
  };
  if (normals) prim.normals = new Float32Array(normals);
  void colors;
  void vertexCount;
  return { format: "ply", primitives: [prim], materials: [], issues: [] };
}

/** Load any supported asset file into the common RawScene representation. */
export function loadRawScene(filePath: string): LoadedScene {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) throw new Error(`File not found: ${filePath}`);
  const bytes = new Uint8Array(fs.readFileSync(resolved));
  const ext = path.extname(resolved).toLowerCase();
  if (ext === ".glb") {
    const { json, bin } = readGlb(bytes);
    return { raw: parseGltfDocument(json, bin, "glb"), bytes, gltf: { doc: json, bin } };
  }
  if (ext === ".gltf") {
    const doc = JSON.parse(new TextDecoder().decode(bytes));
    const uri = doc?.buffers?.[0]?.uri;
    let bin = new Uint8Array(0);
    if (typeof uri === "string" && uri.length > 0) {
      if (uri.startsWith("data:")) {
        const comma = uri.indexOf(",");
        bin = new Uint8Array(Buffer.from(uri.slice(comma + 1), "base64"));
      } else {
        const binPath = path.resolve(path.dirname(resolved), decodeURIComponent(uri));
        if (!fs.existsSync(binPath)) throw new Error(`glTF buffer not found: ${uri}`);
        bin = new Uint8Array(fs.readFileSync(binPath));
      }
    }
    return { raw: parseGltfDocument(doc, bin, "gltf"), bytes, gltf: { doc, bin } };
  }
  if (ext === ".obj") return { raw: parseObj(new TextDecoder().decode(bytes), path.dirname(resolved)), bytes };
  if (ext === ".stl") return { raw: parseStl(bytes, path.basename(resolved)), bytes };
  if (ext === ".ply") return { raw: parsePly(bytes, path.basename(resolved)), bytes };
  throw new Error(`Unsupported format "${ext || "(none)"}" (supported: .glb .gltf .obj .stl .ply)`);
}

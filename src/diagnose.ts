// Diagnostics: structural validation, hygiene checks, coded gremlins with fix
// hints, file inspection for .glb/.gltf/.obj/.stl/.ply, reports and diffs.

import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import type { AssetStats, CompiledAsset, CompiledPart, ResolvedBudget } from "./core.ts";
import { rigSummary } from "./core.ts";
import { mat4Identity, resolveMaterialSpec } from "./core.ts";
import { smoothNormals } from "./geometry.ts";
import { renderAscii } from "./render.ts";
import {
  type FormatName,
  type RawMaterial,
  type RawPrimitive,
  type RawRigInfo,
  type RawScene,
  loadRawScene,
  readGlb,
  readGltfAccessor,
  textureSummary,
} from "./formats.ts";
import { pngInfo } from "./maps.ts";

export interface CheckResult {
  id: string;
  ok: boolean;
  detail: string;
}

const COMPONENT_BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

/** Validate glTF JSON + BIN buffer (shared by .glb and .gltf). */
export function validateGltfStructure(doc: any, bin: Uint8Array): string[] {
  const errors: string[] = [];
  if (!doc || typeof doc !== "object") return ["document is not a JSON object"];
  if (!doc.asset || doc.asset.version !== "2.0") errors.push("asset.version must be 2.0");
  if (!Array.isArray(doc.buffers) || doc.buffers.length !== 1) errors.push("expected exactly one buffer");
  else if (doc.buffers[0].byteLength !== bin.byteLength) {
    errors.push(`buffer byteLength ${doc.buffers[0].byteLength} != BIN chunk ${bin.byteLength}`);
  }
  if (!Array.isArray(doc.bufferViews)) return [...errors, "missing bufferViews"];

  doc.bufferViews?.forEach((bv: any, i: number) => {
    if (bv.buffer !== 0) errors.push(`bufferView[${i}]: buffer must be 0`);
    if (bv.byteOffset % 4 !== 0) errors.push(`bufferView[${i}]: byteOffset ${bv.byteOffset} not 4-byte aligned`);
    if (bv.byteOffset + bv.byteLength > bin.byteLength) errors.push(`bufferView[${i}]: out of BIN bounds`);
  });

  (doc.accessors ?? []).forEach((acc: any, i: number) => {
    const bv = doc.bufferViews?.[acc.bufferView];
    if (!bv) {
      errors.push(`accessor[${i}]: bad bufferView ${acc.bufferView}`);
      return;
    }
    const comp = COMPONENT_BYTES[acc.componentType];
    const ncomp = TYPE_COMPONENTS[acc.type];
    if (!comp) errors.push(`accessor[${i}]: unsupported componentType ${acc.componentType}`);
    if (!ncomp) errors.push(`accessor[${i}]: unsupported type ${acc.type}`);
    if (comp && ncomp) {
      const needed = acc.count * comp * ncomp;
      if (needed > bv.byteLength) errors.push(`accessor[${i}]: needs ${needed} bytes, view has ${bv.byteLength}`);
    }
    if (acc.min && acc.max && acc.min.some((v: number, k: number) => !(v <= acc.max[k]))) {
      errors.push(`accessor[${i}]: min exceeds max`);
    }
  });

  (doc.meshes ?? []).forEach((mesh: any, mi: number) => {
    if (!mesh.primitives || mesh.primitives.length === 0) errors.push(`mesh[${mi}]: no primitives`);
    (mesh.primitives ?? []).forEach((prim: any, pi: number) => {
      const where = `mesh[${mi}].primitive[${pi}]`;
      const posAcc = prim.attributes?.POSITION;
      if (posAcc === undefined || !doc.accessors?.[posAcc]) {
        errors.push(`${where}: missing POSITION accessor`);
        return;
      }
      const pos = doc.accessors[posAcc];
      if (pos.type !== "VEC3" || pos.componentType !== 5126) errors.push(`${where}: POSITION must be float VEC3`);
      if (!pos.min || !pos.max) errors.push(`${where}: POSITION accessor requires min/max`);
      const nrmIdx = prim.attributes?.NORMAL;
      if (nrmIdx !== undefined) {
        const nrm = doc.accessors?.[nrmIdx];
        if (!nrm || nrm.count !== pos.count || nrm.type !== "VEC3") errors.push(`${where}: NORMAL mismatch`);
      }
      const uvIdx = prim.attributes?.TEXCOORD_0;
      if (uvIdx !== undefined) {
        const uv = doc.accessors?.[uvIdx];
        if (!uv || uv.count !== pos.count || uv.type !== "VEC2" || uv.componentType !== 5126) {
          errors.push(`${where}: TEXCOORD_0 must be float VEC2 matching POSITION count`);
        }
      }
      const tanIdx = prim.attributes?.TANGENT;
      if (tanIdx !== undefined) {
        const tan = doc.accessors?.[tanIdx];
        if (!tan || tan.count !== pos.count || tan.type !== "VEC4" || tan.componentType !== 5126) {
          errors.push(`${where}: TANGENT must be float VEC4 matching POSITION count`);
        }
      }
      const jntIdx = prim.attributes?.JOINTS_0;
      const wgtIdx = prim.attributes?.WEIGHTS_0;
      if ((jntIdx !== undefined) !== (wgtIdx !== undefined)) {
        errors.push(`${where}: JOINTS_0 and WEIGHTS_0 must be paired`);
      }
      if (jntIdx !== undefined) {
        const jnt = doc.accessors?.[jntIdx];
        if (
          !jnt || jnt.count !== pos.count || jnt.type !== "VEC4" ||
          (jnt.componentType !== 5121 && jnt.componentType !== 5123)
        ) {
          errors.push(`${where}: JOINTS_0 must be unsigned byte/short VEC4 matching POSITION count`);
        }
      }
      if (wgtIdx !== undefined) {
        const wgt = doc.accessors?.[wgtIdx];
        if (!wgt || wgt.count !== pos.count || wgt.type !== "VEC4" || wgt.componentType !== 5126) {
          errors.push(`${where}: WEIGHTS_0 must be float VEC4 matching POSITION count`);
        }
      }
      for (const key of Object.keys(prim.attributes ?? {})) {
        if (/^(JOINTS|WEIGHTS)_[1-9]\d*$/.test(key)) {
          errors.push(`${where}: ${key} exceeds 4 skin influences (only JOINTS_0/WEIGHTS_0 allowed)`);
        }
      }
      if (prim.material === undefined || !doc.materials?.[prim.material]) errors.push(`${where}: bad material`);
      if (prim.mode !== undefined && prim.mode !== 4) errors.push(`${where}: mode must be 4 (triangles)`);
      const idxAcc = doc.accessors?.[prim.indices];
      if (prim.indices !== undefined && !idxAcc) {
        errors.push(`${where}: missing indices accessor`);
        return;
      }
      if (idxAcc) {
        if (idxAcc.type !== "SCALAR" || (idxAcc.componentType !== 5123 && idxAcc.componentType !== 5125)) {
          errors.push(`${where}: indices must be u16/u32 SCALAR`);
          return;
        }
        if (idxAcc.count % 3 !== 0) errors.push(`${where}: index count ${idxAcc.count} not multiple of 3`);
        const bv = doc.bufferViews?.[idxAcc.bufferView];
        if (bv) {
          const view = new DataView(bin.buffer, bin.byteOffset + bv.byteOffset, bv.byteLength);
          let maxIdx = -1;
          for (let k = 0; k < idxAcc.count; k++) {
            const v = idxAcc.componentType === 5123 ? view.getUint16(k * 2, true) : view.getUint32(k * 4, true);
            if (v > maxIdx) maxIdx = v;
          }
          if (maxIdx >= pos.count) errors.push(`${where}: index ${maxIdx} >= vertex count ${pos.count}`);
        }
      }
    });
  });

  (doc.materials ?? []).forEach((m: any, i: number) => {
    const pbr = m.pbrMetallicRoughness;
    if (!pbr || !Array.isArray(pbr.baseColorFactor) || pbr.baseColorFactor.length !== 4) {
      errors.push(`material[${i}]: missing baseColorFactor RGBA`);
    }
    const refs: Array<[string, any]> = [
      ["baseColorTexture", pbr?.baseColorTexture],
      ["metallicRoughnessTexture", pbr?.metallicRoughnessTexture],
      ["normalTexture", m.normalTexture],
      ["occlusionTexture", m.occlusionTexture],
      ["emissiveTexture", m.emissiveTexture],
    ];
    for (const [label, ref] of refs) {
      if (ref === undefined) continue;
      const tex = doc.textures?.[ref?.index];
      if (!tex) {
        errors.push(`material[${i}]: bad ${label} index ${ref?.index}`);
        continue;
      }
      if (tex.source === undefined || !doc.images?.[tex.source]) {
        errors.push(`material[${i}]: ${label} texture ${ref.index} has bad image`);
        continue;
      }
      const img = doc.images[tex.source];
      const bv = doc.bufferViews?.[img.bufferView];
      if (img.bufferView === undefined || !bv) {
        errors.push(`material[${i}]: image ${tex.source} has bad bufferView`);
        continue;
      }
      if (img.mimeType !== "image/png") errors.push(`material[${i}]: ${label} image mimeType must be image/png`);
      const off = bv.byteOffset ?? 0;
      const png = pngInfo(bin.subarray(off, off + Math.min(bv.byteLength, 64)));
      if (!png.valid || png.width === 0 || png.height === 0) {
        errors.push(`material[${i}]: ${label} image is not a valid PNG`);
      }
      if (label === "normalTexture" && ref.scale !== undefined && !(typeof ref.scale === "number" && ref.scale >= 0)) {
        errors.push(`material[${i}]: normalTexture.scale must be >= 0`);
      }
    }
  });

  if (!doc.scenes?.[0] || !Array.isArray(doc.scenes[0].nodes) || doc.scenes[0].nodes.length === 0) errors.push("scene 0 has no root nodes");
  const seen = new Set<number>();
  const visit = (ni: number): void => {
    if (seen.has(ni)) {
      errors.push(`node[${ni}]: referenced more than once`);
      return;
    }
    seen.add(ni);
    const node = doc.nodes?.[ni];
    if (!node) {
      errors.push(`node[${ni}]: out of range`);
      return;
    }
    if (node.mesh !== undefined && !doc.meshes?.[node.mesh]) errors.push(`node[${ni}]: bad mesh ${node.mesh}`);
    if (node.camera !== undefined && !doc.cameras?.[node.camera]) errors.push(`node[${ni}]: bad camera ${node.camera}`);
    for (const c of node.children ?? []) visit(c);
  };
  for (const r of doc.scenes?.[0]?.nodes ?? []) visit(r);
  if (seen.size !== (doc.nodes ?? []).length) errors.push(`node graph: ${(doc.nodes ?? []).length - seen.size} unreachable node(s)`);

  // Skins: joints, inverse bind matrices, optional skeleton.
  const skins = doc.skins;
  if (skins !== undefined) {
    if (!Array.isArray(skins)) errors.push("skin: skins must be an array");
    else {
      skins.forEach((skin: any, si: number) => {
        if (!skin || typeof skin !== "object") {
          errors.push(`skin[${si}]: must be an object`);
          return;
        }
        if (!Array.isArray(skin.joints) || skin.joints.length === 0) {
          errors.push(`skin[${si}]: joints must be a non-empty array`);
        } else {
          const jointSet = new Set<number>();
          for (const j of skin.joints) {
            if (!Number.isInteger(j) || !doc.nodes?.[j]) errors.push(`skin[${si}]: bad joint node ${j}`);
            else if (jointSet.has(j)) errors.push(`skin[${si}]: duplicate joint node ${j}`);
            else jointSet.add(j);
          }
        }
        if (skin.inverseBindMatrices === undefined) {
          errors.push(`skin[${si}]: missing inverseBindMatrices`);
        } else {
          const acc = doc.accessors?.[skin.inverseBindMatrices];
          if (!acc || acc.type !== "MAT4" || acc.componentType !== 5126) {
            errors.push(`skin[${si}]: inverseBindMatrices must be float MAT4`);
          } else if (Array.isArray(skin.joints) && acc.count !== skin.joints.length) {
            errors.push(`skin[${si}]: inverseBindMatrices count ${acc.count} != joints ${skin.joints.length}`);
          }
        }
        if (skin.skeleton !== undefined) {
          if (!Number.isInteger(skin.skeleton) || !doc.nodes?.[skin.skeleton]) {
            errors.push(`skin[${si}]: bad skeleton node ${skin.skeleton}`);
          } else if (Array.isArray(skin.joints) && !skin.joints.includes(skin.skeleton)) {
            errors.push(`skin[${si}]: skeleton node must be one of joints`);
          }
        }
      });
    }
  }

  // Nodes referencing skins + numeric JOINTS_0 / WEIGHTS_0 checks.
  (doc.nodes ?? []).forEach((node: any, ni: number) => {
    if (node.skin === undefined) return;
    const skin = Array.isArray(skins) ? skins[node.skin] : undefined;
    if (!skin) {
      errors.push(`node[${ni}]: bad skin ${node.skin}`);
      return;
    }
    if (node.mesh === undefined) {
      errors.push(`node[${ni}]: skin without mesh`);
      return;
    }
    const mesh = doc.meshes?.[node.mesh];
    if (!mesh) return;
    const joints = Array.isArray(skin.joints) ? skin.joints : [];
    (mesh.primitives ?? []).forEach((prim: any, pi: number) => {
      const attrs = prim.attributes ?? {};
      if (attrs.JOINTS_0 === undefined || attrs.WEIGHTS_0 === undefined) {
        errors.push(`node[${ni}]: skinned mesh missing JOINTS_0 or WEIGHTS_0`);
        return;
      }
      const posAcc = doc.accessors?.[attrs.POSITION];
      if (!posAcc) return;
      const jVals = readGltfAccessor(doc, bin, attrs.JOINTS_0);
      const wVals = readGltfAccessor(doc, bin, attrs.WEIGHTS_0);
      if (!jVals || !wVals || jVals.length !== posAcc.count * 4 || wVals.length !== posAcc.count * 4) return;
      let badJoint = 0;
      let badWeight = 0;
      let sumErrors = 0;
      for (let v = 0; v < posAcc.count; v++) {
        let sum = 0;
        let localBad = false;
        for (let k = 0; k < 4; k++) {
          const j = jVals[v * 4 + k];
          const w = wVals[v * 4 + k];
          if (!Number.isInteger(j) || j < 0 || j >= joints.length) badJoint++;
          if (!Number.isFinite(w) || w < 0) {
            badWeight++;
            localBad = true;
          } else sum += w;
        }
        if (localBad || !Number.isFinite(sum) || Math.abs(sum - 1) > 1e-3) sumErrors++;
      }
      if (badJoint > 0) errors.push(`node[${ni}]: JOINTS_0 has ${badJoint} out-of-range joint index(es)`);
      if (badWeight > 0) errors.push(`node[${ni}]: WEIGHTS_0 has ${badWeight} invalid weight(s)`);
      if (sumErrors > 0) errors.push(`node[${ni}]: WEIGHTS_0 has ${sumErrors} vertex weight sum error(s)`);
    });
  });
  return errors;
}

/** Validate a GLB container + document. */
export function validateGlbStructure(glb: Uint8Array): { ok: boolean; errors: string[] } {
  let parsed: ReturnType<typeof readGlb>;
  try {
    parsed = readGlb(glb);
  } catch (err) {
    return { ok: false, errors: [`container: ${(err as Error).message}`] };
  }
  const errors: string[] = [];
  if (parsed.version !== 2) errors.push(`container: version ${parsed.version} != 2`);
  errors.push(...validateGltfStructure(parsed.json, parsed.bin));
  return { ok: errors.length === 0, errors };
}

/** Run all checks on a compiled asset plus its built GLB. */
export function runChecks(asset: CompiledAsset, glb: Uint8Array): CheckResult[] {
  const results: CheckResult[] = [];

  // 1. Geometry hygiene
  let badNormals = 0;
  let zeroArea = 0;
  let triTotal = 0;
  let badUvs = 0;
  let badTangents = 0;
  for (const p of asset.parts) {
    const { positions, normals, indices, uv, tangents } = p.geometry;
    const vCount = positions.length / 3;
    for (let i = 0; i < normals.length; i += 3) {
      const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
      if (Math.abs(l - 1) > 0.01) badNormals++;
    }
    if (uv) {
      if (uv.length !== vCount * 2) badUvs++;
      for (let i = 0; i < uv.length; i++) if (!Number.isFinite(uv[i])) badUvs++;
    }
    if (tangents) {
      if (tangents.length !== vCount * 4) badTangents++;
      for (let i = 0; i + 3 < tangents.length; i += 4) {
        const tx = tangents[i], ty = tangents[i + 1], tz = tangents[i + 2], tw = tangents[i + 3];
        if (!Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(tz) || !Number.isFinite(tw)) badTangents++;
        else if (Math.abs(Math.hypot(tx, ty, tz) - 1) > 0.01 || Math.abs(Math.abs(tw) - 1) > 1e-3) badTangents++;
      }
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      if (a >= vCount * 3 || b >= vCount * 3 || c >= vCount * 3) {
        zeroArea++;
        continue;
      }
      const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
      const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * nx + ny * ny + nz * nz < 1e-20) zeroArea++;
      triTotal++;
    }
  }
  results.push({
    id: "geometry",
    ok: badNormals === 0 && zeroArea === 0 && badUvs === 0 && badTangents === 0,
    detail:
      badNormals === 0 && zeroArea === 0 && badUvs === 0 && badTangents === 0
        ? `${asset.stats.parts} parts, ${triTotal} triangles, unit normals, no degenerate triangles`
        : `${badNormals} non-unit normal(s), ${zeroArea} degenerate/invalid triangle(s)` +
          (badUvs > 0 ? `, ${badUvs} invalid UV(s)` : "") +
          (badTangents > 0 ? `, ${badTangents} invalid tangent(s)` : ""),
  });

  // 2. Bounds sanity
  const { min, max, size } = asset.bounds;
  const finite = [...min, ...max, ...size].every((v) => Number.isFinite(v));
  const maxDim = Math.max(size[0], size[1], size[2]);
  const boundsOk = finite && size.every((v) => v > 1e-4) && maxDim <= 500 && maxDim >= 0.01;
  results.push({
    id: "bounds",
    ok: boundsOk,
    detail: boundsOk
      ? `size ${size[0].toFixed(2)} x ${size[1].toFixed(2)} x ${size[2].toFixed(2)} ${asset.units}`
      : `invalid bounds: size ${size.map((v) => v.toFixed(3)).join(" x ")}`,
  });

  // 3. Budgets
  results.push({
    id: "triangle-budget",
    ok: asset.stats.triangles <= asset.budget.triangles,
    detail: `${asset.stats.triangles} / ${asset.budget.triangles} triangles`,
  });
  results.push({
    id: "byte-budget",
    ok: glb.byteLength <= asset.budget.bytes,
    detail: `${(glb.byteLength / 1024).toFixed(1)} / ${(asset.budget.bytes / 1024).toFixed(0)} KB GLB`,
  });
  results.push({
    id: "part-budget",
    ok: asset.stats.parts <= asset.budget.parts,
    detail: `${asset.stats.parts} / ${asset.budget.parts} parts`,
  });
  if (asset.budget.maxDimension !== undefined) {
    results.push({
      id: "max-dimension",
      ok: maxDim <= asset.budget.maxDimension,
      detail: `max dimension ${maxDim.toFixed(2)} / ${asset.budget.maxDimension} ${asset.units}`,
    });
  }
  const textureCheck = asset.budget.textureBytes !== undefined || asset.budget.textureCount !== undefined;
  if (textureCheck) {
    const tex = textureSummary(asset);
    const okBytes = asset.budget.textureBytes === undefined || tex.bytes <= asset.budget.textureBytes;
    const okCount = asset.budget.textureCount === undefined || tex.count <= asset.budget.textureCount;
    results.push({
      id: "texture-budget",
      ok: okBytes && okCount,
      detail: `${tex.count} texture(s), ${(tex.bytes / 1024).toFixed(1)} KB` +
        (asset.budget.textureCount !== undefined ? ` / ${asset.budget.textureCount}` : "") +
        (asset.budget.textureBytes !== undefined ? ` / ${(asset.budget.textureBytes / 1024).toFixed(0)} KB` : ""),
    });
  }

  // 4. GLB structure
  const structural = validateGlbStructure(glb);
  results.push({
    id: "glb-structure",
    ok: structural.ok,
    detail: structural.ok
      ? `valid glTF 2.0 binary: ${asset.stats.nodes} nodes, ${asset.stats.parts} meshes, ${asset.stats.materials} materials`
      : structural.errors.slice(0, 3).join("; "),
  });

  // 5. Rig / skinning (only for rig assets so non-rig check lists stay unchanged).
  const rig = rigSummary(asset);
  if (rig) {
    const ok = rig.weightSumErrors === 0 && rig.maxInfluences <= 4 && rig.bones > 0 && structural.ok;
    results.push({
      id: "rig",
      ok,
      detail:
        `${rig.bones} bone(s), ${rig.skinnedParts} skinned part(s), max ${rig.maxInfluences} influence(s), ` +
        `${rig.weightSumErrors} weight sum error(s)` +
        (rig.unusedBones > 0 ? `, ${rig.unusedBones} unused bone(s)` : ""),
    });
  }

  return results;
}

// ---------------------------------------------------------------------------
// Coded gremlins (bugs) with fix hints
// ---------------------------------------------------------------------------

export type Severity = "error" | "warning" | "info";

export interface Gremlin {
  code: string;
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  count: number;
  fix: string;
}

export const GREMLINS: Record<string, { id: string; severity: Severity; title: string; fix: string }> = {
  TF046: { id: "bad-uvs", severity: "error", title: "UV coordinates contain non-finite values or wrong count", fix: "Regenerate geometry or UV helpers; check for NaN in custom UV transforms." },
  TF047: { id: "bad-tangents", severity: "error", title: "Tangent vectors are not unit length or handedness is not +/-1", fix: "Use computeTangents(geometry) or the built-in primitives' UVs." },
  TF048: { id: "texture-budget", severity: "error", title: "Texture budget exceeded", fix: "Lower mapSize, reuse kinds, or raise budget.textureBytes/textureCount." },
  TF001: { id: "non-finite", severity: "error", title: "NaN or Infinity in geometry data", fix: "Remove zero-length normalize()/division; regenerate with geometry helpers." },
  TF002: { id: "empty-geometry", severity: "error", title: "Asset has no triangles", fix: "Add at least one part(...) with non-empty geometry." },
  TF003: { id: "bad-container", severity: "error", title: "GLB container or glTF document is invalid", fix: "Rebuild the asset; the file is truncated or hand-edited." },
  TF010: { id: "non-unit-normal", severity: "error", title: "Normal vectors are not unit length", fix: "Normalize normals (transformGeometry/flatFaces/smoothNormals); avoid non-uniform scale on raw vertices." },
  TF011: { id: "degenerate-triangle", severity: "error", title: "Zero-area triangles found", fix: "Remove repeated/collinear vertices; check bevel sizes, radii and loft sections." },
  TF012: { id: "index-out-of-range", severity: "error", title: "Index references a missing vertex", fix: "Rebuild indices so every index is < vertex count." },
  TF013: { id: "winding-mismatch", severity: "warning", title: "Triangle winding disagrees with vertex normals", fix: "Reverse triangle order or normals so front faces point outward (CCW from outside)." },
  TF014: { id: "bad-accessor", severity: "error", title: "glTF accessor/buffer data is malformed", fix: "Ensure POSITION has min/max and every accessor fits its bufferView/buffer." },
  TF015: { id: "bad-structure", severity: "error", title: "glTF structure or primitives are invalid", fix: "Check bufferView offsets/lengths, accessor types and primitive modes." },
  TF016: { id: "bad-node-graph", severity: "error", title: "Node hierarchy is broken", fix: "Remove dangling child/mesh refs and shared child nodes." },
  TF018: { id: "bad-material", severity: "error", title: "Material definitions are invalid", fix: "Every primitive needs a valid material index; baseColorFactor needs 4 numbers." },
  TF020: { id: "triangle-budget", severity: "error", title: "Triangle budget exceeded", fix: "Lower segment counts, merge tiny parts, or raise budget.triangles." },
  TF021: { id: "byte-budget", severity: "error", title: "GLB byte budget exceeded", fix: "Cut geometry or raise budget.bytes." },
  TF022: { id: "part-budget", severity: "error", title: "Part/draw-call budget exceeded", fix: "Merge static parts with mergeGeometries or raise budget.parts." },
  TF023: { id: "max-dimension", severity: "error", title: "Asset exceeds budget.maxDimension", fix: "Resize parts or raise budget.maxDimension." },
  TF030: { id: "tiny-asset", severity: "warning", title: "Asset is smaller than 1 cm", fix: "Check unit scale; recipes use meters." },
  TF031: { id: "flat-asset", severity: "warning", title: "One dimension is nearly zero", fix: "Check scale on that axis; thicken the geometry if it should be solid." },
  TF032: { id: "huge-asset", severity: "warning", title: "Asset is larger than 500 m", fix: "Check unit scale (meters expected)." },
  TF040: { id: "missing-normals", severity: "warning", title: "Geometry has no NORMAL data", fix: "Export normals or recompute with flatFaces/smoothNormals." },
  TF041: { id: "no-materials", severity: "info", title: "No materials defined", fix: "Assign palette materials in the recipe when the format supports them." },
  TF042: { id: "unused-material", severity: "warning", title: "Material is never referenced", fix: "Remove unused palette entries or assign them to parts." },
  TF043: { id: "alpha-material", severity: "info", title: "Alpha-blended materials present", fix: "Alpha BLEND needs back-to-front sorting in engines; prefer opaque unless transparency is required." },
  TF044: { id: "duplicate-material-name", severity: "warning", title: "Material names are not unique", fix: "Rename materials or use distinct palette keys." },
  TF045: { id: "missing-uvs", severity: "error", title: "Textures referenced but geometry has no TEXCOORD_0", fix: "Generate UVs for textured materials or remove texture references." },
  TF070: { id: "bad-rig", severity: "error", title: "Rig or bone hierarchy is invalid", fix: "Give every bone a unique name, valid parent (no cycles) and finite pos/rot vectors." },
  TF071: { id: "missing-rig", severity: "error", title: "Part requests skinning without a rig", fix: "Add rig: { bones: [...] } or remove opts.skin from the part." },
  TF072: { id: "bad-skin", severity: "error", title: "glTF skin definition is malformed", fix: "Check skins[].joints, inverseBindMatrices (float MAT4, count == joints.length) and node.skin." },
  TF073: { id: "bad-joints", severity: "error", title: "JOINTS_0 accessor or joint index is invalid", fix: "Export JOINTS_0 as unsigned byte/short VEC4 with indices below skin.joints.length." },
  TF074: { id: "bad-weights", severity: "error", title: "WEIGHTS_0 weights are invalid or not normalized", fix: "Normalize per-vertex weights to sum 1, keep 4 non-negative floats and drop zero influences." },
  TF075: { id: "too-many-influences", severity: "warning", title: "More than 4 skin influences are present", fix: "Limit skinning to the top 4 influences per vertex (JOINTS_0/WEIGHTS_0 only)." },
  TF076: { id: "unused-bone", severity: "warning", title: "Rig bone is not used by any skin weight", fix: "Skin geometry to the bone or remove the unused bone from the rig." },
  TF077: { id: "bad-anchor", severity: "error", title: "Anchor/socket node is malformed", fix: "Give every anchor a unique non-empty name and valid transform." },
  TF078: { id: "skinned-mesh-missing-weights", severity: "error", title: "Skinned mesh is missing JOINTS_0/WEIGHTS_0", fix: "Skin the part with opts.skin or remove node.skin from the mesh node." },
  TF079: { id: "bad-rig-pose", severity: "error", title: "Rig preview pose override is invalid", fix: "Use rig.pose { boneName: [rx, ry, rz] } with finite Euler radians for existing bones." },
};

export function makeGremlin(code: string, detail: string, count = 1): Gremlin {
  const c = GREMLINS[code];
  if (!c) return { code, id: "unknown", severity: "warning", title: "Unknown issue", detail, count, fix: "Inspect the asset manually." };
  return { code, id: c.id, severity: c.severity, title: c.title, detail, count, fix: c.fix };
}

export function summarizeGremlins(gremlins: Gremlin[]): { errors: number; warnings: number; infos: number } {
  let errors = 0, warnings = 0, infos = 0;
  for (const g of gremlins) {
    if (g.severity === "error") errors++;
    else if (g.severity === "warning") warnings++;
    else infos++;
  }
  return { errors, warnings, infos };
}

// ---------------------------------------------------------------------------
// Geometry analysis over RawPrimitive[] (world-space triangle soup)
// ---------------------------------------------------------------------------

export interface GeometryAnalysis {
  vertices: number;
  triangles: number;
  nonFinite: number;
  nonUnitNormals: number;
  missingNormals: number;
  nonFiniteUvs: number;
  missingUvs: number;
  badTangents: number;
  degenerate: number;
  badIndices: number;
  windingMismatch: number;
  bounds: { min: [number, number, number]; max: [number, number, number]; size: [number, number, number]; center: [number, number, number] } | null;
}

export function analyzePrimitives(prims: RawPrimitive[]): GeometryAnalysis {
  let vertices = 0, triangles = 0, nonFinite = 0, nonUnitNormals = 0, missingNormals = 0;
  let nonFiniteUvs = 0, missingUvs = 0, badTangents = 0;
  let degenerate = 0, badIndices = 0, windingMismatch = 0;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let anyPoint = false;

  for (const prim of prims) {
    const P = prim.positions, N = prim.normals, idx = prim.indices;
    const vc = P.length / 3;
    vertices += vc;
    triangles += idx.length / 3;
    let allFinite = true;
    for (let i = 0; i < vc; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        nonFinite++;
        allFinite = false;
        continue;
      }
      anyPoint = true;
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;
    }
    if (!N) missingNormals += vc;
    else {
      if (N.length !== P.length) missingNormals += vc;
      for (let i = 0; i < N.length; i += 3) {
        const nx = N[i], ny = N[i + 1], nz = N[i + 2];
        if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) {
          nonFinite++;
          continue;
        }
        const l = Math.hypot(nx, ny, nz);
        if (Math.abs(l - 1) > 0.01) nonUnitNormals++;
      }
    }
    if (prim.uvs) {
      if (prim.uvs.length !== vc * 2) {
        for (let i = 0; i < prim.uvs.length; i++) if (!Number.isFinite(prim.uvs[i])) nonFiniteUvs++;
      } else {
        for (let i = 0; i < prim.uvs.length; i++) if (!Number.isFinite(prim.uvs[i])) nonFiniteUvs++;
      }
    } else {
      missingUvs += vc;
    }
    if (prim.tangents) {
      if (prim.tangents.length !== vc * 4) badTangents++;
      else {
        for (let i = 0; i + 3 < prim.tangents.length; i += 4) {
          const tx = prim.tangents[i], ty = prim.tangents[i + 1], tz = prim.tangents[i + 2], tw = prim.tangents[i + 3];
          if (!Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(tz) || !Number.isFinite(tw)) badTangents++;
          else if (Math.abs(Math.hypot(tx, ty, tz) - 1) > 0.01 || Math.abs(Math.abs(tw) - 1) > 1e-3) badTangents++;
        }
      }
    }
    for (let t = 0; t < idx.length; t += 3) {
      const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
      if (i0 >= vc || i1 >= vc || i2 >= vc) {
        badIndices++;
        continue;
      }
      if (!allFinite) continue;
      const a = i0 * 3, b = i1 * 3, c = i2 * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      const fl = Math.hypot(fx, fy, fz);
      if (fl < 1e-10) {
        degenerate++;
        continue;
      }
      if (N && N.length === P.length) {
        // A flipped triangle disagrees with all three vertex normals; one agreeing
        // normal means a sharp corner averaged into a smooth normal, not bad winding.
        const inv = 1 / fl;
        const fnx = fx * inv, fny = fy * inv, fnz = fz * inv;
        const d0 = fnx * N[a] + fny * N[a + 1] + fnz * N[a + 2];
        const d1 = fnx * N[b] + fny * N[b + 1] + fnz * N[b + 2];
        const d2 = fnx * N[c] + fny * N[c + 1] + fnz * N[c + 2];
        if (d0 < -0.15 && d1 < -0.15 && d2 < -0.15) windingMismatch++;
      }
    }
  }
  let bounds: GeometryAnalysis["bounds"] = null;
  if (anyPoint) {
    const size: [number, number, number] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    const center: [number, number, number] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    bounds = { min, max, size, center };
  }
  return { vertices, triangles, nonFinite, nonUnitNormals, missingNormals, nonFiniteUvs, missingUvs, badTangents, degenerate, badIndices, windingMismatch, bounds };
}

// ---------------------------------------------------------------------------
// Diagnose a RawScene -> analysis + checks + gremlins
// ---------------------------------------------------------------------------

export interface RawDiagnosis {
  analysis: GeometryAnalysis;
  checks: CheckResult[];
  gremlins: Gremlin[];
}

function joinDetails(items: string[], max = 2): string {
  const uniq = [...new Set(items)];
  return uniq.slice(0, max).join("; ") + (uniq.length > max ? `; +${uniq.length - max} more` : "");
}

function classifyStructureError(e: string): string {
  if (e.startsWith("container:") || e.startsWith("asset.") || e.startsWith("buffer") || e.startsWith("expected exactly") || e.startsWith("missing bufferViews")) return "TF003";
  if (e.includes("skinned mesh missing JOINTS_0 or WEIGHTS_0")) return "TF078";
  if (/JOINTS_[1-9]\d*/.test(e) || /WEIGHTS_[1-9]\d*/.test(e)) return "TF075";
  if (e.includes("JOINTS_0") || e.startsWith("JOINTS_")) return "TF073";
  if (e.includes("WEIGHTS_0") || e.startsWith("WEIGHTS_")) return "TF074";
  if (e.startsWith("skin") || e.startsWith("skin[") || e.includes("skin")) return "TF072";
  if (e.startsWith("anchor")) return "TF077";
  if (e.startsWith("rig.pose")) return "TF079";
  if (e.startsWith("rig")) return "TF070";
  if (e.startsWith("node") || e.startsWith("scene")) return "TF016";
  if (e.startsWith("material")) return "TF018";
  if (/min\/max|min exceeds|missing POSITION|POSITION must|NORMAL mismatch|indices must|index count|index \d+ >=/.test(e)) return "TF014";
  return "TF015";
}

export function diagnoseRaw(raw: RawScene, structureErrors: string[] = []): RawDiagnosis {
  const analysis = analyzePrimitives(raw.primitives);
  const gremlins: Gremlin[] = [];
  const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

  // Parser issues (OBJ/STL/PLY) grouped by code.
  const issueGroups = new Map<string, string[]>();
  for (const issue of raw.issues) {
    const list = issueGroups.get(issue.code) ?? [];
    list.push(issue.detail);
    issueGroups.set(issue.code, list);
  }
  for (const [code, details] of issueGroups) {
    gremlins.push(makeGremlin(code, joinDetails(details), details.length));
  }
  // Structural errors from glTF validation, grouped by mapped code.
  const structGroups = new Map<string, string[]>();
  for (const e of structureErrors) {
    const code = classifyStructureError(e);
    const list = structGroups.get(code) ?? [];
    list.push(e);
    structGroups.set(code, list);
  }
  for (const [code, details] of structGroups) {
    gremlins.push(makeGremlin(code, joinDetails(details, 3), details.length));
  }

  if (analysis.nonFinite > 0) gremlins.push(makeGremlin("TF001", `${analysis.nonFinite} non-finite position/normal component(s)`, analysis.nonFinite));
  if (analysis.triangles === 0 || analysis.vertices === 0) gremlins.push(makeGremlin("TF002", "0 triangles", 0));
  if (analysis.nonUnitNormals > 0) gremlins.push(makeGremlin("TF010", `${fmt(analysis.nonUnitNormals)} normal(s) not unit length`, analysis.nonUnitNormals));
  if (analysis.degenerate > 0) gremlins.push(makeGremlin("TF011", `${fmt(analysis.degenerate)} zero-area triangle(s)`, analysis.degenerate));
  if (analysis.badIndices > 0) gremlins.push(makeGremlin("TF012", `${fmt(analysis.badIndices)} triangle(s) with out-of-range indices`, analysis.badIndices));
  if (analysis.windingMismatch > 0) gremlins.push(makeGremlin("TF013", `${fmt(analysis.windingMismatch)} triangle(s) wound against their normals`, analysis.windingMismatch));
  if (analysis.missingNormals > 0) gremlins.push(makeGremlin("TF040", `${fmt(analysis.missingNormals)} vertices without normals`, analysis.missingNormals));
  if (analysis.nonFiniteUvs > 0) gremlins.push(makeGremlin("TF046", `${fmt(analysis.nonFiniteUvs)} non-finite UV component(s)`, analysis.nonFiniteUvs));
  if (analysis.badTangents > 0) gremlins.push(makeGremlin("TF047", `${fmt(analysis.badTangents)} invalid tangent(s)`, analysis.badTangents));

  // Bounds heuristics.
  if (analysis.bounds && analysis.triangles > 0) {
    const s = analysis.bounds.size;
    const maxDim = Math.max(s[0], s[1], s[2]);
    const minDim = Math.min(s[0], s[1], s[2]);
    if (maxDim < 0.01) gremlins.push(makeGremlin("TF030", `max dimension ${maxDim.toFixed(4)} ${"units"}`, 1));
    if (maxDim > 500) gremlins.push(makeGremlin("TF032", `max dimension ${maxDim.toFixed(1)}`, 1));
    if (maxDim > 0 && minDim < maxDim * 0.001) gremlins.push(makeGremlin("TF031", `thinnest axis ${minDim.toFixed(5)} vs largest ${maxDim.toFixed(2)}`, 1));
  }

  // Materials.
  const mats = raw.materials;
  if (mats.length === 0) gremlins.push(makeGremlin("TF041", "no materials in file", 1));
  const used = new Set<number>();
  let badMatRefs = 0;
  let texturedNoUv = 0;
  for (const prim of raw.primitives) {
    if (prim.material === undefined) continue;
    if (prim.material < 0 || prim.material >= mats.length) {
      badMatRefs++;
      continue;
    }
    used.add(prim.material);
    if (mats[prim.material].hasTexture && !prim.uvs) texturedNoUv++;
  }
  if (badMatRefs > 0) gremlins.push(makeGremlin("TF018", `${badMatRefs} primitive(s) reference a missing material`, badMatRefs));
  const unused = mats.filter((_, i) => !used.has(i)).length;
  if (unused > 0 && used.size > 0) gremlins.push(makeGremlin("TF042", `${unused} unused material(s)`, unused));
  const nameCounts = new Map<string, number>();
  for (const m of mats) nameCounts.set(m.name, (nameCounts.get(m.name) ?? 0) + 1);
  const dupNames = [...nameCounts.values()].filter((n) => n > 1).length;
  if (dupNames > 0) gremlins.push(makeGremlin("TF044", `${dupNames} duplicated material name(s)`, dupNames));
  const alphaCount = mats.filter((m) => (m.alpha ?? 1) < 1).length;
  if (alphaCount > 0) gremlins.push(makeGremlin("TF043", `${alphaCount} material(s) with alpha < 1`, alphaCount));
  if (texturedNoUv > 0) gremlins.push(makeGremlin("TF045", `${texturedNoUv} textured primitive(s) without UVs`, texturedNoUv));

  // Rig / skin data (stats parsed from glTF skins + JOINTS_0/WEIGHTS_0).
  if (raw.rig && raw.rig.weightSumErrors > 0 && !gremlins.some((g) => g.code === "TF074")) {
    gremlins.push(makeGremlin("TF074", `${raw.rig.weightSumErrors} vertex weight sum error(s)`, raw.rig.weightSumErrors));
  }

  // Checks (short list for inspect/report).
  const checks: CheckResult[] = [];
  const geomOk = analysis.nonFinite === 0 && analysis.nonUnitNormals === 0 && analysis.degenerate === 0 && analysis.badIndices === 0 && analysis.windingMismatch === 0;
  checks.push({
    id: "geometry",
    ok: geomOk,
    detail: geomOk
      ? `${fmt(analysis.triangles)} triangles, ${fmt(analysis.vertices)} vertices, clean normals/indices`
      : `${analysis.nonFinite} non-finite, ${analysis.nonUnitNormals} non-unit normals, ${analysis.degenerate} degenerate, ${analysis.badIndices} bad indices, ${analysis.windingMismatch} winding`,
  });
  const b = analysis.bounds;
  const boundsOk = !!b && b.size.every((v) => Number.isFinite(v) && v > 1e-4);
  checks.push({
    id: "bounds",
    ok: boundsOk,
    detail: b ? `size ${b.size.map((v) => v.toFixed(2)).join(" x ")}` : "no finite vertices",
  });
  if ((raw.format === "glb" || raw.format === "gltf") && structureErrors.length >= 0) {
    checks.push({
      id: "gltf-structure",
      ok: structureErrors.length === 0,
      detail: structureErrors.length === 0 ? "valid glTF 2.0 structure" : joinDetails(structureErrors, 2),
    });
  }
  if (raw.rig) {
    const r = raw.rig;
    const rigOk = r.bones > 0 && r.maxInfluences <= 4 && r.weightSumErrors === 0 && structureErrors.length === 0;
    checks.push({
      id: "rig",
      ok: rigOk,
      detail:
        `${r.bones} bone(s), ${r.skinnedParts} skinned part(s), max ${r.maxInfluences} influence(s), ` +
        `${r.weightSumErrors} weight sum error(s)` +
        (r.unusedBones > 0 ? `, ${r.unusedBones} unused bone(s)` : ""),
    });
  }
  return { analysis, checks, gremlins };
}

// ---------------------------------------------------------------------------
// Inspect any supported file
// ---------------------------------------------------------------------------

export interface InspectResult {
  file: string;
  format: FormatName;
  bytes: number;
  sha256: string;
  name?: string;
  stats: { triangles: number; vertices: number; parts: number; nodes?: number; materials: number };
  bounds: { min: number[]; max: number[]; size: number[]; center: number[] } | null;
  ok: boolean;
  summary: { errors: number; warnings: number; infos: number };
  checks: CheckResult[];
  gremlins: Gremlin[];
  materials: RawMaterial[];
  topParts: Array<[string, number]>;
  textures?: Array<{ name: string; role: string; width: number; height: number; bytes: number }>;
  /** Approximate texel density: texels per metre across mapped surfaces. */
  texelDensity?: number;
  /** Rig/skin statistics when the file contains glTF skins or bone weights. */
  rig?: RawRigInfo;
  ascii?: string;
}

/** Turn a parsed file back into a minimal CompiledAsset for ASCII previews. */
function rawToAsset(raw: RawScene, analysis: GeometryAnalysis): CompiledAsset {
  const I = mat4Identity();
  const NM = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const trs = { t: [0, 0, 0] as [number, number, number], q: [0, 0, 0, 1] as [number, number, number, number], s: [1, 1, 1] as [number, number, number] };
  const materials = raw.materials.map((m, i) =>
    resolveMaterialSpec(m.name || `material_${i}`, {
      color: m.color ?? "#9a9a9a",
      ...(m.roughness !== undefined ? { roughness: m.roughness } : {}),
      ...(m.metallic !== undefined ? { metallic: m.metallic } : {}),
      ...(m.alpha !== undefined ? { alpha: m.alpha } : {}),
      ...(m.doubleSided ? { doubleSided: true } : {}),
      ...(m.emissive ? { emissive: m.emissive } : {}),
      ...(m.emissiveStrength !== undefined ? { emissiveStrength: m.emissiveStrength } : {}),
    }),
  );
  if (materials.length === 0) {
    materials.push(resolveMaterialSpec("default", { color: "#9a9a9a" }));
  }
  const parts: CompiledPart[] = raw.primitives.map((prim, i) => {
    const positions = prim.positions;
    const normals = prim.normals && prim.normals.length === positions.length ? prim.normals : smoothNormals(positions, prim.indices);
    return {
      name: prim.name || `part_${i}`,
      path: `root/${prim.name || `part_${i}`}`,
      geometry: {
        positions,
        normals,
        indices: prim.indices,
        ...(prim.uvs ? { uv: prim.uvs } : {}),
        ...(prim.tangents ? { tangents: prim.tangents } : {}),
      },
      material: prim.material !== undefined && prim.material >= 0 && prim.material < materials.length ? prim.material : 0,
      trs,
      localMatrix: I,
      worldMatrix: I,
      normalMatrix: NM,
    };
  });
  const b = analysis.bounds ?? { min: [0, 0, 0] as [number, number, number], max: [1, 1, 1] as [number, number, number], size: [1, 1, 1] as [number, number, number], center: [0, 0, 0] as [number, number, number] };
  const root = { kind: "group" as const, name: "root", trs, matrix: I, worldMatrix: I, children: [] };
  return {
    name: raw.name ?? "raw",
    title: raw.name ?? "Raw scene",
    description: "",
    units: "meters",
    background: "#1b2530",
    root,
    parts,
    materials,
    bounds: { min: b.min, max: b.max, size: b.size, center: b.center },
    stats: {
      triangles: analysis.triangles,
      vertices: analysis.vertices,
      parts: parts.length,
      nodes: raw.nodeCount ?? parts.length + 1,
      materials: materials.length,
      drawCalls: parts.length,
    },
    budget: { triangles: 1e9, bytes: 1e12, parts: 1e6 },
  };
}

export interface InspectOptions {
  ascii?: boolean;
}

export function inspectFile(filePath: string, opts: InspectOptions = {}): InspectResult {
  const loaded = loadRawScene(filePath);
  const { raw, bytes, gltf } = loaded;
  const structureErrors = gltf ? validateGltfStructure(gltf.doc, gltf.bin) : [];
  const diag = diagnoseRaw(raw, structureErrors);
  const summary = summarizeGremlins(diag.gremlins);
  const byName = new Map<string, number>();
  for (const prim of raw.primitives) {
    byName.set(prim.name, (byName.get(prim.name) ?? 0) + prim.indices.length / 3);
  }
  const topParts = [...byName.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const analysis = diag.analysis;
  let textures: InspectResult["textures"];
  let texelDensity: number | undefined;
  if (gltf) {
    const doc = gltf.doc as any;
    const roles = new Map<number, string>();
    for (const m of doc.materials ?? []) {
      const refs: Array<[string, any]> = [
        ["baseColor", m.pbrMetallicRoughness?.baseColorTexture],
        ["normal", m.normalTexture],
        ["orm", m.occlusionTexture ?? m.pbrMetallicRoughness?.metallicRoughnessTexture],
      ];
      for (const [role, ref] of refs) {
        if (ref === undefined) continue;
        const tex = doc.textures?.[ref.index];
        if (tex?.source !== undefined && !roles.has(tex.source)) roles.set(tex.source, role);
      }
    }
    const list: NonNullable<InspectResult["textures"]> = [];
    let maxDim = 0;
    (doc.images ?? []).forEach((img: any, i: number) => {
      const bv = doc.bufferViews?.[img.bufferView];
      if (!bv) return;
      const bytes = gltf.bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
      const info = pngInfo(bytes);
      if (info.valid) maxDim = Math.max(maxDim, info.width, info.height);
      list.push({
        name: img.name ?? `image_${i}`,
        role: roles.get(i) ?? "texture",
        width: info.width,
        height: info.height,
        bytes: bytes.byteLength,
      });
    });
    if (list.length > 0) textures = list;
    if (maxDim > 0) {
      let worldArea = 0, uvArea = 0;
      for (const prim of raw.primitives) {
        if (!prim.uvs) continue;
        const P = prim.positions, UV = prim.uvs, idx = prim.indices;
        for (let t = 0; t < idx.length; t += 3) {
          const a = idx[t], b = idx[t + 1], c = idx[t + 2];
          const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
          const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
          const wx = uy * vz - uz * vy, wy = uz * vx - ux * vz, wz = ux * vy - uy * vx;
          const du1 = UV[b * 2] - UV[a * 2], dv1 = UV[b * 2 + 1] - UV[a * 2 + 1];
          const du2 = UV[c * 2] - UV[a * 2], dv2 = UV[c * 2 + 1] - UV[a * 2 + 1];
          worldArea += Math.hypot(wx, wy, wz) * 0.5;
          uvArea += Math.abs(du1 * dv2 - du2 * dv1) * 0.5;
        }
      }
      if (worldArea > 1e-9 && uvArea > 0) {
        texelDensity = Math.round(Math.sqrt(uvArea / worldArea) * maxDim * 10) / 10;
      }
    }
  }
  let ascii: string | undefined;
  if (opts.ascii && raw.primitives.length > 0) {
    const asset = rawToAsset(raw, analysis);
    ascii = renderAscii(asset, { width: 48 });
  }
  return {
    file: path.resolve(filePath),
    format: raw.format,
    bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    ...(raw.name ? { name: raw.name } : {}),
    stats: {
      triangles: analysis.triangles,
      vertices: analysis.vertices,
      parts: raw.primitives.length,
      ...(raw.nodeCount !== undefined ? { nodes: raw.nodeCount } : {}),
      materials: raw.materials.length,
    },
    bounds: analysis.bounds ? { min: analysis.bounds.min, max: analysis.bounds.max, size: analysis.bounds.size, center: analysis.bounds.center } : null,
    ok: summary.errors === 0,
    summary,
    checks: diag.checks,
    gremlins: diag.gremlins,
    materials: raw.materials,
    topParts,
    ...(textures !== undefined ? { textures } : {}),
    ...(texelDensity !== undefined ? { texelDensity } : {}),
    ...(raw.rig !== undefined ? { rig: raw.rig } : {}),
    ...(ascii !== undefined ? { ascii } : {}),
  };
}

// ---------------------------------------------------------------------------
// Build-time diagnosis (asset + exported GLB + checks) and report
// ---------------------------------------------------------------------------

export interface AssetDiagnosis {
  analysis: GeometryAnalysis;
  gremlins: Gremlin[];
  summary: { errors: number; warnings: number; infos: number };
}

const CHECK_GREMLIN: Record<string, string> = {
  "triangle-budget": "TF020",
  "byte-budget": "TF021",
  "part-budget": "TF022",
  "max-dimension": "TF023",
  "texture-budget": "TF048",
};

/** Diagnose a compiled asset by re-reading its exported GLB plus build checks. */
export function diagnoseAsset(asset: CompiledAsset, glb: Uint8Array): AssetDiagnosis {
  const { json, bin } = readGlb(glb);
  const raw = parseGltfDocumentLocal(json, bin, "glb");
  const checks = runChecks(asset, glb);
  const diag = diagnoseRaw(raw, validateGltfStructure(json, bin));
  for (const c of checks) {
    if (!c.ok && CHECK_GREMLIN[c.id]) diag.gremlins.push(makeGremlin(CHECK_GREMLIN[c.id], c.detail, 1));
    if (!c.ok && c.id === "bounds") diag.gremlins.push(makeGremlin("TF030", c.detail, 1));
    if (!c.ok && c.id === "rig" && !diag.gremlins.some((g) => ["TF070", "TF072", "TF073", "TF074", "TF075", "TF078"].includes(g.code))) {
      diag.gremlins.push(makeGremlin("TF074", c.detail, 1));
    }
  }
  const rank: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  diag.gremlins.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return { analysis: diag.analysis, gremlins: diag.gremlins, summary: summarizeGremlins(diag.gremlins) };
}

// Imported lazily to keep the formats import list short above.
import { parseGltfDocument as parseGltfDocumentLocal } from "./formats.ts";
import { GENERATOR } from "./formats.ts";

export function heaviestParts(asset: CompiledAsset, limit = 5): Array<[string, number]> {
  return asset.parts
    .map((p): [string, number] => [p.name, p.geometry.indices.length / 3])
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit);
}

export interface Report {
  schema: "tideforge.report/1";
  generator: string;
  asset: string;
  ok: boolean;
  summary: { errors: number; warnings: number; infos: number };
  stats: { triangles: number; vertices: number; parts: number; materials: number; bytes: number };
  bounds: { size: number[] };
  checks: CheckResult[];
  gremlins: Gremlin[];
  heaviestParts: Array<[string, number]>;
  formats?: Record<string, { primary: string; bytes: number }>;
  comparison?: Comparison;
  timingsMs?: Record<string, number>;
}

export function buildReport(input: {
  asset: CompiledAsset;
  glbBytes: number;
  checks: CheckResult[];
  diagnosis: AssetDiagnosis;
  formats?: Record<string, { primary: string; bytes: number }>;
  comparison?: Comparison;
  timingsMs?: Record<string, number>;
}): Report {
  const { asset, glbBytes, checks, diagnosis } = input;
  const report: Report = {
    schema: "tideforge.report/1",
    generator: GENERATOR,
    asset: asset.name,
    ok: diagnosis.summary.errors === 0 && checks.every((c) => c.ok),
    summary: diagnosis.summary,
    stats: {
      triangles: asset.stats.triangles,
      vertices: asset.stats.vertices,
      parts: asset.stats.parts,
      materials: asset.stats.materials,
      bytes: glbBytes,
    },
    bounds: { size: asset.bounds.size.map((v) => Number(v.toFixed(4))) },
    checks,
    gremlins: diagnosis.gremlins,
    heaviestParts: heaviestParts(asset, 5),
    ...(input.formats ? { formats: input.formats } : {}),
    ...(input.comparison ? { comparison: input.comparison } : {}),
    ...(input.timingsMs ? { timingsMs: input.timingsMs } : {}),
  };
  return report;
}

// ---------------------------------------------------------------------------
// Compare two builds (manifests -> snapshots -> diff)
// ---------------------------------------------------------------------------

export interface Snapshot {
  name: string;
  bytes: number;
  stats: AssetStats;
  boundsSize: number[];
  checks: CheckResult[];
  parts: Record<string, number>;
  materials: string[];
  budget?: ResolvedBudget;
}

export function snapshotFromManifest(m: any): Snapshot {
  if (!m || typeof m !== "object" || !m.stats || !m.hierarchy) throw new Error("not a Tideforge manifest (missing stats/hierarchy)");
  const parts: Record<string, number> = {};
  const walk = (node: any): void => {
    if (!node) return;
    if (node.kind === "part" && typeof node.name === "string") parts[node.name] = Number(node.triangles) || 0;
    for (const c of node.children ?? []) walk(c);
  };
  walk(m.hierarchy);
  return {
    name: m.name ?? "asset",
    bytes: m.bytes ?? 0,
    stats: { triangles: 0, vertices: 0, parts: 0, nodes: 0, materials: 0, drawCalls: 0, ...m.stats },
    boundsSize: m.bounds?.size ?? [0, 0, 0],
    checks: Array.isArray(m.checks) ? m.checks : [],
    parts,
    materials: (m.materials ?? []).map((x: any) => String(x.name)),
    ...(m.budget ? { budget: m.budget } : {}),
  };
}

export function snapshotFromAsset(asset: CompiledAsset, bytes: number, checks: CheckResult[]): Snapshot {
  const parts: Record<string, number> = {};
  for (const p of asset.parts) parts[p.name] = p.geometry.indices.length / 3;
  return {
    name: asset.name,
    bytes,
    stats: { ...asset.stats },
    boundsSize: [...asset.bounds.size],
    checks,
    parts,
    materials: asset.materials.map((m) => m.name),
    budget: { ...asset.budget },
  };
}

export interface Comparison {
  against: string;
  ok: boolean;
  regressions: string[];
  delta: {
    bytes: [number, number, number];
    triangles: [number, number, number];
    vertices: [number, number, number];
    parts: [number, number, number];
    materials: [number, number, number];
    nodes: [number, number, number];
  };
  bounds: { before: number[]; after: number[]; delta: number[] };
  parts: { added: string[]; removed: string[]; changed: Array<[string, number, number]>; changedCount: number };
  materials: { added: string[]; removed: string[] };
  checks: { newlyFailing: string[]; newlyPassing: string[]; stillFailing: string[] };
}

export function compareSnapshots(before: Snapshot, after: Snapshot, label = "previous", maxChanged = 10): Comparison {
  const d = (a: number, b: number): [number, number, number] => [a, b, Number((b - a).toFixed(2))];
  const partsAdded = Object.keys(after.parts).filter((k) => !(k in before.parts));
  const partsRemoved = Object.keys(before.parts).filter((k) => !(k in after.parts));
  const changed: Array<[string, number, number]> = [];
  for (const k of Object.keys(after.parts)) {
    if (k in before.parts && before.parts[k] !== after.parts[k]) changed.push([k, before.parts[k], after.parts[k]]);
  }
  changed.sort((a, b) => Math.abs(b[2] - b[1]) - Math.abs(a[2] - a[1]));
  const matsAdded = after.materials.filter((m) => !before.materials.includes(m));
  const matsRemoved = before.materials.filter((m) => !after.materials.includes(m));
  const beforeChecks = new Map(before.checks.map((c) => [c.id, c.ok]));
  const newlyFailing: string[] = [];
  const newlyPassing: string[] = [];
  const stillFailing: string[] = [];
  for (const c of after.checks) {
    const was = beforeChecks.get(c.id);
    if (!c.ok) {
      if (was === false) stillFailing.push(c.id);
      else newlyFailing.push(c.id);
    } else if (was === false) newlyPassing.push(c.id);
  }
  return {
    against: label,
    ok: newlyFailing.length === 0,
    regressions: newlyFailing,
    delta: {
      bytes: d(before.bytes, after.bytes),
      triangles: d(before.stats.triangles, after.stats.triangles),
      vertices: d(before.stats.vertices, after.stats.vertices),
      parts: d(before.stats.parts, after.stats.parts),
      materials: d(before.stats.materials, after.stats.materials),
      nodes: d(before.stats.nodes, after.stats.nodes),
    },
    bounds: {
      before: before.boundsSize.map((v) => Number(v.toFixed(3))),
      after: after.boundsSize.map((v) => Number(v.toFixed(3))),
      delta: before.boundsSize.map((v, i) => Number(((after.boundsSize[i] ?? 0) - v).toFixed(3))),
    },
    parts: {
      added: partsAdded,
      removed: partsRemoved,
      changed: changed.slice(0, maxChanged),
      changedCount: changed.length,
    },
    materials: { added: matsAdded, removed: matsRemoved },
    checks: { newlyFailing, newlyPassing, stillFailing },
  };
}

/** Load a manifest from a file path or a build output directory. */
export function loadSnapshot(target: string): { snapshot: Snapshot; manifest: any; file: string } {
  const resolved = path.resolve(target);
  if (!fs.existsSync(resolved)) throw new Error(`Manifest or output directory not found: ${target}`);
  const file = fs.statSync(resolved).isDirectory() ? path.join(resolved, "manifest.json") : resolved;
  if (!fs.existsSync(file)) throw new Error(`manifest.json not found in ${target}`);
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  return { snapshot: snapshotFromManifest(manifest), manifest, file };
}

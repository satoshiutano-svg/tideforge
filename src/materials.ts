// Pure-code PBR material presets: one-call palette entries for characters,
// outfits and hard-surface gear. Everything binds to procedural maps in
// maps.ts — no external image files, no downloads, deterministic output.
import type { MaterialSpec } from "./core.ts";

/** Curated material library keyed by name. Clone via `materialPreset()` before mutating. */
export const MATERIAL_PRESETS = {
  skin: {
    color: "#c08a68", roughness: 0.52, metallic: 0,
    maps: { albedo: "skin", normal: "skin", orm: "skin", normalScale: 0.65 },
    mapSize: 256,
  },
  skinDark: {
    color: "#8f5f46", roughness: 0.52, metallic: 0,
    maps: { albedo: "skin", normal: "skin", orm: "skin", normalScale: 0.65 },
    mapSize: 256,
  },
  nylon: {
    color: "#5a614d", roughness: 0.76, metallic: 0,
    maps: { albedo: "nylon", normal: "nylon", orm: "nylon", normalScale: 0.9 },
    mapSize: 256,
  },
  ripstop: {
    color: "#6d6549", roughness: 0.8, metallic: 0,
    maps: { albedo: "ripstop", normal: "ripstop", orm: "ripstop", normalScale: 1 },
    mapSize: 256,
  },
  camo: {
    color: "#ffffff", roughness: 0.82, metallic: 0,
    maps: { albedo: "camo", normal: "camo", orm: "camo", normalScale: 1 },
    mapSize: 256,
  },
  denim: {
    color: "#40587a", roughness: 0.84, metallic: 0,
    maps: { albedo: "denim", normal: "denim", orm: "denim", normalScale: 0.9 },
    mapSize: 256,
  },
  leather: {
    color: "#754f31", roughness: 0.55, metallic: 0,
    maps: { albedo: "leather", normal: "leather", orm: "leather", normalScale: 0.9 },
    mapSize: 256,
  },
  leatherBlack: {
    color: "#2c2724", roughness: 0.48, metallic: 0,
    maps: { albedo: "leather", normal: "leather", orm: "leather", normalScale: 0.85 },
    mapSize: 256,
  },
  rubber: {
    color: "#23262a", roughness: 0.86, metallic: 0,
    maps: { albedo: "rubber", normal: "rubber", orm: "rubber", normalScale: 0.8 },
    mapSize: 256,
  },
  polymer: {
    color: "#2d3136", roughness: 0.46, metallic: 0,
    maps: { normal: "rubber", normalScale: 0.4 },
    mapSize: 256,
  },
  gunmetal: {
    color: "#4d535b", roughness: 0.34, metallic: 0.95,
    maps: { albedo: "metal", normal: "metal", orm: "metal", normalScale: 1 },
    mapSize: 256,
  },
  steel: {
    color: "#9da4ab", roughness: 0.26, metallic: 0.96,
    maps: { albedo: "metal", normal: "metal", orm: "metal", normalScale: 0.9 },
    mapSize: 256,
  },
  brass: {
    color: "#c6954a", roughness: 0.3, metallic: 0.94,
    maps: { albedo: "metal", normal: "metal", orm: "metal", normalScale: 0.9 },
    mapSize: 256,
  },
  wornMetal: {
    color: "#72675c", roughness: 0.58, metallic: 0.78,
    maps: { normal: "rust", normalScale: 1.2 },
    mapSize: 256,
  },
  glass: {
    color: "#b9d6ea", roughness: 0.06, metallic: 0, alpha: 0.3, doubleSided: true,
  },
  canvas: {
    color: "#8c7c5d", roughness: 0.86, metallic: 0,
    maps: { albedo: "fabric", normal: "fabric", orm: "fabric", normalScale: 1 },
    mapSize: 256,
  },
  mud: {
    color: "#4d3c2c", roughness: 0.94, metallic: 0,
    maps: { albedo: "concrete", normal: "concrete", orm: "concrete", normalScale: 1.2 },
    mapSize: 256,
  },
} satisfies Record<string, MaterialSpec>;

export type MaterialPresetName = keyof typeof MATERIAL_PRESETS;
export const MATERIAL_PRESET_NAMES = Object.keys(MATERIAL_PRESETS) as MaterialPresetName[];

/** Return a fresh copy of a preset (optionally with overrides), safe to place in a palette. */
export function materialPreset(name: MaterialPresetName, overrides: Partial<MaterialSpec> = {}): MaterialSpec {
  if (!Object.prototype.hasOwnProperty.call(MATERIAL_PRESETS, name)) {
    throw new Error(`materialPreset: unknown preset "${String(name)}" (allowed: ${MATERIAL_PRESET_NAMES.join(", ")})`);
  }
  const base = MATERIAL_PRESETS[name] as MaterialSpec;
  return {
    ...base,
    ...overrides,
    ...(base.maps || overrides.maps ? { maps: { ...(base.maps ?? {}), ...(overrides.maps ?? {}) } } : {}),
  };
}

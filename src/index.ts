// Tideforge public API — recipes import from "tideforge".

export {
  TAU, DEG, v3, add, sub, scale, dot, cross, length, vec3Dist, normalize, mix,
  mat4Identity, mat4Multiply, normalizeQuat, quatMultiply, quatFromEulerXYZ, quatFromTo, quatLookAt,
  composeMatrix, transformPoint, transformDirection, normalMatrix, applyNormalMatrix,
  clamp, lerp, parseColor, rgbToHex, srgbToLinear, linearToSrgb, linearize, hexToLinear, hexToSrgb,
  defineAsset, group, part, at, place, compileAsset, isAssetDef, resolveMaterialSpec,
  DEFAULT_BUDGET, boundsDiagonal, TEXTURE_KINDS, texturePattern, boxUv,
  MAP_SIZES, DEFAULT_MAP_SIZE,
} from "./core.ts";
export type {
  Vec3, Mat4, Quat, TransformInput, Rgb, ColorInput, TextureKind, MaterialSpec, MaterialRef, Transform,
  MaterialMaps, MapSize, GroupNode, PartNode, SceneNode, SceneChild, Budget, AssetSpec, AssetDef,
  AssetStats, Bounds, CompiledAsset, CompiledNode, CompiledPart, ResolvedMaterial, ResolvedBudget, TRS,
  ViewPreset, ResolvedView,
} from "./core.ts";

export {
  box, cylinder, cone, sphere, torus, lathe, extrude, loft, tube, transformGeometry,
  flatFaces, flatGeometry, mergeGeometries, smoothNormals, triangulatePolygon,
  triangleCount, vertexCount,
  ensureGeometryUv, computeTangents, uvTransform, uvBox, uvPlanar, uvCylindrical, uvSpherical,
} from "./geometry.ts";
export type {
  Geometry, BoxOptions, CylinderOptions, SphereOptions, TorusOptions, LatheOptions,
  ExtrudeOptions, LoftOptions, LoftSection, TubeOptions,
} from "./geometry.ts";

export {
  GENERATOR, FORMAT_NAMES, buildGlb, buildGltf, buildGltfDocument, readGlb,
  writeFormatFiles, exportObj, exportMtl, objSidecarTextures, exportStl, exportPly, bakeParts,
  loadRawScene, parseGltfDocument, parseObj, parseMtl, parseStl, parsePly, textureSummary,
} from "./formats.ts";
export type {
  GlbBuildResult, GltfDocument, GltfCamera, FormatName, WrittenFormat, RawScene, RawPrimitive,
  RawMaterial, LoadedScene, BakedPart, TextureSummary, TextureImageInfo,
} from "./formats.ts";

export { getMapData, getMapPng, pngInfo } from "./maps.ts";
export type { MapChannel } from "./maps.ts";

export {
  validateGlbStructure, validateGltfStructure, runChecks, GREMLINS, makeGremlin,
  summarizeGremlins, analyzePrimitives, diagnoseRaw, diagnoseAsset, inspectFile,
  buildReport, compareSnapshots, loadSnapshot, snapshotFromAsset, snapshotFromManifest,
  heaviestParts,
} from "./diagnose.ts";
export type {
  CheckResult, Gremlin, Severity, GeometryAnalysis, RawDiagnosis, InspectResult,
  AssetDiagnosis, Report, Snapshot, Comparison,
} from "./diagnose.ts";

export {
  encodePng, drawText, textWidth, renderHero, renderTurnaroundSheet, renderView,
  renderViewPrepared, prepareScene, renderDiagnosticSheet, renderAscii,
  VIEW_ANGLES, viewsTileSize, viewsTileOptions, renderViewsTile, composeViewsSheet, renderViewsSheet,
} from "./render.ts";
export type {
  HeroOptions, RenderedImage, SheetOptions, ViewOptions, DiagnosticSheetOptions,
  AsciiOptions, RenderMode, PreparedScene, ViewAngle, ViewsSheetOptions,
} from "./render.ts";

export {
  buildRecipe, buildAssetSpec, checkRecipe, loadRecipe, evaluateRecipeSource,
  renderCustomViews, renderViewsTileWorker, viewsTotalSize, VIEW_MODES,
} from "./build.ts";
export type {
  AssetManifest, BuildOptions, BuildResult, BuildFiles, CheckOnlyResult, ManifestNode, PreviewKind,
  CustomViewOptions, CustomViewResult, CustomViewFile,
} from "./build.ts";
export type { UvTransformOptions, UvBoxOptions, UvPlanarOptions, UvCylindricalOptions, UvSphericalOptions } from "./geometry.ts";

export {
  SKILL_MD, SKILLS, SKILL_NAMES, skillCatalog, getSkill, installSkills, skillInstallTargets,
  runMcpServer, VERSION,
} from "./mcp.ts";
export type { SkillDef, SkillSummary, SkillInstallTarget } from "./mcp.ts";

export {
  addLesson, evaluateLessons, runEvalSuite, approveLesson, rejectLesson, revertLessons,
  listLessons, lessonsPrompt, loadLessonStore, defaultStoreDir,
} from "./learn.ts";
export type {
  Lesson, LessonEval, LessonHistoryEntry, LessonStore, EvalSummary,
} from "./learn.ts";

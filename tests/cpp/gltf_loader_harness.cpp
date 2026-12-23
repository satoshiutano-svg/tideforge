// Integration harness: load a Tideforge GLB with Isla Calavera's C++20 GltfLoader.
// Built and run by tests/integration/verify-in-isla-loader.sh (see that script for flags).

#include "engine/assets/GltfLoader.hpp"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>

int main(int argc, char** argv) {
    if (argc < 2) {
        std::fprintf(stderr, "usage: %s file.glb [expectedVertices expectedTriangles expectedPrimitives]\n", argv[0]);
        return 2;
    }
    const ic::assets::GlbLoadResult r = ic::assets::GltfLoader::loadGlbFile(argv[1]);
    if (!r.ok) {
        std::printf("FAIL load: %s\n", r.error.c_str());
        return 1;
    }

    const std::size_t vertexCount = r.mesh.vertices.size();
    const std::size_t indexCount = r.mesh.indices.size();
    const std::size_t triangleCount = indexCount / 3;

    bool finite = true;
    bool unitNormals = true;
    bool indicesInRange = true;
    float minX = 1e30f, minY = 1e30f, minZ = 1e30f;
    float maxX = -1e30f, maxY = -1e30f, maxZ = -1e30f;
    for (const auto& v : r.mesh.vertices) {
        const float p[3] = {v.position.x, v.position.y, v.position.z};
        const float n[3] = {v.normal.x, v.normal.y, v.normal.z};
        for (int i = 0; i < 3; ++i) {
            if (!std::isfinite(p[i]) || !std::isfinite(n[i])) finite = false;
        }
        const float nl = std::sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
        if (!(std::fabs(nl - 1.0f) < 2e-3f)) unitNormals = false;
        if (p[0] < minX) minX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[2] < minZ) minZ = p[2];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] > maxY) maxY = p[1];
        if (p[2] > maxZ) maxZ = p[2];
    }
    for (const std::uint32_t idx : r.mesh.indices) {
        if (static_cast<std::size_t>(idx) >= vertexCount) indicesInRange = false;
    }

    std::printf(
        "loaded %s\n"
        "  vertices=%zu triangles=%zu primitives=%d nodes=%d materials=%d bytes=%zu\n"
        "  bounds min=(%.3f, %.3f, %.3f) max=(%.3f, %.3f, %.3f)\n"
        "  finite=%s unitNormals=%s indicesInRange=%s\n",
        argv[1], vertexCount, triangleCount, r.primitiveCount, r.nodeCount, r.materialCount, r.bytesRead,
        minX, minY, minZ, maxX, maxY, maxZ,
        finite ? "PASS" : "FAIL", unitNormals ? "PASS" : "FAIL", indicesInRange ? "PASS" : "FAIL");

    bool pass = finite && unitNormals && indicesInRange && indexCount % 3 == 0 && vertexCount > 0 && triangleCount > 0;
    if (argc >= 5) {
        const std::size_t wantV = std::strtoull(argv[2], nullptr, 10);
        const std::size_t wantT = std::strtoull(argv[3], nullptr, 10);
        const int wantP = std::atoi(argv[4]);
        const bool countsMatch = vertexCount == wantV && triangleCount == wantT && r.primitiveCount == wantP;
        std::printf(
            "  expected vertices=%zu triangles=%zu primitives=%d -> %s\n",
            wantV, wantT, wantP, countsMatch ? "PASS" : "FAIL");
        pass = pass && countsMatch;
    }
    std::printf("%s\n", pass ? "PASS" : "FAIL");
    return pass ? 0 : 1;
}

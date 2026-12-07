/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingRoot: __dirname,
  outputFileTracingExcludes: {
    '*': ['./tmp/**/*', './.tosprite-mcp/**/*', './.git/**/*'],
  },
  // These ship native/platform-specific binaries (onnxruntime-node's .node
  // binding, sharp's libvips); keep them as real Node `require()`s instead
  // of letting webpack try to bundle them.
  serverExternalPackages: ['@imgly/background-removal-node', 'onnxruntime-node', 'sharp'],
}

module.exports = nextConfig

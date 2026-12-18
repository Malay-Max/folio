const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Keep Metro isolated inside /mobile so it never resolves React from the parent Next.js workspace
// while still resolving packages nested under expo/node_modules (e.g. @expo/devtools)
config.resolver.nodeModulesPaths = [
  path.resolve(__dirname, "node_modules"),
  path.resolve(__dirname, "node_modules/expo/node_modules"),
];
config.resolver.disableHierarchicalLookup = true;

module.exports = config;

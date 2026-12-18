module.exports = function (api) {
  api.cache(true);
  const expoDir = require("path").dirname(require.resolve("expo/package.json"));
  return {
    presets: [require.resolve("babel-preset-expo", { paths: [expoDir] })],
    plugins: ["react-native-reanimated/plugin"],
  };
};

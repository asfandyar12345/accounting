const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const path = require('path');

/** @type {import('metro-config').MetroConfig} */
const config = {
  resolver: {
    blockList: [
      // Exclude Windows build artifacts from Metro watcher
      new RegExp(`${path.resolve(__dirname, 'windows').replace(/[/\\]/g, '[/\\\\]')}.*build.*`),
    ],
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);

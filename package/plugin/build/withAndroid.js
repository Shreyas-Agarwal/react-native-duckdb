"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.withAndroidExtensions = void 0;
const config_plugins_1 = require("@expo/config-plugins");
const withAndroidExtensions = (config, props) => {
    const values = {
        RNDuckDB_extensions: props.extensions?.join(','),
        RNDuckDB_buildFromSource: props.buildFromSource?.toString(),
        RNDuckDB_downloadUrl: props.downloadUrl,
    };
    return (0, config_plugins_1.withGradleProperties)(config, (config) => {
        // Remove what an earlier prebuild wrote
        config.modResults = config.modResults.filter((item) => !(item.type === 'property' && item.key in values));
        for (const [key, value] of Object.entries(values)) {
            if (value)
                config.modResults.push({ type: 'property', key, value });
        }
        return config;
    });
};
exports.withAndroidExtensions = withAndroidExtensions;

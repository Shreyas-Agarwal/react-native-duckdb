export type DuckDBPluginProps = {
    extensions?: string[];
    /** Compile DuckDB in the app instead of downloading it. Android only, iOS always compiles it. */
    buildFromSource?: boolean;
    /** Where to download the prebuilt files from, instead of GitHub. Android only. */
    downloadUrl?: string;
};

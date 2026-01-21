import path from 'path';
import { ImportGraph, ProjectConfig, ClassificationResult } from './types';

// Built-in node modules to block or flag (simulated for now)
const SERVER_ONLY_MODULES = new Set(['fs', 'path', 'crypto', 'child_process', 'os', 'net', 'dgram', 'dns', 'http', 'https', 'http2', 'tls', 'cluster', 'worker_threads']);

export function classifyImports(
    graph: ImportGraph,
    featureDir: string,
    config: ProjectConfig
): ClassificationResult {
    const result: ClassificationResult = {
        local: new Set(),
        vendor: new Set(),
        npm: new Set(),
        blocked: new Map(),
    };

    const featureDirAbs = path.resolve(featureDir);

    // 1. Classify all files participating in the graph
    for (const [filePath, fileNode] of Object.entries(graph)) {
        // If the file itself is in node_modules, it's weird for it to be a key in graph 
        // (unless we followed into node_modules, which buildImportGraph tries to avoid).
        // But if it is:
        if (filePath.includes('node_modules')) {
            // Technically this shouldn't happen with current buildImportGraph logic for keys,
            // but good safeguard.
            continue;
        }

        if (filePath.startsWith(featureDirAbs)) {
            result.local.add(filePath);
        } else {
            // It's in the project but not in the feature dir -> Vendor it
            result.vendor.add(filePath);
        }

        // 2. Classify imports inside this file (for NPM and Blocked detection)
        for (const imp of fileNode.imports) {
            // Check for blocked server modules
            if (SERVER_ONLY_MODULES.has(imp.source)) {
                result.blocked.set(imp.source, `Server-only module '${imp.source}' imported in ${path.relative(config.root, filePath)}`);
            }

            // Block forbidden Next.js imports if needed (e.g. next/headers in client comp)
            // For now, let's just log them or if explicitly requested "next/router" etc.
            // The user example mentioned next/headers.
            if (imp.source === 'next/headers' || imp.source === 'next/router') {
                // Just an example caution/block
                // result.blocked.set(imp.source, `Potentially forbidden '${imp.source}' in microfrontend`);
            }

            // If absolutePath is null, it's likely NPM or external
            if (!imp.absolutePath) {
                // Exclude relative imports that failed to resolve (shouldn't happen often if code covers standard cases)
                if (!imp.source.startsWith('.')) {
                    result.npm.add(imp.source);
                }
            } else if (imp.absolutePath.includes('node_modules')) {
                result.npm.add(imp.source);
            }
        }
    }

    return result;
}

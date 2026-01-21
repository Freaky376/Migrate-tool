import fs from 'fs-extra';
import path from 'path';
import { ProjectConfig } from './types';

export interface VendorResult {
    // Map original absolute path -> new relative path inside output dir
    // e.g. /abs/path/to/shared/Button.tsx -> _vendor/shared/Button.tsx
    pathMap: Map<string, string>;
}

export async function vendorDependencies(
    vendorFiles: Set<string>,
    destinationDir: string,
    config: ProjectConfig
): Promise<VendorResult> {
    const pathMap = new Map<string, string>();
    const vendorDir = path.join(destinationDir, '_vendor');

    // We want to preserve structure relative to source root (or project root).
    // Usually "src" is a good common ancestor.
    // Let's find the common ancestor or just use config.root.

    for (const fileAbs of vendorFiles) {
        // Calculate relative path from root
        let relPath = path.relative(config.root, fileAbs);

        // If file is outside root (e.g. monorepo sibling), clean it up
        if (relPath.startsWith('..')) {
            // flatten or keep underscore? 
            // e.g. ../packages/ui/Button.tsx -> _external/packages/ui/Button.tsx
            relPath = path.join('_external', relPath.replace(/\.\./g, ''));
        }

        const targetPath = path.join(vendorDir, relPath);

        // Record mapping for Import Rewriter
        // usage in rewritten file: import ... from "./_vendor/..."
        // The rewriter will need to know: if I was importing `fileAbs`, where is it now?
        // Ideally we return absolute path to target for simplicity in rewriter
        pathMap.set(fileAbs, targetPath);

        // Copy file
        await fs.copy(fileAbs, targetPath);
    }

    return { pathMap };
}

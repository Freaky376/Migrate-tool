import fs from 'fs-extra';
import path from 'path';
import { ProjectConfig } from './types';

const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.json', '.d.ts'];

export async function resolveImportPath(
    source: string,
    importer: string,
    config: ProjectConfig
): Promise<string | null> {
    // 1. Handle Alias
    let candidatePath = source;

    for (const alias in config.aliases) {
        const aliasPrefix = alias.replace('/*', '');
        if (source.startsWith(aliasPrefix)) {
            const target = config.aliases[alias][0].replace('/*', '');
            const baseUrl = config.aliasBaseParams.baseUrl || '.';
            const resolvedAlias = path.resolve(config.root, baseUrl, target);
            candidatePath = source.replace(aliasPrefix, '');
            candidatePath = path.join(resolvedAlias, candidatePath);
            break;
        }
    }

    // 2. Resolve Relative vs Absolute
    let absPath = candidatePath;
    if (candidatePath.startsWith('.')) {
        absPath = path.resolve(path.dirname(importer), candidatePath);
    } else if (!path.isAbsolute(candidatePath)) {
        if (candidatePath === source) return null;
    }

    // 3. Try Extensions
    if (await fs.pathExists(absPath) && (await fs.stat(absPath)).isFile()) return absPath;
    for (const ext of EXTENSIONS) {
        const p = absPath + ext;
        if (await fs.pathExists(p) && (await fs.stat(p)).isFile()) return p;
    }

    // 4. Try Index
    for (const ext of EXTENSIONS) {
        const p = path.join(absPath, `index${ext}`);
        if (await fs.pathExists(p) && (await fs.stat(p)).isFile()) return p;
    }

    return null;
}

export async function runConcurrent<T>(
    items: T[],
    concurrency: number,
    fn: (item: T) => Promise<void>
): Promise<void> {
    const queue = [...items];
    const workers = [];

    for (let i = 0; i < concurrency; i++) {
        workers.push(
            (async () => {
                while (queue.length > 0) {
                    const item = queue.shift();
                    if (item) await fn(item);
                }
            })()
        );
    }

    await Promise.all(workers);
}

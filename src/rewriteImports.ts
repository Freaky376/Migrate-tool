import fs from 'fs-extra';
import path from 'path';
import { globSync } from 'glob';
import * as parser from '@babel/parser';
import * as babelTraverse from '@babel/traverse';
import * as babelGenerate from '@babel/generator';
import { ProjectConfig } from './types';
import chalk from 'chalk';

const traverse = (babelTraverse as any).default || babelTraverse;
const generate = (babelGenerate as any).default || babelGenerate;

const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.json', '.d.ts'];

async function resolvePath(
    source: string,
    importer: string,
    config: ProjectConfig
): Promise<string | null> {
    let candidatePath = source;

    // 1. Standard Alias Resolution
    for (const alias in config.aliases) {
        const aliasPrefix = alias.replace('/*', '');
        if (source.startsWith(aliasPrefix)) {
            const targets = config.aliases[alias];
            for (const t of targets) {
                const target = t.replace('/*', '');
                const baseUrl = config.aliasBaseParams.baseUrl || '.';
                const resolvedAlias = path.resolve(config.root, baseUrl, target);

                // Construct potential path
                let potentialPath = source.replace(aliasPrefix, '');
                // If the alias maps to a directory, join it
                potentialPath = path.join(resolvedAlias, potentialPath);

                // Check if this path exists directly or with extensions
                if (await fs.pathExists(potentialPath) && (await fs.stat(potentialPath)).isFile()) return potentialPath;
                for (const ext of EXTENSIONS) {
                    const p = potentialPath + ext;
                    if (await fs.pathExists(p) && (await fs.stat(p)).isFile()) return p;
                }
                for (const ext of EXTENSIONS) {
                    const p = path.join(potentialPath, `index${ext}`);
                    if (await fs.pathExists(p) && (await fs.stat(p)).isFile()) return p;
                }
            }
        }
    }

    // 2. Relative / Absolute Resolution
    let absPath = candidatePath;
    if (candidatePath.startsWith('.')) {
        absPath = path.resolve(path.dirname(importer), candidatePath);
    } else if (!path.isAbsolute(candidatePath)) {
        if (candidatePath === source && !source.startsWith('@/')) return null; // Likely package
    }

    if (await fs.pathExists(absPath) && (await fs.stat(absPath)).isFile()) return absPath;
    for (const ext of EXTENSIONS) {
        const p = absPath + ext;
        if (await fs.pathExists(p) && (await fs.stat(p)).isFile()) return p;
    }
    for (const ext of EXTENSIONS) {
        const p = path.join(absPath, `index${ext}`);
        if (await fs.pathExists(p) && (await fs.stat(p)).isFile()) return p;
    }

    // 3. Fallback: Fuzzy Search (Scan Repo)
    // Only for "project" imports (starting with @/ or typical src structure)
    // or if we couldn't resolve it and it looks like it should be local
    if (source.includes('/')) { // Basic heuristic
        const basename = path.basename(source);
        const nameWithoutExt = basename.replace(/\.(ts|tsx|js|jsx)$/, '');

        // Search relative to project root
        // Optimistic search: look for file with same name end
        // Pattern: **/<nameWithoutExt>.{ts,tsx...}
        const pattern = `**/${nameWithoutExt}.{ts,tsx,js,jsx}`;
        try {
            const matches = globSync(pattern, {
                cwd: config.root,
                absolute: true,
                ignore: ['**/node_modules/**', '**/dist/**', '**/build/**']
            });

            // Filter matches that "look like" the import (suffix match)
            // e.g. import "foo/bar/Baz" matches "src/foo/bar/Baz.tsx"
            const suffix = source.replace(/^@\//, ''); // simple cleanup

            const bestMatch = matches.find(m => {
                // Check if the file path ends with the import path (loose matching)
                const normalizedM = m.replace(/\\/g, '/');
                return normalizedM.includes(suffix);
            });

            if (bestMatch) return bestMatch;
            if (matches.length === 1) return matches[0]; // If exact unique match
        } catch (e) {
            // ignore glob errors
        }
    }

    return null;
}

export async function rewriteImports(
    fileMap: Map<string, string>,
    config: ProjectConfig,
    outputDir: string // Added outputDir for lazy vendoring
): Promise<void> {
    let totalRewrites = 0;
    let lazyVendoredCount = 0;
    let unresolvedImports: string[] = [];
    let aliasNotRewritten: string[] = [];

    // We iterate over a snapshot of keys because we might add to fileMap during iteration!
    // Actually, we iterate over the files present in outputDir mostly, or fileMap entries.
    // Let's stick to fileMap entries. If we add to fileMap, we should process them too if needed?
    // The shared/vendor files might need rewriting too.
    // For now, let's process the initial set and any added ones?
    // Simpler: Process list of files currently in fileMap (snapshot). 
    // New vendored files are just copies, they might have their OWN imports? 
    // Ideally yes, we should recursively fix them.
    // For MVP, let's process the initial map. The "lazy vendored" files might still have broken imports 
    // but at least the main files point to them.
    // To do it right: use a queue or re-iterate? 
    // Let's just do one pass for now as requested.

    const filesToProcess = Array.from(fileMap.entries());

    for (const [originalAbs, destAbs] of filesToProcess) {
        if (!destAbs.match(/\.(ts|tsx|js|jsx)$/)) continue;
        if (!(await fs.pathExists(destAbs))) continue;

        const code = await fs.readFile(destAbs, 'utf-8');
        let ast;
        try {
            ast = parser.parse(code, {
                sourceType: 'module',
                plugins: ['typescript', 'jsx', 'classProperties', 'dynamicImport'],
            });
        } catch (e) {
            console.error(`Failed to parse ${destAbs}`, e);
            continue;
        }

        let modified = false;
        const nodesToUpdate: { value: string, node: any }[] = [];

        traverse(ast, {
            ImportDeclaration({ node }: { node: any }) {
                nodesToUpdate.push({ value: node.source.value, node: node.source });
            },
            ExportNamedDeclaration({ node }: { node: any }) {
                if (node.source) nodesToUpdate.push({ value: node.source.value, node: node.source });
            },
            ExportAllDeclaration({ node }: { node: any }) {
                nodesToUpdate.push({ value: node.source.value, node: node.source });
            },
            CallExpression({ node }: { node: any }) {
                if (node.callee.type === 'Import') {
                    const arg = node.arguments[0];
                    if (arg && arg.type === 'StringLiteral') {
                        nodesToUpdate.push({ value: arg.value, node: arg });
                    }
                }
            }
        });

        for (const item of nodesToUpdate) {
            const originalImport = item.value;

            // Try to resolve the import
            const resolvedAbs = await resolvePath(originalImport, originalAbs, config);

            if (resolvedAbs) {
                // Case 1: Already mapped
                if (fileMap.has(resolvedAbs)) {
                    const newTargetDest = fileMap.get(resolvedAbs)!;
                    let newRel = path.relative(path.dirname(destAbs), newTargetDest);
                    if (!newRel.startsWith('.')) newRel = './' + newRel;
                    newRel = newRel.replace(/\.(ts|tsx|js|jsx)$/, '');

                    if (newRel !== originalImport) {
                        // console.log(chalk.gray(`  Rewrite: ${originalImport} → ${newRel}`));
                        item.node.value = newRel;
                        modified = true;
                        totalRewrites++;
                    }
                }
                // Case 2: Resolved but NOT mapped -> Lazy Vendor It!
                else if (!resolvedAbs.includes('node_modules')) {
                    // It's a source file we missed!
                    // Determine where to put it: _vendor/src/...
                    // We try to keep structure relative to root if possible
                    const relFromRoot = path.relative(config.root, resolvedAbs);
                    // Avoid ".." in vendor path
                    const safeRel = relFromRoot.replace(/^\.\.\//g, '').replace(/\.\.\//g, '_/');
                    const vendorDest = path.join(outputDir, '_vendor/src', safeRel);

                    // Copy it
                    await fs.ensureDir(path.dirname(vendorDest));
                    await fs.copy(resolvedAbs, vendorDest);
                    fileMap.set(resolvedAbs, vendorDest);
                    lazyVendoredCount++;
                    console.log(chalk.magenta(`  🏥 Lazy Vendored: ${path.basename(resolvedAbs)}`));

                    // Now rewrite to it
                    let newRel = path.relative(path.dirname(destAbs), vendorDest);
                    if (!newRel.startsWith('.')) newRel = './' + newRel;
                    newRel = newRel.replace(/\.(ts|tsx|js|jsx)$/, '');

                    item.node.value = newRel;
                    modified = true;
                    totalRewrites++;
                }
                // Case 3: Node module node (ignore)
            }
            else if (!resolvedAbs && originalImport.startsWith('@/')) {
                // Alias that wasn't resolved even with fuzzy search
                aliasNotRewritten.push(`${originalImport} in ${path.relative(config.root, originalAbs)}`);
            }
        }

        if (modified) {
            const output = generate(ast, {}, code);
            await fs.writeFile(destAbs, output.code);
        }
    }

    console.log(chalk.green(`✓ Rewrote ${totalRewrites} imports`));
    if (lazyVendoredCount > 0) {
        console.log(chalk.magenta(`✓ Lazy vendored (healed) ${lazyVendoredCount} missing files`));
    }

    if (unresolvedImports.length > 0) {
        console.log(chalk.yellow(`⚠ ${unresolvedImports.length} unresolved imports:`));
        // ... (logging)
    }

    if (aliasNotRewritten.length > 0) {
        console.log(chalk.red(`\n❌ ${aliasNotRewritten.length} CRITICAL: Alias imports could NOT be resolved (even with scan):`));
        aliasNotRewritten.forEach(imp => console.log(chalk.red(`  - ${imp}`)));
    }
}

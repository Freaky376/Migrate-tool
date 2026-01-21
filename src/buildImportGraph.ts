import fs from 'fs-extra';
import path from 'path';
import * as parser from '@babel/parser';
import * as babelTraverse from '@babel/traverse';
import { ProjectConfig, ImportGraph, FileNode, ImportNode } from './types';

const traverse = (babelTraverse as any).default || babelTraverse;

// Extensions to try when resolving
const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.json', '.d.ts'];

async function resolvePath(
    source: string,
    importer: string,
    config: ProjectConfig
): Promise<string | null> {
    // 1. Handle Alias
    let candidatePath = source;

    // Simple alias replacement (naive implementation, needs robustness for globs in real world)
    // For this MVP, we assume standard "@/*" -> "src/*" mapping or similar simple prefix
    for (const alias in config.aliases) {
        const aliasPrefix = alias.replace('/*', '');
        if (source.startsWith(aliasPrefix)) {
            const target = config.aliases[alias][0].replace('/*', ''); // Take first target
            // Resolve relative to baseUrl or root
            const baseUrl = config.aliasBaseParams.baseUrl || '.';
            const resolvedAlias = path.resolve(config.root, baseUrl, target);
            candidatePath = source.replace(aliasPrefix, '');
            // If alias maps to a folder, we join it.
            // Example: @/components/Foo -> /app/src/components/Foo
            candidatePath = path.join(resolvedAlias, candidatePath);
            break;
        }
    }

    // 2. Resolve Relative vs Absolute
    let absPath = candidatePath;
    if (candidatePath.startsWith('.')) {
        absPath = path.resolve(path.dirname(importer), candidatePath);
    } else if (!path.isAbsolute(candidatePath)) {
        // If it's not relative and not absolute (and alias didn't catch it fully or it's node_module)
        // For now, if it's node_module, we might return null or a special indicator?
        // We return null to indicate it's not a local source file we can resolve trivially.
        // But wait, we might want to resolve it if it was an alias that turned into an absolute path.
        // If it's a bare specifier like "react", we return null (Process as External).
        if (candidatePath === source) return null; // Unchanged bare specifier
    }

    // 3. Try Extensions
    if (await fs.pathExists(absPath) && (await fs.stat(absPath)).isFile()) {
        return absPath;
    }

    for (const ext of EXTENSIONS) {
        const p = absPath + ext;
        if (await fs.pathExists(p) && (await fs.stat(p)).isFile()) return p;
    }

    // 4. Try Directory Index
    for (const ext of EXTENSIONS) {
        const p = path.join(absPath, `index${ext}`);
        if (await fs.pathExists(p) && (await fs.stat(p)).isFile()) return p;
    }

    return null;
}

export async function buildImportGraph(
    entryFile: string,
    config: ProjectConfig
): Promise<ImportGraph> {
    const graph: ImportGraph = {};
    const queue: string[] = [entryFile];
    const visited = new Set<string>();

    console.log(`Building import graph starting from: ${entryFile}`);
    let iteration = 0;

    while (queue.length > 0) {
        iteration++;
        const currentFile = queue.shift()!;
        if (visited.has(currentFile)) continue;
        visited.add(currentFile);

        // Skip non-source files (images, JSON, CSS, etc.)
        if (!currentFile.match(/\.(ts|tsx|js|jsx)$/)) {
            continue;
        }

        if (!(await fs.pathExists(currentFile))) {
            console.warn(`File not found: ${currentFile}`);
            continue;
        }

        if (iteration % 50 === 0) {
            console.log(`  Processed ${iteration} files, ${queue.length} in queue...`);
        }

        const content = await fs.readFile(currentFile, 'utf-8');
        let ast;
        try {
            ast = parser.parse(content, {
                sourceType: 'module',
                plugins: ['typescript', 'jsx', 'classProperties', 'dynamicImport'],
            });
        } catch (e) {
            // Silently skip parse errors for non-critical files
            continue;
        }

        const imports: ImportNode[] = [];

        traverse(ast, {
            ImportDeclaration({ node }: { node: any }) {
                imports.push({
                    source: node.source.value,
                    type: 'static',
                    absolutePath: null,
                    loc: node.loc?.start,
                });
            },
            ExportNamedDeclaration({ node }: { node: any }) {
                if (node.source) {
                    imports.push({
                        source: node.source.value,
                        type: 'static',
                        absolutePath: null,
                        loc: node.loc?.start,
                    });
                }
            },
            ExportAllDeclaration({ node }: { node: any }) {
                imports.push({
                    source: node.source.value,
                    type: 'static',
                    absolutePath: null,
                    loc: node.loc?.start,
                });
            },
            CallExpression({ node }: { node: any }) {
                // Dynamic import()
                if (node.callee.type === 'Import') {
                    const srcArgs = node.arguments[0];
                    if (srcArgs && srcArgs.type === 'StringLiteral') {
                        imports.push({
                            source: srcArgs.value,
                            type: 'dynamic',
                            absolutePath: null,
                            loc: node.loc?.start,
                        });
                    }
                }
            }
        });

        // Post-process resolvable imports
        for (const imp of imports) {
            if (imp.source.endsWith('.css') || imp.source.endsWith('.scss') || imp.source.endsWith('.sass')) {
                imp.type = 'css';
                continue;
            }

            // Try to resolve
            const resolved = await resolvePath(imp.source, currentFile, config);
            if (resolved) {
                imp.absolutePath = resolved;
                // Add to queue if:
                // 1. Not in node_modules
                // 2. Not already visited
                // 3. Is a source file
                if (!resolved.includes('node_modules') &&
                    !visited.has(resolved) &&
                    resolved.match(/\.(ts|tsx|js|jsx)$/)) {
                    queue.push(resolved);
                }
            }
        }

        graph[currentFile] = {
            id: currentFile,
            imports
        };
    }

    console.log(`✓ Built graph with ${Object.keys(graph).length} files`);
    return graph;
}

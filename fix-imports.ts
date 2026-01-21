#!/usr/bin/env node
/**
 * Emergency Post-Migration Import Fixer
 * 
 * This script fixes remaining @/ alias imports that weren't rewritten during migration.
 * It scans the output directory for @/ imports and rewrites them to correct relative paths.
 */

import fs from 'fs-extra';
import path from 'path';
import { glob, globSync } from 'glob';
import * as parser from '@babel/parser';
import * as babelTraverse from '@babel/traverse';
import * as babelGenerate from '@babel/generator';

const traverse = (babelTraverse as any).default || babelTraverse;
const generate = (babelGenerate as any).default || babelGenerate;

async function main() {
    const outputDir = process.argv[2];

    if (!outputDir) {
        console.error('Usage: node fix-imports.js <output-directory>');
        process.exit(1);
    }

    console.log(`🔧 Fixing remaining @/ imports in: ${outputDir}\n`);

    // 1. Build a map of all files in the output (including _vendor)
    const allFiles = globSync(`${outputDir}/**/*.{ts,tsx,js,jsx}`);
    const fileIndex = new Map<string, string>(); // filename -> absolute path

    for (const file of allFiles) {
        const basename = path.basename(file, path.extname(file));
        const relativePath = path.relative(outputDir, file);

        // Store with multiple keys for flexible matching
        fileIndex.set(basename, file);
        fileIndex.set(relativePath, file);
        fileIndex.set(file, file);
    }

    console.log(`📁 Indexed ${allFiles.length} files`);

    // 2. Find and fix @/ imports
    let totalFixed = 0;
    let filesModified = 0;

    for (const file of allFiles) {
        const code = await fs.readFile(file, 'utf-8');
        let ast;

        try {
            ast = parser.parse(code, {
                sourceType: 'module',
                plugins: ['typescript', 'jsx', 'classProperties', 'dynamicImport'],
            });
        } catch (e) {
            continue;
        }

        let modified = false;
        const nodesToFix: { node: any, originalImport: string, newImport: string }[] = [];

        traverse(ast, {
            ImportDeclaration({ node }: { node: any }) {
                if (node.source.value.startsWith('@/')) {
                    const fixed = findAndRewriteImport(node.source.value, file, outputDir, fileIndex);
                    if (fixed) {
                        nodesToFix.push({ node: node.source, originalImport: node.source.value, newImport: fixed });
                    }
                }
            },
            ExportNamedDeclaration({ node }: { node: any }) {
                if (node.source && node.source.value.startsWith('@/')) {
                    const fixed = findAndRewriteImport(node.source.value, file, outputDir, fileIndex);
                    if (fixed) {
                        nodesToFix.push({ node: node.source, originalImport: node.source.value, newImport: fixed });
                    }
                }
            },
            ExportAllDeclaration({ node }: { node: any }) {
                if (node.source.value.startsWith('@/')) {
                    const fixed = findAndRewriteImport(node.source.value, file, outputDir, fileIndex);
                    if (fixed) {
                        nodesToFix.push({ node: node.source, originalImport: node.source.value, newImport: fixed });
                    }
                }
            },
        });

        if (nodesToFix.length > 0) {
            for (const { node, originalImport, newImport } of nodesToFix) {
                console.log(`  ✓ ${path.relative(outputDir, file)}: ${originalImport} → ${newImport}`);
                node.value = newImport;
                totalFixed++;
            }

            const output = generate(ast, {}, code);
            await fs.writeFile(file, output.code);
            filesModified++;
            modified = true;
        }
    }

    console.log(`\n✨ Fixed ${totalFixed} imports in ${filesModified} files`);
}

function findAndRewriteImport(
    importPath: string,
    currentFile: string,
    outputDir: string,
    fileIndex: Map<string, string>
): string | null {
    // Remove @/ prefix and try to find the file
    const withoutAlias = importPath.replace(/^@\//, '');

    // Try multiple search strategies
    const searchPaths = [
        // 1. Direct match in _vendor
        path.join(outputDir, '_vendor/src', withoutAlias),
        // 2. With common extensions
        ...['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js', '/index.jsx']
            .map(ext => path.join(outputDir, '_vendor/src', withoutAlias + ext)),
    ];

    for (const searchPath of searchPaths) {
        if (fileIndex.has(searchPath) || fs.existsSync(searchPath)) {
            const targetFile = fileIndex.get(searchPath) || searchPath;
            let relPath = path.relative(path.dirname(currentFile), targetFile);

            // Ensure it starts with ./
            if (!relPath.startsWith('.')) {
                relPath = './' + relPath;
            }

            // Remove extension for imports
            relPath = relPath.replace(/\.(ts|tsx|js|jsx)$/, '');

            return relPath;
        }
    }

    return null;
}

main().catch(console.error);

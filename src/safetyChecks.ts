import fs from 'fs-extra';
import * as parser from '@babel/parser';
import * as babelTraverse from '@babel/traverse';

const traverse = (babelTraverse as any).default || babelTraverse;

export async function extractEnvVars(files: Set<string>): Promise<Set<string>> {
    const envVars = new Set<string>();

    for (const file of files) {
        if (!file.match(/\.(ts|tsx|js|jsx)$/)) continue;
        const content = await fs.readFile(file, 'utf-8');
        let ast;
        try {
            ast = parser.parse(content, {
                sourceType: 'module',
                plugins: ['typescript', 'jsx', 'classProperties', 'dynamicImport'],
            });
        } catch (e) {
            continue;
        }

        traverse(ast, {
            MemberExpression({ node }: { node: any }) {
                if (
                    node.object &&
                    node.object.type === 'MemberExpression' &&
                    node.object.object &&
                    node.object.object.type === 'Identifier' &&
                    node.object.object.name === 'process' &&
                    node.object.property &&
                    node.object.property.name === 'env'
                ) {
                    if (node.property && node.property.type === 'Identifier') {
                        envVars.add(node.property.name);
                    }
                }
            },
            // Handle destructured usage: const { API_URL } = process.env;
            VariableDeclarator({ node }: { node: any }) {
                if (
                    node.init &&
                    node.init.type === 'MemberExpression' &&
                    node.init.object &&
                    node.init.object.name === 'process' &&
                    node.init.property &&
                    node.init.property.name === 'env'
                ) {
                    if (node.id.type === 'ObjectPattern') {
                        node.id.properties.forEach((prop: any) => {
                            if (prop.key && prop.key.type === 'Identifier') {
                                envVars.add(prop.key.name);
                            }
                        });
                    }
                }
            }
        });
    }

    return envVars;
}

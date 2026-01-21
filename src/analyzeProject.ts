import fs from 'fs-extra';
import path from 'path';
import { ProjectConfig } from './types';

async function readJson(filePath: string): Promise<any> {
    try {
        if (await fs.pathExists(filePath)) {
            return await fs.readJson(filePath);
        }
    } catch (e) {
        // ignore error
    }
    return null;
}

export async function analyzeProject(projectRoot: string): Promise<ProjectConfig> {
    const packageJsonPath = path.join(projectRoot, 'package.json');
    const packageJson = await readJson(packageJsonPath);

    // Detect Framework
    let framework: ProjectConfig['framework'] = 'unknown';
    if (packageJson) {
        const deps = { ...packageJson.dependencies, ...packageJson.devDependencies };
        if (deps['next']) framework = 'nextjs';
        else if (deps['vite']) framework = 'vite';
        else if (deps['react-scripts']) framework = 'react-scripts';
    }

    // Detect Typescript & Aliases
    const tsConfigPath = path.join(projectRoot, 'tsconfig.json');
    const jsConfigPath = path.join(projectRoot, 'jsconfig.json');

    let tsConfig = await readJson(tsConfigPath);
    let jsConfig = await readJson(jsConfigPath);

    const activeConfig = tsConfig || jsConfig;
    const usesTypescript = !!tsConfig;

    const aliases: Record<string, string[]> = {};
    let baseUrl = '.';

    if (activeConfig && activeConfig.compilerOptions) {
        Object.assign(aliases, activeConfig.compilerOptions.paths || {});
        if (activeConfig.compilerOptions.baseUrl) {
            baseUrl = activeConfig.compilerOptions.baseUrl;
        }
    }

    return {
        root: projectRoot,
        framework,
        usesTypescript,
        aliases,
        aliasBaseParams: {
            baseUrl
        }
    };
}

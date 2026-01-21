import fs from 'fs-extra';
import path from 'path';
import { execSync } from 'child_process';
import chalk from 'chalk';
import { detectPackageManager } from './packageManager';

export interface PackageInstallResult {
    success: boolean;
    packagesInstalled: string[];
    errors: string[];
}

/**
 * Normalize an import path to a package name.
 * Examples:
 *   - "@mui/material/Button" -> "@mui/material"
 *   - "react-query/core" -> "react-query"
 *   - "lodash" -> "lodash"
 *   - "@types/node" -> "@types/node"
 */
function normalizePackageName(importPath: string): string {
    // Handle scoped packages (@scope/package)
    if (importPath.startsWith('@')) {
        const parts = importPath.split('/');
        // @scope/package or @scope/package/subpath
        if (parts.length >= 2) {
            return `${parts[0]}/${parts[1]}`;
        }
        return importPath;
    }

    // Regular packages: just take the first part before any slash
    const parts = importPath.split('/');
    return parts[0];
}

/**
 * Read the source project's package.json to get version specs
 */
async function getSourceVersions(projectRoot: string): Promise<Record<string, string>> {
    const packageJsonPath = path.join(projectRoot, 'package.json');
    const versions: Record<string, string> = {};

    try {
        if (await fs.pathExists(packageJsonPath)) {
            const pkg = await fs.readJson(packageJsonPath);

            // Merge all dependency types
            const allDeps = {
                ...(pkg.dependencies || {}),
                ...(pkg.devDependencies || {}),
                ...(pkg.peerDependencies || {}),
            };

            for (const [name, version] of Object.entries(allDeps)) {
                versions[name] = version as string;
            }
        }
    } catch (e) {
        console.warn(chalk.yellow(`   ⚠️ Could not read source package.json: ${e}`));
    }

    return versions;
}

/**
 * Install packages in the output directory
 */
export async function installPackages(
    npmPackages: Set<string>,
    outputDir: string,
    projectRoot: string
): Promise<PackageInstallResult> {
    const result: PackageInstallResult = {
        success: true,
        packagesInstalled: [],
        errors: [],
    };

    if (npmPackages.size === 0) {
        console.log(chalk.gray('   No NPM packages to install'));
        return result;
    }

    // File extensions to skip (not NPM packages)
    const skipExtensions = ['.json', '.css', '.scss', '.sass', '.less', '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.woff', '.woff2', '.ttf', '.eot'];

    // 1. Normalize all import paths to package names
    const packageNames = new Set<string>();
    for (const importPath of npmPackages) {
        // Skip file imports (assets, styles, etc.)
        const hasExtension = skipExtensions.some(ext => importPath.endsWith(ext));
        if (hasExtension) {
            continue;
        }

        const pkgName = normalizePackageName(importPath);
        // Skip built-in node modules and relative imports
        if (!pkgName.startsWith('.') && !pkgName.startsWith('/')) {
            packageNames.add(pkgName);
        }
    }

    console.log(chalk.cyan(`   Found ${packageNames.size} unique packages to install`));

    // 2. Get version specs from source project
    const sourceVersions = await getSourceVersions(projectRoot);

    // 3. Build dependencies object with versions
    const dependencies: Record<string, string> = {};
    for (const pkgName of packageNames) {
        if (sourceVersions[pkgName]) {
            dependencies[pkgName] = sourceVersions[pkgName];
            console.log(chalk.gray(`     ${pkgName}@${sourceVersions[pkgName]}`));
        } else {
            // Use latest if version not found
            dependencies[pkgName] = '*';
            console.log(chalk.yellow(`     ${pkgName}@* (version not found in source)`));
        }
        result.packagesInstalled.push(pkgName);
    }

    // 4. Create or update package.json in output directory
    const outputPackageJsonPath = path.join(outputDir, 'package.json');
    let existingPackageJson: any = {};

    if (await fs.pathExists(outputPackageJsonPath)) {
        try {
            existingPackageJson = await fs.readJson(outputPackageJsonPath);
        } catch (e) {
            // If it exists but can't be read, start fresh
        }
    }

    const newPackageJson = {
        name: existingPackageJson.name || 'migrated-feature',
        version: existingPackageJson.version || '1.0.0',
        private: true,
        dependencies: {
            ...(existingPackageJson.dependencies || {}),
            ...dependencies,
        },
        devDependencies: existingPackageJson.devDependencies || {},
    };

    await fs.writeJson(outputPackageJsonPath, newPackageJson, { spaces: 2 });
    console.log(chalk.green(`   ✓ Created package.json with ${Object.keys(dependencies).length} dependencies`));

    // 5. Detect and Run Package Manager
    const pmInfo = await detectPackageManager(projectRoot);
    console.log(chalk.cyan(`   Detected Package Manager: ${pmInfo.name}`));
    console.log(chalk.cyan(`   Running ${pmInfo.installCommand}...`));

    try {
        execSync(pmInfo.installCommand, {
            cwd: outputDir,
            stdio: 'pipe',
            timeout: 300000, // 5 minute timeout
        });
        console.log(chalk.green(`   ✓ ${pmInfo.name} install completed successfully`));
    } catch (e: any) {
        result.success = false;
        const errorMessage = e.stderr?.toString() || e.message || 'Unknown error';
        result.errors.push(errorMessage);
        console.error(chalk.red(`   ✗ ${pmInfo.name} install failed: ${errorMessage.slice(0, 200)}`));
    }

    return result;
}


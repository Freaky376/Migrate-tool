import fs from 'fs-extra';
import path from 'path';
import { execSync } from 'child_process';

export type PackageManager = 'npm' | 'yarn' | 'pnpm';

export interface PackageManagerInfo {
    name: PackageManager;
    installCommand: string;
    lockFile: string;
}

export async function detectPackageManager(projectRoot: string): Promise<PackageManagerInfo> {
    const lockFiles: Record<string, PackageManager> = {
        'pnpm-lock.yaml': 'pnpm',
        'yarn.lock': 'yarn',
        'package-lock.json': 'npm'
    };

    for (const [file, pm] of Object.entries(lockFiles)) {
        if (await fs.pathExists(path.join(projectRoot, file))) {
            return getPackageManagerInfo(pm);
        }
    }

    // Default to npm if no lockfile found
    return getPackageManagerInfo('npm');
}

export function getPackageManagerInfo(name: PackageManager): PackageManagerInfo {
    switch (name) {
        case 'pnpm':
            return {
                name: 'pnpm',
                installCommand: 'pnpm install',
                lockFile: 'pnpm-lock.yaml'
            };
        case 'yarn':
            return {
                name: 'yarn',
                installCommand: 'yarn install',
                lockFile: 'yarn.lock'
            };
        case 'npm':
        default:
            return {
                name: 'npm',
                installCommand: 'npm install',
                lockFile: 'package-lock.json'
            };
    }
}

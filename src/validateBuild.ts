import fs from 'fs-extra';
import path from 'path';
import { exec } from 'child_process';
import util from 'util';

const execAsync = util.promisify(exec);

export async function validateBuild(outputDir: string): Promise<{ success: boolean; output: string }> {
    try {
        // Create a temporary tsconfig for validation if one doesn't exist
        const tsConfigPath = path.join(outputDir, 'tsconfig.json');
        if (!await fs.pathExists(tsConfigPath)) {
            const minimalConfig = {
                compilerOptions: {
                    target: "es5",
                    module: "commonjs",
                    strict: true,
                    skipLibCheck: true,
                    jsx: "react",
                    esModuleInterop: true
                },
                include: ["**/*"]
            };
            await fs.writeJson(tsConfigPath, minimalConfig, { spaces: 2 });
        }

        // Run tsc
        // We assume typescript is available in the environment or simple check
        await execAsync('npx tsc --noEmit', { cwd: outputDir });
        return { success: true, output: 'TypeScript check passed.' };
    } catch (e: any) {
        return { success: false, output: e.stdout || e.message };
    }
}

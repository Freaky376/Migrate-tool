import fs from 'fs-extra';
import path from 'path';
import { ClassificationResult } from './types';

export async function generateReport(
    result: ClassificationResult,
    blockedEnvVars: Set<string>,
    outputDir: string
): Promise<void> {
    const reportPath = path.join(outputDir, 'MIGRATION_REPORT.md');

    let md = '# Migration Report\n\n';

    md += '## Dependency Summary\n';
    md += `- **Local Files**: ${result.local.size}\n`;
    md += `- **Vendored Files**: ${result.vendor.size}\n`;
    md += `- **NPM Packages**: ${result.npm.size}\n`;
    md += `- **Blocked Imports**: ${result.blocked.size}\n`;

    md += '\n## NPM Packages Used\n';
    result.npm.forEach(pkg => md += `- ${pkg}\n`);

    if (result.blocked.size > 0) {
        md += '\n## ⚠️ Blocked / Forbidden Imports\n';
        result.blocked.forEach((reason, source) => {
            md += `- **${source}**: ${reason}\n`;
        });
    }

    if (blockedEnvVars.size > 0) {
        md += '\n## 🌍 Environment Variables Detected\n';
        md += 'Ensure these are provided in the new environment:\n';
        blockedEnvVars.forEach(env => md += `- \`process.env.${env}\`\n`);
    }

    md += '\n## Manual Actions Required\n';
    md += '- [ ] Review `_vendor` folder for logic compatibility.\n';
    md += '- [ ] Install necessary NPM packages in consumer.\n';
    md += '- [ ] Configure Environment Variables.\n';

    await fs.writeFile(reportPath, md);
    console.log(`Report generated at ${reportPath}`);
}

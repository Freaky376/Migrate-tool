#!/usr/bin/env node
import { Command } from 'commander';
import path from 'path';
import fs from 'fs-extra';
import chalk from 'chalk';

import { analyzeProject } from './analyzeProject';
import { buildImportGraph } from './buildImportGraph';
import { classifyImports } from './classifyImports';
import { vendorDependencies } from './vendorDependencies';
import { rewriteImports } from './rewriteImports';
import { extractEnvVars } from './safetyChecks';
import { validateBuild } from './validateBuild';
import { generateReport } from './generateReport';
import { installPackages } from './installPackages';

const program = new Command();

program
    .name('migrate-feature')
    .description('Extract a self-contained microfrontend feature from a monorepo')
    .requiredOption('-i, --input <path>', 'Path to the feature directory (e.g., src/features/Dashboard)')
    .requiredOption('-o, --output <path>', 'Output directory for the microfrontend')
    .option('--project-root <path>', 'Root of the monorepo (default: current dir)', process.cwd())
    .option('--skip-install', 'Skip automatic NPM package installation', false)
    .action(async (options) => {
        const featureDir = path.resolve(options.input);
        const outputDir = path.resolve(options.output);
        const projectRoot = path.resolve(options.projectRoot);

        console.log(chalk.blue(`🚀 Starting migration for: ${featureDir}`));
        console.log(chalk.gray(`   Project Root: ${projectRoot}`));
        console.log(chalk.gray(`   Output: ${outputDir}`));

        // 1. Analyze
        console.log(chalk.yellow('\nPhase 1: Analyzing Project...'));
        const config = await analyzeProject(projectRoot);
        if (config.framework !== 'unknown') {
            console.log(chalk.green(`   Detected Framework: ${config.framework}`));
        }
        console.log(chalk.cyan(`   Aliases found: ${Object.keys(config.aliases).length}`));

        // 2. Build Complete Dependency Graph
        console.log(chalk.yellow('\nPhase 2: Building Complete Dependency Graph...'));
        console.log(chalk.gray('   This will recursively scan ALL imports until no new files are found...'));

        const glob = require('glob');
        const featureFiles = glob.sync(`${featureDir}/**/*.{ts,tsx,js,jsx}`);

        if (featureFiles.length === 0) {
            console.error(chalk.red('❌ No source files found in input directory!'));
            process.exit(1);
        }

        console.log(chalk.cyan(`   Starting with ${featureFiles.length} feature files`));

        // Build ONE complete graph from all entry points
        let completeGraph: any = {};
        let totalFilesScanned = 0;

        for (const file of featureFiles) {
            const g = await buildImportGraph(file, config);
            // Merge graphs
            for (const [key, value] of Object.entries(g)) {
                if (!completeGraph[key]) {
                    completeGraph[key] = value;
                    totalFilesScanned++;
                }
            }
        }

        console.log(chalk.green(`✓ Scanned ${totalFilesScanned} total files (including all dependencies)`));

        // 3. Classify
        console.log(chalk.yellow('\nPhase 3: Classifying Dependencies...'));
        const classification = classifyImports(completeGraph, featureDir, config);
        console.log(chalk.cyan(`   Local: ${classification.local.size}, Vendor: ${classification.vendor.size}, NPM: ${classification.npm.size}`));

        if (classification.blocked.size > 0) {
            console.log(chalk.red(`   ⚠️  Blocked: ${classification.blocked.size}`));
        }

        // 4. Copy Local Files
        console.log(chalk.yellow('\nPhase 4: Copying Feature Files...'));
        await fs.ensureDir(outputDir);
        const fileMap = new Map<string, string>();

        for (const file of classification.local) {
            const rel = path.relative(featureDir, file);
            const dest = path.join(outputDir, rel);
            await fs.copy(file, dest);
            fileMap.set(file, dest);
        }
        console.log(chalk.green(`✓ Copied ${classification.local.size} feature files`));

        // 5. Vendor Shared
        console.log(chalk.yellow('\nPhase 5: Vendoring Shared Dependencies...'));
        const vendorRes = await vendorDependencies(classification.vendor, outputDir, config);
        for (const [orig, dest] of vendorRes.pathMap) {
            fileMap.set(orig, dest);
        }
        console.log(chalk.green(`✓ Vendored ${classification.vendor.size} shared files`));

        // 6. Rewrite Imports
        console.log(chalk.yellow('\nPhase 6: Rewriting Imports...'));
        await rewriteImports(fileMap, config, outputDir);

        // 7. Safety & Env vars
        console.log(chalk.yellow('\nPhase 7: Safety Checks...'));
        const allDestFiles = new Set(fileMap.values());
        const envVars = await extractEnvVars(allDestFiles);
        if (envVars.size > 0) {
            console.log(chalk.cyan(`   Found ${envVars.size} environment variables`));
        }

        // 8. Validate
        console.log(chalk.yellow('\nPhase 8: Validating Build...'));
        const valRes = await validateBuild(outputDir);
        if (!valRes.success) {
            console.warn(chalk.yellow('⚠️  Verification Warning:'));
            console.warn(chalk.gray(valRes.output));
        } else {
            console.log(chalk.green('✅ Verification Passed (TSC Clean)'));
        }

        // 8.5 Install Packages
        if (!options.skipInstall) {
            console.log(chalk.yellow('\nPhase 8.5: Installing NPM Packages...'));
            const installRes = await installPackages(classification.npm, outputDir, projectRoot);
            if (!installRes.success) {
                console.warn(chalk.yellow('   ⚠️ Some packages may not have installed correctly'));
            }
        } else {
            console.log(chalk.gray('\nPhase 8.5: Skipping package installation (--skip-install)'));
        }

        // 9. Report
        console.log(chalk.yellow('\nPhase 9: Generating Report...'));
        await generateReport(classification, envVars, outputDir);

        console.log(chalk.green(`\n✨ Migration Complete!`));
        console.log(chalk.cyan(`📁 Output: ${outputDir}`));
        console.log(chalk.cyan(`📊 Report: ${path.join(outputDir, 'MIGRATION_REPORT.md')}`));
        console.log(chalk.gray(`\n💡 Next steps:`));
        console.log(chalk.gray(`   1. Review the migration report`));
        if (options.skipInstall) {
            console.log(chalk.gray(`   2. Install NPM packages listed in the report`));
            console.log(chalk.gray(`   3. Configure environment variables`));
            console.log(chalk.gray(`   4. Test the extracted feature`));
        } else {
            console.log(chalk.gray(`   2. Configure environment variables`));
            console.log(chalk.gray(`   3. Test the extracted feature`));
        }
    });

program.parse(process.argv);

#!/usr/bin/env node
import { Command } from 'commander';
import path from 'path';
import fs from 'fs-extra';
import chalk from 'chalk';
import prompts from 'prompts';
import figlet from 'figlet';

import { analyzeProject } from './analyzeProject';
import { buildImportGraph } from './buildImportGraph';
import { classifyImports } from './classifyImports';
import { vendorDependencies } from './vendorDependencies';
import { rewriteImports } from './rewriteImports';
import { extractEnvVars } from './safetyChecks';
import { validateBuild } from './validateBuild';
import { generateReport } from './generateReport';
import { installPackages } from './installPackages';
import { loadConfig } from './config';
import { Logger } from './logger';
import { runConcurrent } from './utils';

const program = new Command();

program
    .name('autolift')
    .description('Extract a self-contained microfrontend feature from a monorepo')
    .version('1.1.0');

program
    .command('init')
    .description('Initialize a configuration file')
    .action(async () => {
        console.log(chalk.blue(figlet.textSync('AUTOLIFT by jhon', { horizontalLayout: 'full' })));
        const response = await prompts([
            {
                type: 'text',
                name: 'input',
                message: 'Where is your feature located? (e.g., src/features/Dashboard)',
            },
            {
                type: 'text',
                name: 'output',
                message: 'Where should the microfrontend be created?',
            },
            {
                type: 'text',
                name: 'projectRoot',
                message: 'What is the project root?',
                initial: process.cwd()
            }
        ]);

        if (!response.input || !response.output) {
            console.log(chalk.red('✖ Operation cancelled.'));
            return;
        }

        const configContent = `module.exports = {
    input: '${response.input}',
    output: '${response.output}',
    projectRoot: '${response.projectRoot}',
};
`;
        await fs.writeFile('autolift.config.js', configContent);
        console.log(chalk.green('✅ autolift.config.js created!'));
    });

program
    .command('run', { isDefault: true })
    .description('Run the migration')
    .option('-i, --input <path>', 'Path to the feature directory')
    .option('-o, --output <path>', 'Output directory for the microfrontend')
    .option('--project-root <path>', 'Root of the monorepo')
    .option('--skip-install', 'Skip automatic NPM package installation')
    .option('--verbose', 'Show verbose output')
    .action(async (options) => {
        console.log(chalk.blue(figlet.textSync('AUTOLIFT by jhon', { horizontalLayout: 'full' })));
        const logger = new Logger(options.verbose);

        // 1. Load Config
        const config = await loadConfig();

        // 2. Merge options
        const input = options.input || config.input;
        const output = options.output || config.output;
        const projectRootRaw = options.projectRoot || config.projectRoot || process.cwd();
        const skipInstall = options.skipInstall ?? config.skipInstall ?? false;

        // 3. Interactive prompt if missing args
        let featureDirStr = input;
        let outputDirStr = output;

        if (!featureDirStr || !outputDirStr) {
            logger.info('Missing arguments, entering interactive mode...');
            const response = await prompts([
                {
                    type: input ? null : 'text',
                    name: 'input',
                    message: 'Path to the feature directory:',
                },
                {
                    type: output ? null : 'text',
                    name: 'output',
                    message: 'Output directory:',
                }
            ]);

            if (!featureDirStr) featureDirStr = response.input;
            if (!outputDirStr) outputDirStr = response.output;
        }

        if (!featureDirStr || !outputDirStr) {
            logger.fail('Input and Output are required.');
            process.exit(1);
        }

        const featureDir = path.resolve(featureDirStr);
        const outputDir = path.resolve(outputDirStr);
        const projectRoot = path.resolve(projectRootRaw);

        console.log(chalk.cyan(`\n🚀 Starting migration`));
        console.log(chalk.gray(`   Feature: ${featureDir}`));
        console.log(chalk.gray(`   Output:  ${outputDir}`));

        try {
            // 1. Analyze
            logger.start('Analyzing Project...');
            const projectConfig = await analyzeProject(projectRoot);
            logger.succeed(`Analyzed Project (${projectConfig.framework})`);


            // 2. Build Graph
            logger.start('Building Dependency Graph...');
            const glob = require('glob');
            const featureFiles = glob.sync(`${featureDir}/**/*.{ts,tsx,js,jsx}`);

            if (featureFiles.length === 0) {
                logger.fail('No source files found in input directory!');
                process.exit(1);
            }

            let completeGraph: any = {};
            let totalFilesScanned = 0;

            await runConcurrent(featureFiles, 10, async (file: any) => {
                const g = await buildImportGraph(file, projectConfig);
                for (const [key, value] of Object.entries(g)) {
                    if (!completeGraph[key]) {
                        completeGraph[key] = value;
                        totalFilesScanned++;
                    }
                }
            });
            logger.succeed(`Built Graph (${totalFilesScanned} files)`);

            // 3. Classify
            logger.start('Classifying Dependencies...');
            const classification = classifyImports(completeGraph, featureDir, projectConfig);
            logger.succeed(`Classified (Local: ${classification.local.size}, Vendor: ${classification.vendor.size}, NPM: ${classification.npm.size})`);

            if (classification.blocked.size > 0) {
                logger.warn(`Blocked imports: ${classification.blocked.size}`);
            }

            // 4. Copy Local
            logger.start('Copying Feature Files...');
            await fs.ensureDir(outputDir);
            const fileMap = new Map<string, string>();

            await runConcurrent(Array.from(classification.local), 20, async (file) => {
                const rel = path.relative(featureDir, file);
                const dest = path.join(outputDir, rel);
                await fs.copy(file, dest);
                fileMap.set(file, dest);
            });
            logger.succeed(`Copied ${classification.local.size} files`);

            // 5. Vendor Shared
            logger.start('Vendoring Shared Dependencies...');
            const vendorRes = await vendorDependencies(classification.vendor, outputDir, projectConfig);
            for (const [orig, dest] of vendorRes.pathMap) {
                fileMap.set(orig, dest);
            }
            logger.succeed(`Vendored ${classification.vendor.size} files`);

            // 6. Rewrite Imports
            logger.start('Rewriting Imports...');
            const newDeps = await rewriteImports(fileMap, projectConfig, outputDir);
            newDeps.forEach(dep => classification.npm.add(dep));
            logger.succeed(`Rewrote Imports (Added ${newDeps.length} new deps)`);

            // 7. Safety
            logger.start('Running Safety Checks...');
            const allDestFiles = new Set(fileMap.values());
            const envVars = await extractEnvVars(allDestFiles);
            logger.succeed('Safety Checks Complete');

            // 8. Validate
            logger.start('Validating Build...');
            const valRes = await validateBuild(outputDir);
            if (!valRes.success) {
                logger.warn('Validation Warning: TSC errors found');
                logger.debug(valRes.output);
            } else {
                logger.succeed('Validation Passed');
            }

            // 9. Install Packages
            // 9. Install Packages
            if (!skipInstall) {
                logger.start('Installing Packages...');
                const installRes = await installPackages(classification.npm, outputDir, projectRoot);
                if (installRes.success) {
                    logger.succeed('Packages Installed');
                } else {
                    logger.warn('Package Installation had errors');
                    installRes.errors.forEach(e => logger.debug(e));
                }
            } else {
                logger.info('Skipping Package Install');
            }

            // 10. Report
            logger.start('Generating Report...');
            await generateReport(classification, envVars, outputDir);
            logger.succeed('Report Generated');

            console.log(chalk.green(`\n✨ Migration Complete!`));
            console.log(chalk.cyan(`📁 Output: ${outputDir}`));
            console.log(chalk.cyan(`📊 Report: ${path.join(outputDir, 'MIGRATION_REPORT.md')}`));

        } catch (error: any) {
            logger.fail(`Migration failed: ${error.message}`);
            if (options.verbose) {
                console.error(error);
            }
            process.exit(1);
        }
    });

program.parse(process.argv);

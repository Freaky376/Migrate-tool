import chalk from 'chalk';
import ora, { Ora } from 'ora';

export class Logger {
    private spinner: Ora | null = null;
    private verbose: boolean = false;

    constructor(verbose: boolean = false) {
        this.verbose = verbose;
    }

    start(text: string) {
        if (this.spinner) {
            this.spinner.text = text;
        } else {
            this.spinner = ora(text).start();
        }
    }

    succeed(text: string) {
        if (this.spinner) {
            this.spinner.succeed(text);
            this.spinner = null;
        } else {
            console.log(chalk.green(`✓ ${text}`));
        }
    }

    fail(text: string) {
        if (this.spinner) {
            this.spinner.fail(text);
            this.spinner = null;
        } else {
            console.error(chalk.red(`✗ ${text}`));
        }
    }

    warn(text: string) {
        if (this.spinner) {
            this.spinner.warn(text);
            // Spinner stops on warn usually, but we might want to keep it going or restart?
            // standard ora behavior is it stops.
            this.spinner = null;
        } else {
            console.warn(chalk.yellow(`⚠️ ${text}`));
        }
    }

    info(text: string) {
        if (this.spinner) {
            this.spinner.info(text);
            this.spinner = null;
        } else {
            console.info(chalk.blue(`ℹ ${text}`));
        }
    }

    log(text: string) {
        if (this.spinner) {
            this.spinner.stop();
            console.log(text);
            this.spinner.start();
        } else {
            console.log(text);
        }
    }

    // For verbose logs that shouldn't interrupt the spinner unless verbose is on
    debug(text: string) {
        if (this.verbose) {
            this.log(chalk.gray(text));
        }
    }
}

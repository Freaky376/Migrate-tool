# Migrate Tool

A powerful CLI tool to extract self-contained microfrontend features from a monorepo.

## Features

- **Interactive Mode**: Guided setup if you don't know the arguments.
- **Config Support**: Save your preferences in `migrate.config.js`.
- **Smart Detection**: Automatically detects `pnpm`, `yarn`, or `npm`.
- **Performance**: Concurrent processing for fast migration.
- **Dependency Analysis**: Builds a complete import graph to ensure no file is left behind.

## Installation

```bash
# Install dependencies
npm install

# Build the tool
npm run build

# Link globally (optional)
npm link
```

## Usage

### 1. Interactive Mode (Recommended)
Simply run the tool without arguments to start the wizard:
```bash
migrate-feature
# or if running from source:
node dist/index.js
```

### 2. using Configuration File
Initialize a config file:
```bash
migrate-feature init
```
This creates `migrate.config.js` in your current directory. Then just run:
```bash
migrate-feature run
```

### 3. CLI Arguments
You can still use standard flags (overrides config):
```bash
migrate-feature --input ./src/features/Dashboard --output ./extracted-dashboard
```

| Option | Description |
|--------|-------------|
| `-i, --input <path>` | Path to the feature directory (source) |
| `-o, --output <path>` | Output directory for the microfrontend |
| `--project-root <path>` | Root of the monorepo (default: cwd) |
| `--skip-install` | Skip automatic package installation |
| `--verbose` | Show verbose logs |

## Troubleshooting

### "Permission denied" during installation
If you see `EACCES: permission denied` when running `npm link`, you likely need administrative privileges:
```bash
sudo npm link
```

### Alternative to Linking
If you don't want to use `sudo` or link globally, you can create an alias in your `.zshrc` or `.bashrc`:
```bash
alias migrate-feature='node /abs/path/to/migrate-tool/dist/index.js'
```

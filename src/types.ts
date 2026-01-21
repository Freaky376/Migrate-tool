export interface ProjectConfig {
    root: string;
    framework: 'nextjs' | 'vite' | 'react-scripts' | 'unknown';
    usesTypescript: boolean;
    aliases: Record<string, string[]>;
    aliasBaseParams: {
        baseUrl?: string;
    };
}

export interface AnalysisResult {
    config: ProjectConfig;
}

export interface ImportNode {
    source: string;
    absolutePath: string | null;
    type: 'static' | 'dynamic' | 'css' | 'asset' | 'unknown';
    loc?: { line: number; column: number };
}

export interface FileNode {
    id: string; // absolute path
    imports: ImportNode[];
}

export type ImportGraph = Record<string, FileNode>;

export interface ClassificationResult {
    local: Set<string>;   // Files belonging to the feature
    vendor: Set<string>;  // Internal shared files to be vendored
    npm: Set<string>;     // External packages
    blocked: Map<string, string>; // Blocked imports (source -> reason)
}

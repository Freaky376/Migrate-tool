import { cosmiconfig } from 'cosmiconfig';

export interface MigrateConfig {
    input?: string;
    output?: string;
    projectRoot?: string;
    skipInstall?: boolean;
}

export async function loadConfig(): Promise<MigrateConfig> {
    const explorer = cosmiconfig('autolift');
    try {
        const result = await explorer.search();
        if (result && !result.isEmpty) {
            return result.config as MigrateConfig;
        }
    } catch (e) {
        // ignore error
    }
    return {};
}

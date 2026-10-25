export interface MigrationRow { migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }
export function migrationGaps(expected: string[], rows: MigrationRow[]): { pending: string[]; failed: string[]; unknown: string[] };
export function shippedMigrations(dir: string): string[];
export function startupMode(env: Record<string, string | undefined>): 'verify' | 'deploy';

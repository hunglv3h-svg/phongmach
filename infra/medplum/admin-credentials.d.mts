export declare const ADMIN_EMAIL: string;
export declare function parseEnv(text: string): Record<string, string>;
export declare function findStackEnv(baseUrl: string, files?: string[]): { file: string; env: Record<string, string> } | undefined;
export declare function adminCredentials(baseUrl?: string, files?: string[]): { email: string; password: string };

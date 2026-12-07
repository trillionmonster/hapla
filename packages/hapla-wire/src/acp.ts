/** ACP v1 state exposed by the worker. Opaque native IDs must survive round trips. */
export type AcpChoice = { value: string; name: string; description?: string | null };
export type AcpConfigOption = {
    id: string; name: string; description?: string | null; category?: string | null;
    type: 'select' | 'boolean'; currentValue: string | boolean;
    options?: Array<AcpChoice | { group: string; name: string; options: AcpChoice[] }>;
};
export type AcpPermissionMode = 'default' | 'yolo';
export type AcpSessionState = {
    sessionId: string;
    protocolVersion: 1;
    configOptions: AcpConfigOption[];
    modes?: { currentModeId: string; availableModes: Array<{ id: string; name: string; description?: string | null }> };
    commands: Array<{ name: string; description: string; input?: { hint: string } | null }>;
    capabilities: Record<string, unknown>;
    busy: boolean;
    closed?: boolean;
    followupMode?: 'queue' | 'steer' | 'replace';
    inputCapabilities?: { queue: boolean; replace: boolean; sideChats: boolean };
    queuedCount?: number;
    permissionMode?: AcpPermissionMode;
};

export function acpChoices(option: AcpConfigOption): AcpChoice[] {
    return (option.options ?? []).flatMap(row => 'group' in row ? row.options : [row]);
}

export function validateAcpConfigValue(option: AcpConfigOption, value: unknown): value is string | boolean {
    return option.type === 'boolean' ? typeof value === 'boolean'
        : typeof value === 'string' && acpChoices(option).some(row => row.value === value);
}

/** Native setup available before submitting the first prompt. */
export type AcpConfiguration = Pick<AcpSessionState, 'configOptions' | 'modes' | 'permissionMode'>;

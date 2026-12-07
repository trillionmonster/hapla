import { AcpConnection, AcpRpcError } from './AcpConnection';
import { validateAcpConfigValue, type AcpSessionState } from '@hapla/wire';

export class AcpAgent {
    readonly connection = new AcpConnection();
    state: AcpSessionState = { sessionId: '', protocolVersion: 1, configOptions: [], commands: [], capabilities: {}, busy: false };
    onState: () => void = () => {};
    onUpdate: (update: any) => void = () => {};
    onPermission: (params: any, id: string | number) => Promise<unknown> = async () => ({ outcome: { outcome: 'cancelled' } });
    onElicitation: (params: any) => Promise<unknown> = async () => ({ action: 'cancel' });
    onClose: (error: Error) => void = () => {};
    private loading = false;
    private closed = false;
    private defaults = new Map<string, string | boolean>();

    constructor() {
        this.connection.onNotification = (method, params) => {
            if (method !== 'session/update' || !params?.update) return;
            // History replay during load is already present in Hapla's durable history.
            if (this.state.sessionId && params.sessionId !== this.state.sessionId) return;
            const update = params.update;
            if (update.sessionUpdate === 'config_option_update') this.state.configOptions = update.configOptions;
            if (update.sessionUpdate === 'available_commands_update') this.state.commands = update.availableCommands;
            if (update.sessionUpdate === 'current_mode_update' && this.state.modes) this.state.modes.currentModeId = update.currentModeId;
            if (['config_option_update', 'available_commands_update', 'current_mode_update'].includes(update.sessionUpdate)) this.onState();
            if (!this.loading) this.onUpdate(update);
        };
        this.connection.onRequest = async (method, params, id) => {
            if (params?.sessionId !== this.state.sessionId || !this.state.sessionId) throw new AcpRpcError(-32002, 'Unknown ACP session');
            if (method === 'session/request_permission') return this.onPermission(params, id);
            if (method === 'elicitation/create' && params.mode === 'form') return this.onElicitation(params);
            throw new AcpRpcError(-32601, 'Client capability not supported');
        };
        this.connection.onClose = error => this.onClose(error);
    }

    async open(options: { command: string; args?: string[]; cwd: string; mcpServers?: unknown[]; resumeId?: string; restored?: AcpSessionState }) {
        this.connection.start(options.command, ['acp', ...(options.args ?? [])], options.cwd);
        const initialized = await this.connection.request('initialize', {
            protocolVersion: 1,
            clientInfo: { name: 'hapla', title: 'Hapla', version: '1' },
            clientCapabilities: { session: { configOptions: { boolean: {} } }, plan: {}, elicitation: { form: {} } },
        });
        if (initialized.protocolVersion !== 1) throw new Error(`Unsupported ACP protocol version: ${initialized.protocolVersion}`);
        this.state.capabilities = initialized.agentCapabilities ?? {};
        const setup = { cwd: options.cwd, mcpServers: options.mcpServers ?? [] };
        let result: any;
        if (options.resumeId) {
            this.state.sessionId = options.resumeId;
            const capabilities = this.state.capabilities as any;
            if (capabilities.sessionCapabilities?.resume != null) {
                result = await this.connection.request('session/resume', { ...setup, sessionId: options.resumeId });
            } else if (capabilities.loadSession === true) {
                this.loading = true;
                try { result = await this.connection.request('session/load', { ...setup, sessionId: options.resumeId }); }
                finally { this.loading = false; }
            } else throw new Error('This Antigravity version cannot restore the original ACP session');
        } else {
            result = await this.connection.request('session/new', setup);
            if (typeof result.sessionId !== 'string' || !result.sessionId) throw new Error('ACP did not return a session ID');
            this.state.sessionId = result.sessionId;
        }
        this.applySetup(result);
        for (const option of this.state.configOptions) this.defaults.set(option.id, option.currentValue);
        // Reapply saved values through the native API; never claim that metadata alone applies settings.
        if (options.restored) {
            for (const saved of options.restored.configOptions ?? []) {
                const actual = this.state.configOptions.find(row => row.id === saved.id);
                if (!actual || !validateAcpConfigValue(actual, saved.currentValue)) throw new Error(`Saved ACP option is unavailable: ${saved.name}`);
                if (actual.currentValue !== saved.currentValue) await this.setConfig(saved.id, saved.currentValue);
            }
            // Modern agents expose the mode twice. Config options are authoritative;
            // an older legacy-mode snapshot must not undo the just-restored config.
            if (!this.state.configOptions.some(option => option.category === 'mode') && options.restored.modes && this.state.modes?.currentModeId !== options.restored.modes.currentModeId) await this.setMode(options.restored.modes.currentModeId);
        }
        this.onState();
    }

    private applySetup(result: any) {
        if (Array.isArray(result.configOptions)) this.state.configOptions = result.configOptions;
        if (result.modes) this.state.modes = result.modes;
    }

    async setConfig(id: string, value: unknown) {
        const option = this.state.configOptions.find(row => row.id === id);
        if (!option || !validateAcpConfigValue(option, value)) throw new Error('ACP configuration value is not available');
        const result = await this.connection.request('session/set_config_option', {
            sessionId: this.state.sessionId, configId: id, value,
            ...(option.type === 'boolean' ? { type: 'boolean' } : {}),
        });
        if (!Array.isArray(result.configOptions)) throw new Error('ACP did not confirm the configuration');
        this.state.configOptions = result.configOptions;
        this.onState();
        return this.state;
    }

    async setCategory(category: string, value: string | null) {
        const option = this.state.configOptions.find(row => row.category === category);
        if (!option) { if (value !== null) throw new Error(`ACP does not expose ${category}`); return; }
        const next = value ?? this.defaults.get(option.id);
        if (next !== option.currentValue) await this.setConfig(option.id, next);
    }

    async setMode(modeId: string) {
        if (!this.state.modes?.availableModes.some(mode => mode.id === modeId)) throw new Error('ACP mode is not available');
        await this.connection.request('session/set_mode', { sessionId: this.state.sessionId, modeId });
        this.state.modes.currentModeId = modeId; this.onState();
        return this.state;
    }

    prompt(prompt: unknown[]) {
        return this.connection.request<{ stopReason: string }>('session/prompt', { sessionId: this.state.sessionId, prompt }, 0);
    }
    cancel() { this.connection.notify('session/cancel', { sessionId: this.state.sessionId }); }
    list(cursor?: string) {
        if ((this.state.capabilities as any).sessionCapabilities?.list == null) throw new Error('ACP session listing is unavailable');
        return this.connection.request('session/list', { ...(cursor ? { cursor } : {}) });
    }
    async fork(cwd: string, mcpServers: unknown[] = []) {
        if ((this.state.capabilities as any).sessionCapabilities?.fork == null) throw new Error('This Antigravity version cannot fork a side conversation');
        const result = await this.connection.request('session/fork', { sessionId: this.state.sessionId, cwd, mcpServers });
        if (typeof result.sessionId !== 'string' || !result.sessionId || result.sessionId === this.state.sessionId) throw new Error('ACP did not return an independent fork');
        if ((this.state.capabilities as any).sessionCapabilities?.close != null) await this.connection.request('session/close', { sessionId: result.sessionId });
        return result.sessionId as string;
    }
    async close() {
        if (this.closed) return;
        this.closed = true;
        try {
            if (this.state.sessionId && (this.state.capabilities as any).sessionCapabilities?.close != null) await this.connection.request('session/close', { sessionId: this.state.sessionId }, 2000);
        } catch { /* Native close is best effort after a crash or disconnect. */ }
        finally { this.connection.close(); }
    }
}

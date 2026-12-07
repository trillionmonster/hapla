export type CodexSideChatPanelProps = {
    sessionId: string;
    composerSessionId?: string;
    selectedId?: string;
    onSelect: (id?: string) => void;
    onClose: () => void;
    onCompose: () => void;
    composing: boolean;
};
export function CodexSideChatPanel(_props: CodexSideChatPanelProps) { return null; }
export const SessionSideChatPanel = CodexSideChatPanel;

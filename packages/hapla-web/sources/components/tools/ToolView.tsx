import * as React from 'react';
import { Text, View, TouchableOpacity, ActivityIndicator, Platform } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import Ionicons from '@expo/vector-icons/Ionicons';
import Octicons from '@expo/vector-icons/Octicons';
import { getToolViewComponent } from './views/_all';
import { Message, ToolCall } from '@/sync/typesMessage';
import { CodeView } from '../CodeView';
import { ToolSectionView } from './ToolSectionView';
import { useElapsedTime } from '@/hooks/useElapsedTime';
import { ToolError } from './ToolError';
import { knownTools } from '@/components/tools/knownTools';
import { Metadata } from '@/sync/storageTypes';
import { useRouter } from 'expo-router';
const PermissionFooter = React.lazy(() => import('./PermissionFooter').then(module => ({ default: module.PermissionFooter })));
import { parseToolUseError } from '@/utils/toolErrorParser';
import { formatMCPTitle } from './views/MCPToolView';
import { t } from '@/text';
import { openMcpAppWorkspace } from './mcpAppWorkspace';
import { useGroupedArtifact } from '../ArtifactPresentation';

interface ToolViewProps {
    metadata: Metadata | null;
    tool: ToolCall;
    messages?: Message[];
    onPress?: () => void;
    sessionId?: string;
    messageId?: string;
}

export const ToolView = React.memo<ToolViewProps>((props) => {
    const grouped = useGroupedArtifact();
    const { tool, onPress, sessionId, messageId } = props;
    const progressTool = ['CodexPlan', 'CodexCollabAgentToolCall', 'CodexSubAgentActivity', 'CodexWebSearch'].includes(tool.name);
    const router = useRouter();
    const { theme } = useUnistyles();
    const [commandExpanded, setCommandExpanded] = React.useState<boolean | null>(null);
    const commandTool = tool.name === 'CodexBash' || tool.name === 'Bash';
    const showCommand = commandExpanded ?? tool.state === 'error';

    // Create default onPress handler for navigation
    const handlePress = React.useCallback(() => {
        if (onPress) {
            onPress();
        } else if (sessionId && messageId) {
            router.push(`/session/${sessionId}/message/${messageId}`);
        }
    }, [onPress, sessionId, messageId, router]);

    // Enable pressable if either onPress is provided or we have navigation params
    const isPressable = !!(onPress || (sessionId && messageId));

    let knownTool = knownTools[tool.name as keyof typeof knownTools] as any;
    const interactiveApp = tool.input?.__haplaMcpApp ?? tool.result?.__haplaMcpApp;
    const hasInteractiveApp = !!(
        interactiveApp
        && typeof interactiveApp === 'object'
        && typeof interactiveApp.resourceUri === 'string'
    );

    // Internal Claude Code tools (e.g. ToolSearch) are completely hidden from the UI
    if (knownTool?.hidden) {
        return null;
    }

    // Protocol file events are user-facing artifacts, not implementation tools.
    // Render the compact attachment card directly so the filename is not repeated
    // in a generic tool header and again in the card body.
    if (tool.name === 'file') {
        const FileView = getToolViewComponent('file');
        if (!FileView) return null;
        return (
            <View style={[styles.fileArtifactContainer, grouped && { marginHorizontal: 0, marginBottom: 0 }]}>
                <React.Suspense fallback={<View style={{ minHeight: 54 }} />}>
                    <FileView tool={tool} metadata={props.metadata} messages={props.messages ?? []} sessionId={sessionId} />
                </React.Suspense>
            </View>
        );
    }

    let description: string | null = null;
    let status: string | null = null;
    let minimal = false;
    let icon = <Ionicons name="construct-outline" size={18} color={theme.colors.textSecondary} />;
    let noStatus = false;
    let hideDefaultError = false;
    
    // Extract status first to potentially use as title
    if (knownTool && typeof knownTool.extractStatus === 'function') {
        const state = knownTool.extractStatus({ tool, metadata: props.metadata });
        if (typeof state === 'string' && state) {
            status = state;
        }
    }

    // Handle optional title and function type
    let toolTitle = tool.name;
    if (tool.name === 'AcpTool' || tool.name === 'AcpPermission') toolTitle = tool.input?.title ?? tool.description ?? 'Antigravity';
    
    // Special handling for MCP tools
    if (tool.name.startsWith('mcp__')) {
        toolTitle = formatMCPTitle(tool.name);
        icon = <Ionicons name="extension-puzzle-outline" size={18} color={theme.colors.textSecondary} />;
        minimal = true;
    } else if (knownTool?.title) {
        if (typeof knownTool.title === 'function') {
            toolTitle = knownTool.title({ tool, metadata: props.metadata });
        } else {
            toolTitle = knownTool.title;
        }
    }
    if (hasInteractiveApp) {
        minimal = false;
    }

    if (knownTool && typeof knownTool.extractSubtitle === 'function') {
        const subtitle = knownTool.extractSubtitle({ tool, metadata: props.metadata });
        if (typeof subtitle === 'string' && subtitle) {
            description = subtitle;
        }
    }
    if (knownTool && knownTool.minimal !== undefined) {
        if (typeof knownTool.minimal === 'function') {
            minimal = knownTool.minimal({ tool, metadata: props.metadata, messages: props.messages });
        } else {
            minimal = knownTool.minimal;
        }
    }
    
    // The ACP interaction footer already renders the user-facing request.
    if (tool.name === 'AcpPermission' || tool.name === 'AcpElicitation') minimal = true;

    // Special handling for CodexBash to determine icon based on parsed_cmd
    if (tool.name === 'CodexBash' && tool.input?.parsed_cmd && Array.isArray(tool.input.parsed_cmd) && tool.input.parsed_cmd.length > 0) {
        const parsedCmd = tool.input.parsed_cmd[0];
        if (parsedCmd.type === 'read') {
            icon = <Octicons name="eye" size={18} color={theme.colors.text} />;
        } else if (parsedCmd.type === 'write') {
            icon = <Octicons name="file-diff" size={18} color={theme.colors.text} />;
        } else {
            icon = <Octicons name="terminal" size={18} color={theme.colors.text} />;
        }
    } else if (knownTool && typeof knownTool.icon === 'function') {
        icon = knownTool.icon(18, theme.colors.text);
    }
    
    if (knownTool && typeof knownTool.noStatus === 'boolean') {
        noStatus = knownTool.noStatus;
    }
    if (knownTool && typeof knownTool.hideDefaultError === 'boolean') {
        hideDefaultError = knownTool.hideDefaultError;
    }

    let statusIcon = null;

    let isToolUseError = false;
    if (tool.state === 'error' && tool.result && parseToolUseError(tool.result).isToolUseError) {
        isToolUseError = true;
        console.log('isToolUseError', tool.result);
    }

    // Check permission status first for denied/canceled states
    if (tool.permission && (tool.permission.status === 'denied' || tool.permission.status === 'canceled' || tool.permission.status === 'expired')) {
        statusIcon = <Ionicons name="remove-circle-outline" size={20} color={theme.colors.textSecondary} />;
    } else if (isToolUseError) {
        statusIcon = <Ionicons name="remove-circle-outline" size={20} color={theme.colors.textSecondary} />;
        hideDefaultError = true;
        minimal = true;
    } else {
        switch (tool.state) {
            case 'running':
                if (!noStatus) {
                    statusIcon = <ActivityIndicator size="small" color={theme.colors.text} style={{ transform: [{ scaleX: 0.8 }, { scaleY: 0.8 }] }} />;
                }
                break;
            case 'completed':
                // if (!noStatus) {
                //     statusIcon = <Ionicons name="checkmark-circle" size={20} color="#34C759" />;
                // }
                break;
            case 'error':
                statusIcon = <Ionicons name="alert-circle-outline" size={20} color={theme.colors.warning} />;
                break;
        }
    }

    return (
        <View style={[styles.container, progressTool && styles.progressContainer]} {...(Platform.OS === 'web' ? { dataSet: { haplaTool: tool.name } } : {})}>
            <TouchableOpacity style={[styles.header, progressTool && styles.progressHeader]}
                accessibilityRole="button" accessibilityLabel={commandTool ? `${showCommand ? '收起' : '展开'}命令详情` : undefined}
                accessibilityState={commandTool ? { expanded: showCommand } : undefined}
                {...(Platform.OS === 'web' && commandTool ? { 'aria-expanded': showCommand } : {})}
                disabled={!commandTool && !isPressable}
                onPress={commandTool ? () => setCommandExpanded(!showCommand) : handlePress} activeOpacity={0.8}>
                <View style={styles.headerLeft}>
                    <View style={styles.iconContainer}>{icon}</View>
                    <View style={styles.titleContainer}>
                        <Text style={[styles.toolName, progressTool && styles.progressTitle, commandTool && styles.commandTitle]} numberOfLines={1}>
                            {commandTool && description ? description : toolTitle}
                        </Text>
                        {!commandTool && description && <Text style={styles.toolDescription} numberOfLines={1}>{description}</Text>}
                    </View>
                    {status && <Text style={[styles.status, tool.state === 'error' && { color: theme.colors.textDestructive }]}>{status}</Text>}
                    {tool.state === 'running' && <ElapsedView from={tool.createdAt} />}
                    {statusIcon}
                    {commandTool && <Ionicons name={showCommand ? 'chevron-down' : 'chevron-forward'} size={13} color={theme.colors.textSecondary} />}
                </View>
            </TouchableOpacity>

            {/* Content area - either custom children or tool-specific view */}
            {(() => {
                if (hasInteractiveApp && sessionId) {
                    return (
                        <View style={styles.interactiveLauncher}>
                            <View style={styles.interactiveLauncherCopy}>
                                <Text style={styles.interactiveLauncherTitle}>交互式 Skill 页面</Text>
                                <Text style={styles.interactiveLauncherDescription}>页面运行在会话工作区中，可调用工具并把选择交给 Codex。</Text>
                            </View>
                            <TouchableOpacity
                                accessibilityRole="button"
                                accessibilityLabel="在工作区打开交互式 Skill 页面"
                                activeOpacity={0.78}
                                onPress={() => openMcpAppWorkspace(sessionId, tool)}
                                style={styles.interactiveLauncherButton}
                            >
                                <Ionicons name="open-outline" size={16} color={theme.colors.button.primary.tint} />
                                <Text style={styles.interactiveLauncherButtonText}>打开</Text>
                            </TouchableOpacity>
                        </View>
                    );
                }

                // Commands share the conversation's reading flow; expand their details in place.
                if (commandTool && !showCommand) return null;
                // Check if minimal first - minimal tools don't show content
                if (minimal && !commandTool) {
                    return null;
                }

                // Try to use a specific tool view component first
                const SpecificToolView = getToolViewComponent(tool.name);
                if (SpecificToolView) {
                    return (
                        <View style={styles.content}>
                            <React.Suspense fallback={<View style={{ minHeight: 44 }} />}>
                                <SpecificToolView tool={tool} metadata={props.metadata} messages={props.messages ?? []} sessionId={sessionId} />
                            </React.Suspense>
                            {tool.state === 'error' && tool.result &&
                                !(tool.permission && (tool.permission.status === 'denied' || tool.permission.status === 'canceled' || tool.permission.status === 'expired')) &&
                                !hideDefaultError && (
                                    <ToolError message={String(tool.result)} />
                                )}
                        </View>
                    );
                }

                // Show error state if present (but not for denied/canceled permissions and not when hideDefaultError is true)
                if (tool.state === 'error' && tool.result &&
                    !(tool.permission && (tool.permission.status === 'denied' || tool.permission.status === 'canceled' || tool.permission.status === 'expired')) &&
                    !isToolUseError) {
                    return (
                        <View style={styles.content}>
                            <ToolError message={String(tool.result)} />
                        </View>
                    );
                }

                // Fall back to default view
                return (
                    <View style={styles.content}>
                        {/* Default content when no custom view available */}
                        {tool.input && (
                            <ToolSectionView title={t('toolView.input')}>
                                <CodeView code={JSON.stringify(tool.input, null, 2)} />
                            </ToolSectionView>
                        )}

                        {tool.state === 'completed' && tool.result && (
                            <ToolSectionView title={t('toolView.output')}>
                                <CodeView
                                    code={typeof tool.result === 'string' ? tool.result : JSON.stringify(tool.result, null, 2)}
                                />
                            </ToolSectionView>
                        )}
                    </View>
                );
            })()}

            {/* Permission footer - always renders when permission exists to maintain consistent height */}
            {/* AskUserQuestion has its own Submit button UI - no permission footer needed */}
            {tool.permission && sessionId && tool.name !== 'AskUserQuestion' && (
                <React.Suspense fallback={null}>
                <PermissionFooter permission={tool.permission} sessionId={sessionId} toolName={tool.name} toolInput={tool.input} metadata={props.metadata} />
                </React.Suspense>
            )}
        </View>
    );
});

function ElapsedView(props: { from: number }) {
    const { from } = props;
    const elapsed = useElapsedTime(from);
    return <Text style={styles.elapsedText}>{elapsed.toFixed(1)}s</Text>;
}

const styles = StyleSheet.create((theme) => ({
    fileArtifactContainer: {
        marginHorizontal: 8,
        marginBottom: 8,
    },
    container: {
        backgroundColor: 'transparent',
        borderRadius: 0,
        marginVertical: 2,
        overflow: 'hidden'
    },
    progressContainer: {
        backgroundColor: 'transparent',
        marginVertical: 4,
    },
    progressHeader: { paddingBottom: 2 },
    progressTitle: { fontSize: 13, fontWeight: '600' },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 8,
        paddingHorizontal: 0,
        backgroundColor: 'transparent',
        minHeight: 36,
    },
    headerLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        flex: 1,
        minWidth: 0,
    },
    iconContainer: {
        width: 18,
        height: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    titleContainer: {
        flex: 1,
        minWidth: 0,
    },
    elapsedContainer: {
        marginLeft: 8,
    },
    elapsedText: {
        fontSize: theme.typography.code.fontSize,
        color: theme.colors.textSecondary,
        fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
    },
    toolName: {
        fontSize: 13,
        fontWeight: '500',
        color: theme.colors.text,
    },
    commandTitle: { fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }), fontSize: 12, fontWeight: '400', color: theme.colors.textSecondary },
    status: { fontWeight: '400', fontSize: 11, color: theme.colors.textSecondary, flexShrink: 0 },
    toolDescription: {
        fontSize: theme.typography.small.fontSize,
        color: theme.colors.textSecondary,
        marginTop: 2,
    },
    content: {
        paddingLeft: 26,
        paddingRight: 0,
        paddingTop: 2,
        overflow: 'visible'
    },
    interactiveLauncher: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: theme.colors.divider,
    },
    interactiveLauncherCopy: {
        flex: 1,
        minWidth: 0,
        gap: 2,
    },
    interactiveLauncherTitle: {
        color: theme.colors.text,
        fontSize: theme.typography.small.fontSize,
        fontWeight: '600',
    },
    interactiveLauncherDescription: {
        color: theme.colors.textSecondary,
        fontSize: theme.typography.caption.fontSize,
        lineHeight: theme.typography.caption.lineHeight,
    },
    interactiveLauncherButton: {
        minHeight: 44,
        paddingHorizontal: 14,
        borderRadius: 10,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: theme.colors.button.primary.background,
    },
    interactiveLauncherButtonText: {
        color: theme.colors.button.primary.tint,
        fontSize: theme.typography.small.fontSize,
        fontWeight: '600',
    },
}));

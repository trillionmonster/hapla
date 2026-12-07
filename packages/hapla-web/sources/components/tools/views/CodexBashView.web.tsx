import * as React from 'react';
import { stringifyToolCommand } from '@/utils/toolCommand';
import { commandOutputPreview } from '@/utils/commandOutput';
import { downloadWorkspaceFile } from '@/utils/workspaceFileTransfer';
import { useWorkspaceControlStyle } from '@/components/WorkspaceControl.web';
import type { ToolViewProps } from './_all';
import './codexProgress.css';

export const CodexBashView = React.memo<ToolViewProps>(({ tool, sessionId }) => {
    const style = useWorkspaceControlStyle();
    const [progress, setProgress] = React.useState<number | null>(null);
    const [error, setError] = React.useState('');
    const result = tool.result && typeof tool.result === 'object' ? tool.result : {};
    const stdout = commandOutputPreview(result.stdout ?? result.output ?? (typeof tool.result === 'string' ? tool.result : ''));
    const stderr = commandOutputPreview(result.stderr);
    const command = stringifyToolCommand(result.command ?? tool.input?.command) ?? '';
    const cwd = typeof result.cwd === 'string' ? result.cwd : tool.input?.cwd;
    const truncated = stdout.truncated || stderr.truncated || result.truncated || result.outputTruncated;
    const download = async () => {
        if (!sessionId || typeof result.logPath !== 'string' || progress !== null) return;
        setProgress(0); setError('');
        try { await downloadWorkspaceFile({ sessionId, path: result.logPath, onProgress: setProgress }); }
        catch (problem) { if (!(problem instanceof Error && problem.name === 'AbortError')) setError(problem instanceof Error ? problem.message : '日志下载失败'); }
        finally { setProgress(null); }
    };
    return <div className="hapla-command-details" style={style}>
        <div className="hapla-command-meta">
            {typeof cwd === 'string' && <span title={cwd}>{cwd}</span>}
            {typeof result.durationMs === 'number' && <span>{(result.durationMs / 1000).toFixed(2)}s</span>}
            {typeof result.logPath === 'string' && sessionId && <button type="button" disabled={progress !== null} onClick={() => void download()}>{progress === null ? '下载日志' : `下载中 ${Math.round(progress * 100)}%`}</button>}
        </div>
        {result.interruptionDidNotTerminateCommand === true && <p className="hapla-command-note">中断后命令仍在运行；这里显示随后实际退出的结果。</p>}
        <pre className="hapla-command-output"><code><span className="hapla-command-line">$ {command}</span>
            {stdout.text && `\n${stdout.text}`}{stderr.text && <span className="hapla-command-error">{'\n' + stderr.text}</span>}
        </code></pre>
        {truncated && <p className="hapla-command-note">显示部分输出，完整内容可下载日志。</p>}
        {error && <p className="hapla-command-error" role="alert">{error}</p>}
    </div>;
});

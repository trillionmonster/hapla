import * as React from 'react';
// @ts-expect-error installed renderer lacks declarations
import { act, create } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ToolCall } from '@/sync/typesMessage';
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: 'Icon' }));
vi.mock('@/components/WorkspaceControl.web', () => ({ useWorkspaceControlStyle: () => ({}) }));
import { CodexProgressView } from './CodexProgressView.web';

let view: any;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(async () => { if (view) await act(async () => view.unmount()); });
it('starts with three sources and expands and collapses all remaining safe links', async () => {
    const tool: ToolCall = { name: 'CodexWebSearch', state: 'completed', input: { query: 'reference query' },
        result: { results: Array.from({ length: 6 }, (_, i) => ({ title: `Source ${i + 1}`, url: `https://example.com/${i}`, snippet: 'Long reference excerpt' })) },
        description: null, createdAt: 1, startedAt: 1, completedAt: 2 };
    await act(async () => { view = create(React.createElement(CodexProgressView, { tool, metadata: null, messages: [] })); });
    const links = () => view.root.findAllByType('a');
    expect(links()).toHaveLength(3);
    expect(view.root.findByType('button').props['aria-expanded']).toBe(false);
    expect(links().every((link: any) => link.props.rel === 'noopener noreferrer')).toBe(true);
    await act(async () => view.root.findByType('button').props.onClick());
    expect(links()).toHaveLength(6);
    expect(view.root.findByType('button').props['aria-expanded']).toBe(true);
    await act(async () => view.root.findByType('button').props.onClick());
    expect(links()).toHaveLength(3);
});

import { useUnistyles } from 'react-native-unistyles';
import type { CSSProperties } from 'react';
import { Typography } from '@/constants/Typography';

export function useCodexFollowupStyle(): CSSProperties {
    const { theme } = useUnistyles();
    return {
        ...Typography.default(),
        '--followup-text': 'var(--colors-text)',
        '--followup-muted': 'var(--colors-text-secondary)',
        '--followup-surface': 'var(--colors-surface)',
        '--followup-raised': 'var(--colors-surface-high)',
        '--followup-line': 'var(--colors-divider)',
        '--followup-hover': 'var(--colors-surface-pressed)',
        '--followup-accent': 'var(--colors-text-link)',
        '--followup-danger': 'var(--colors-text-destructive)',
        '--followup-shadow': theme.dark ? '0 4px 16px #0004' : '0 4px 16px #17212c12',
    } as CSSProperties;
}

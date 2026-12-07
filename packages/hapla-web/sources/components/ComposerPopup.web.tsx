import * as React from 'react';
import { createPortal } from 'react-dom';

/** One top-level layer for composer menus, including above the mobile side pane. */
export function ComposerPopup(props: {
    anchor: React.RefObject<HTMLDivElement | null>;
    popupRef: React.RefObject<HTMLDivElement | null>;
    width: number;
    offset?: number;
    className: string;
    style: React.CSSProperties;
    role: 'menu' | 'region';
    'aria-label': string;
    onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
    children: React.ReactNode;
}) {
    React.useLayoutEffect(() => {
        const anchor = props.anchor.current, popup = props.popupRef.current;
        if (!anchor || !popup) return;
        const place = () => {
            const bounds = anchor.getBoundingClientRect();
            const viewport = window.visualViewport;
            const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
            const width = viewport?.width ?? innerWidth, height = viewport?.height ?? innerHeight;
            popup.style.width = Math.min(props.width, width - 16) + 'px';
            popup.style.maxHeight = Math.max(60, Math.min(bounds.top - top - 14, height - 16)) + 'px';
            const box = popup.getBoundingClientRect();
            popup.style.left = Math.max(left + 8, Math.min(bounds.x + (props.offset ?? 0), left + width - box.width - 8)) + 'px';
            popup.style.top = Math.max(top + 8, Math.min(bounds.top - box.height - 6, top + height - box.height - 8)) + 'px';
            popup.style.visibility = 'visible';
        };
        place();
        const observer = new ResizeObserver(place); observer.observe(anchor); observer.observe(popup);
        window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
        window.visualViewport?.addEventListener('resize', place); window.visualViewport?.addEventListener('scroll', place);
        return () => { observer.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); window.visualViewport?.removeEventListener('resize', place); window.visualViewport?.removeEventListener('scroll', place); };
    }, [props.anchor, props.popupRef, props.width, props.offset]);
    return createPortal(<div ref={props.popupRef} className={'hapla-followup-shell ' + props.className}
        role={props.role} aria-label={props['aria-label']} onKeyDown={props.onKeyDown}
        style={{ ...props.style, position: 'fixed', zIndex: 1600, bottom: 'auto', right: 'auto', margin: 0, width: props.width, maxWidth: 'calc(100vw - 16px)', visibility: 'hidden', overflowY: 'auto', overscrollBehavior: 'contain' }}>
        {props.children}
    </div>, document.body);
}

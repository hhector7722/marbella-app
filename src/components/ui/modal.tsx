'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { ChevronLeft, X } from 'lucide-react';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { trackUsageModalDwell, trackUsageModalOpen } from '@/lib/usage/client';
import { lockScrollGlobal } from '@/hooks/useScrollLock';
import { useAutoHideScrollbar } from '@/hooks/useAutoHideScrollbar';
import { cn } from '@/lib/utils';
import {
    MODAL_COMPONENT_ID,
    MODAL_LAYER_Z_CLASS,
    modalBackdropDataAttr,
    pickModalPanelClassName,
    hasLiveModalParent,
    notifyModalHistoryClose,
    notifyModalHistoryOpen,
    registerModalHistory,
    registerModalSurface,
    requestModalClose,
    requestModalDismiss,
    resolveModalVariant,
    subscribeModalHistory,
    getModalHistoryVersion,
    unregisterModalHistory,
    isModalSurfaceSubordinate,
    subscribeModalSurfaceStack,
    getModalSurfaceStackVersion,
    type ModalLayer,
    type ModalVariant,
} from '@/lib/design-system';

export type { ModalLayer, ModalVariant };

type ModalHeaderTone = 'white' | 'petroleum';
type ModalScheme = 'work' | 'dark';
/** `plain` = sin marco/fondo (default contrato). `soft` = tratamiento explícito. */
type ModalHeaderActionChrome = 'plain' | 'soft';

/**
 * Un portal de React burbujea los eventos por el árbol de componentes, no por el
 * DOM. Sin esta frontera, un click/tap dentro del Modal alcanza los handlers de
 * la UI que quedó detrás. La cima absorbe el evento y nadie del fondo reacciona.
 */
function containModalEvent(event: { stopPropagation: () => void }): void {
    event.stopPropagation();
}

/**
 * Rechazo de registro por pila: el resultado de `registerModalSurface` es un
 * sistema externo, así que se publica como store externo y el componente se
 * suscribe con `useSyncExternalStore` en lugar de hacer `setState` en efecto.
 */
const blockedSurfaceIds = new Set<string>();
const blockedSurfaceListeners = new Set<() => void>();

function subscribeBlockedSurface(onStoreChange: () => void): () => void {
    blockedSurfaceListeners.add(onStoreChange);
    return () => {
        blockedSurfaceListeners.delete(onStoreChange);
    };
}

function isSurfaceBlocked(surfaceId: string): boolean {
    return blockedSurfaceIds.has(surfaceId);
}

function setSurfaceBlocked(surfaceId: string, blocked: boolean): void {
    if (blocked) {
        if (blockedSurfaceIds.has(surfaceId)) return;
        blockedSurfaceIds.add(surfaceId);
    } else {
        if (!blockedSurfaceIds.delete(surfaceId)) return;
    }
    for (const listener of blockedSurfaceListeners) {
        listener();
    }
}

function clearSurfaceBlocked(surfaceId: string): void {
    blockedSurfaceIds.delete(surfaceId);
}

export type ModalProps = {
    open: boolean;
    /** Opt-in: preserve children while hidden; no modal registration or scroll lock when closed. */
    keepMounted?: boolean;
    onClose: () => void;
    title: ReactNode;
    children: ReactNode;
    /**
     * Variante estructural oficial.
     * Default `compact` (= max-w-sm histórico).
     */
    variant?: ModalVariant;
    /**
     * Capa semántica (ADR-0007 / ADR-0008).
     * `derived` = máximo una sobre un `base`. Default `base`.
     */
    layer?: ModalLayer;
    /**
     * Identidad estable de instancia (= usageId). Independiente del título.
     */
    instance?: string;
    /**
     * Identidad semántica del padre de navegación. No se infiere por layer ni por cima de pila.
     * Un `base` puede tener padre; un `derived` no implica ←.
     */
    parentInstance?: string;
    /** Acciones fijas bajo el Body (no hacen scroll con el contenido). */
    footer?: ReactNode;
    className?: string;
    containerClassName?: string;
    wrapperClassName?: string;
    panelHostClassName?: string;
    subtitle?: ReactNode;
    /**
     * @deprecated Inerte. La cabecera de trabajo es siempre superficie
     * (`color.superficie`), nunca franja de marca (ADR-0010). No lo uses.
     */
    headerVariant?: ModalHeaderTone;
    /**
     * @deprecated Inerte. La cabecera de trabajo es siempre superficie
     * (`color.superficie`), nunca franja de marca (ADR-0010). No lo uses.
     */
    headerTone?: ModalHeaderTone;
    /**
     * `work` = superficie clara (formularios, recuentos).
     * `dark` = overlay de elección / menú de acceso, sobre el envolvente.
     */
    scheme?: ModalScheme;
    /**
     * Tratamiento visual de botones de cabecera.
     * Default `plain` (sin borde/fondo). `soft` solo si se pide explícitamente.
     */
    headerActionChrome?: ModalHeaderActionChrome;
    hideHeaderDivider?: boolean;
    hideTitle?: boolean;
    hideHeader?: boolean;
    headerTrailing?: ReactNode;
    ariaLabel?: string;
    /**
     * @deprecated Escape hatch. El backdrop lo posee la capa (ADR-0008).
     * Nuevos usos fallan `modal-contract.test.ts` salvo allowlist documentada
     * (`LEGACY_MODAL_BACKDROP_CLASSNAME_ALLOWLIST`). Preferir capas semánticas.
     */
    backdropClassName?: string;
    onBack?: () => void;
    onBackPlain?: boolean;
    loading?: boolean;
    /**
     * Conservado por compatibilidad. El inicio horizontal del título
     * lo fija el inset contractual de cabecera, no este flag.
     */
    headerTitleAlign?: 'left' | 'default';
    headerCompact?: boolean;
    scrollContent?: boolean;
    /** El contenido visual ocupa todo el ancho del panel (p. ej., un plano). */
    fullBleedBody?: boolean;
    /**
     * @deprecated Preferir `layer="system"`.
     * Conservado por compatibilidad (antes z-[110]).
     */
    stackElevated?: boolean;
    hideCloseButton?: boolean;
    usageId?: string;
    usageLabel?: string;
    disableUsageTracking?: boolean;
    /**
     * @deprecated Preferir `layer`. Escape hatch retirado del contrato activo:
     * allowlist vacía — cualquier uso nuevo falla `modal-contract.test.ts`.
     * El prop permanece tipado para no romper imports; no usarlo.
     */
    zIndexClass?: string;
    /** Clic en backdrop cierra. Default true. */
    closeOnBackdrop?: boolean;
    /** X, Escape y backdrop: por defecto cierran el flujo; 'self' solo este modal. */
    dismissScope?: 'chain' | 'self';
};

function headerActionClassName(
    chrome: ModalHeaderActionChrome,
    opts?: { plainForce?: boolean; dark?: boolean }
) {
    const plain = opts?.plainForce || chrome === 'plain';
    const dark = Boolean(opts?.dark);
    return cn(
        /* Chrome independiente de Button: cuadrado = alto de cabecera (36px). */
        'flex h-full w-[var(--modal-header-height)] max-h-full min-h-0 shrink-0 items-center justify-center border-0 shadow-none ring-0 outline-none transition-opacity active:opacity-70',
        plain
            ? dark
                ? 'bg-transparent text-white/70 hover:opacity-100'
                : 'bg-transparent text-zinc-500 hover:opacity-80'
            : dark
              ? 'rounded-ds-control bg-white/10 text-white hover:bg-white/20'
              : 'rounded-ds-control bg-zinc-100 text-zinc-500 hover:bg-zinc-200'
    );
}

function ModalPanelShell({
    title,
    titleId,
    subtitle,
    headerTone: _headerTone,
    scheme = 'work',
    headerActionChrome,
    onClose,
    onBack,
    onBackPlain = false,
    hideHeaderDivider,
    hideTitle = false,
    hideHeader = false,
    headerTrailing,
    headerTitleAlign: _headerTitleAlign = 'default',
    headerCompact = false,
    scrollContent = true,
    fullBleedBody = false,
    preferTall = false,
    className,
    children,
    footer,
    loading = false,
    hideCloseButton = false,
    isSubordinate = false,
    bodyRef,
}: {
    title: ReactNode;
    titleId: string;
    subtitle?: ReactNode;
    headerTone: ModalHeaderTone;
    scheme?: ModalScheme;
    headerActionChrome: ModalHeaderActionChrome;
    onClose: () => void;
    onBack?: () => void;
    onBackPlain?: boolean;
    hideHeaderDivider?: boolean;
    hideTitle?: boolean;
    hideHeader?: boolean;
    headerTrailing?: ReactNode;
    headerTitleAlign?: 'left' | 'default';
    headerCompact?: boolean;
    scrollContent?: boolean;
    fullBleedBody?: boolean;
    preferTall?: boolean;
    className?: string;
    children: ReactNode;
    footer?: ReactNode;
    loading?: boolean;
    hideCloseButton?: boolean;
    isSubordinate?: boolean;
    bodyRef?: RefObject<HTMLDivElement | null>;
}) {
    const actionChrome = onBackPlain ? 'plain' : headerActionChrome;
    const hasBack = Boolean(onBack);
    const dark = scheme === 'dark';
    useAutoHideScrollbar(bodyRef);

    return (
        <div
            data-element="container"
            data-scheme={scheme}
            data-has-back={hasBack ? 'true' : undefined}
            data-header-compact={headerCompact ? 'true' : undefined}
            data-subordinate={isSubordinate ? 'true' : undefined}
            className={cn(
                'flex w-full max-w-full min-h-0 flex-col overflow-hidden overflow-x-hidden rounded-ds-superficie shadow-ds-modal outline-none',
                dark ? 'bg-[var(--color-envolvente-bajo)] text-ds-texto-invertido' : 'bg-ds-superficie text-ds-texto-fuerte',
                'max-h-[min(100%,var(--modal-max-height))]',
                preferTall && 'min-h-[min(20rem,var(--modal-max-height))]',
                pickModalPanelClassName(className)
            )}
        >
            {hideHeader ? (
                <span id={titleId} className="sr-only">
                    {title}
                </span>
            ) : (
                <div
                    data-element="header"
                    className={cn(
                        'relative flex h-ds-modal-header max-h-ds-modal-header min-h-ds-modal-header shrink-0 items-center overflow-hidden overflow-x-hidden',
                        dark ? 'bg-transparent text-ds-texto-invertido' : 'bg-ds-superficie text-ds-texto-fuerte',
                        headerCompact ? 'gap-ds-1' : 'gap-ds-2',
                        !hideHeaderDivider && (dark ? 'border-b border-white/15' : 'border-b border-ds-borde')
                    )}
                >
                    {onBack ? (
                        <button
                            type="button"
                            aria-label="Volver"
                            data-element="back"
                            onClick={onBack}
                            className={headerActionClassName(actionChrome, {
                                plainForce: onBackPlain,
                                dark,
                            })}
                        >
                            <ChevronLeft
                                className="h-[clamp(0.875rem,2.8vw,1rem)] w-[clamp(0.875rem,2.8vw,1rem)]"
                                strokeWidth={1.75}
                            />
                        </button>
                    ) : null}

                    {!hideTitle ? (
                        <div
                            data-element="heading"
                            className="flex min-h-0 min-w-0 flex-1 items-center gap-ds-2 overflow-hidden"
                        >
                            <h2
                                id={titleId}
                                className={cn(
                                    'min-w-0 overflow-hidden font-medium uppercase tracking-wide truncate',
                                    'text-[clamp(0.5625rem,2.4vw,0.75rem)]',
                                    subtitle ? 'shrink' : 'flex-1',
                                    dark ? 'text-ds-texto-invertido' : 'text-ds-texto-fuerte'
                                )}
                            >
                                {title}
                            </h2>
                            {subtitle ? (
                                <div
                                    data-element="subtitle"
                                    className={cn(
                                        'min-w-0 flex-1 overflow-hidden truncate font-medium tracking-wide',
                                        'text-[clamp(0.4375rem,1.8vw,0.5625rem)]',
                                        dark ? 'text-white/55' : 'text-zinc-500'
                                    )}
                                >
                                    {subtitle}
                                </div>
                            ) : null}
                        </div>
                    ) : (
                        <div id={titleId} className="min-w-0 flex-1" />
                    )}

                    <div className="ml-auto flex h-full shrink-0 items-center gap-0.5 overflow-hidden">
                        {headerTrailing}
                        {!hideCloseButton ? (
                            <button
                                type="button"
                                aria-label="Cerrar modal"
                                onClick={onClose}
                                className={headerActionClassName(headerActionChrome, { dark })}
                            >
                                <X
                                    className="h-[clamp(0.875rem,2.8vw,1rem)] w-[clamp(0.875rem,2.8vw,1rem)]"
                                    strokeWidth={1.75}
                                />
                            </button>
                        ) : null}
                    </div>
                </div>
            )}

            <div
                ref={bodyRef}
                data-element="body"
                data-full-bleed={fullBleedBody ? 'true' : undefined}
                className={cn(
                    'custom-scrollbar relative flex min-h-0 min-w-0 max-w-full flex-1 flex-col overflow-x-hidden',
                    scrollContent ? 'overflow-y-auto overscroll-contain' : 'overflow-y-hidden'
                )}
            >
                {children}
                {loading ? (
                    <div className="absolute inset-0 flex items-center justify-center bg-ds-superficie/80">
                        <LoadingSpinner size="lg" className="text-ds-marca" />
                    </div>
                ) : null}
            </div>

            {footer ? (
                <div
                    data-element="footer"
                    className="flex max-w-full shrink-0 items-center overflow-x-hidden border-t border-ds-borde bg-ds-superficie py-ds-3"
                >
                    <div data-element="footer-actions">{footer}</div>
                </div>
            ) : null}
        </div>
    );
}

/**
 * Contrato oficial de Modal de Marbella.
 * Portal único, capas semánticas, Footer fijo, identidad estable.
 */
export function Modal({
    open,
    keepMounted = false,
    onClose,
    title,
    children,
    variant = 'compact',
    layer: layerProp,
    instance,
    parentInstance,
    footer,
    className,
    containerClassName,
    wrapperClassName,
    panelHostClassName,
    subtitle,
    headerVariant,
    headerTone: headerToneProp,
    scheme = 'work',
    headerActionChrome = 'plain',
    hideHeaderDivider = false,
    hideTitle = false,
    hideHeader = false,
    ariaLabel,
    backdropClassName,
    onBack,
    onBackPlain = false,
    loading = false,
    headerTrailing,
    headerTitleAlign = 'default',
    headerCompact = false,
    scrollContent = true,
    fullBleedBody = false,
    stackElevated = false,
    hideCloseButton = false,
    usageId,
    usageLabel,
    disableUsageTracking = false,
    zIndexClass,
    closeOnBackdrop = true,
    dismissScope = 'chain',
}: ModalProps) {
    const titleId = useId();
    const surfaceId = useId();
    const pathname = usePathname();
    const panelRef = useRef<HTMLDivElement>(null);
    const bodyRef = useRef<HTMLDivElement>(null);
    const openedAtRef = useRef<number | null>(null);
    const trackedLabelRef = useRef<string | null>(null);
    const [restoredOpen, setRestoredOpen] = useState(false);
    const derivedBlocked = useSyncExternalStore(
        subscribeBlockedSurface,
        () => isSurfaceBlocked(surfaceId),
        () => false
    );
    const historyVersion = useSyncExternalStore(
        subscribeModalHistory,
        getModalHistoryVersion,
        getModalHistoryVersion
    );
    const stackVersion = useSyncExternalStore(
        subscribeModalSurfaceStack,
        getModalSurfaceStackVersion,
        getModalSurfaceStackVersion
    );

    const headerTone = headerToneProp ?? headerVariant ?? 'petroleum';
    const layout = resolveModalVariant(variant);

    const layer: ModalLayer = layerProp
        ?? (stackElevated ? 'system' : 'base');
    const participatesInHistory = layer !== 'system';
    const consumerVisible = open || restoredOpen;
    const visible = consumerVisible && !derivedBlocked;

    const onCloseRef = useRef(onClose);
    const restoreRef = useRef(() => {
        setRestoredOpen(true);
    });
    const requestClose = () => {
        setRestoredOpen(false);
        if (!participatesInHistory || !requestModalClose(surfaceId)) {
            onCloseRef.current();
        }
    };
    const requestDismiss = () => {
        setRestoredOpen(false);
        const closedByHistory = participatesInHistory && (dismissScope === 'self'
            ? requestModalClose(surfaceId)
            : requestModalDismiss(surfaceId));
        if (!closedByHistory) onCloseRef.current();
    };
    const requestCloseRef = useRef(requestClose);
    const requestDismissRef = useRef(requestDismiss);
    useLayoutEffect(() => {
        onCloseRef.current = onClose;
        restoreRef.current = () => {
            setRestoredOpen(true);
        };
        requestCloseRef.current = requestClose;
        requestDismissRef.current = requestDismiss;
    });

    const [prevOpen, setPrevOpen] = useState(false);
    if (open !== prevOpen) {
        setPrevOpen(open);
        if (open) setRestoredOpen(false);
    }

    const resolvedInstance = instance ?? usageId;
    const resolvedUsageLabel =
        usageLabel ??
        (typeof title === 'string' ? title : ariaLabel) ??
        resolvedInstance ??
        'Modal';
    const resolvedUsageId =
        resolvedInstance ??
        resolvedUsageLabel
            .toLowerCase()
            .normalize('NFD')
            .replace(/\p{Diacritic}/gu, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '');

    useEffect(() => {
        if (disableUsageTracking) return;

        if (!open) {
            if (openedAtRef.current != null && trackedLabelRef.current) {
                trackUsageModalDwell(
                    resolvedUsageId,
                    trackedLabelRef.current,
                    pathname,
                    Date.now() - openedAtRef.current
                );
            }
            openedAtRef.current = null;
            trackedLabelRef.current = null;
            return;
        }

        const now = Date.now();
        if (
            openedAtRef.current != null &&
            trackedLabelRef.current &&
            trackedLabelRef.current !== resolvedUsageLabel
        ) {
            trackUsageModalDwell(
                resolvedUsageId,
                trackedLabelRef.current,
                pathname,
                now - openedAtRef.current
            );
            trackUsageModalOpen(resolvedUsageId, resolvedUsageLabel, pathname);
            openedAtRef.current = now;
        } else if (openedAtRef.current == null) {
            trackUsageModalOpen(resolvedUsageId, resolvedUsageLabel, pathname);
            openedAtRef.current = now;
        }

        trackedLabelRef.current = resolvedUsageLabel;
    }, [disableUsageTracking, open, pathname, resolvedUsageId, resolvedUsageLabel]);

    useLayoutEffect(() => {
        if (!participatesInHistory) return;
        return () => {
            unregisterModalHistory(surfaceId);
        };
    }, [participatesInHistory, surfaceId]);

    useEffect(() => {
        if (!consumerVisible) {
            setSurfaceBlocked(surfaceId, false);
            if (participatesInHistory) notifyModalHistoryClose(surfaceId);
            return;
        }

        const registration = registerModalSurface({
            id: surfaceId,
            layer,
            onEscape: () => requestDismissRef.current(),
        });

        if (!registration.ok) {
            setSurfaceBlocked(surfaceId, true);
            if (process.env.NODE_ENV !== 'production') {
                const hint =
                    registration.reason === 'derived-without-base'
                        ? 'Una superficie derived exige un Modal base abierto.'
                        : 'Solo se permite una superficie derivada (ADR-0007). No se abre una tercera capa.';
                console.error(`[Modal] ${hint}`);
            }
            return () => {
                clearSurfaceBlocked(surfaceId);
            };
        }

        setSurfaceBlocked(surfaceId, false);
        if (participatesInHistory) {
            registerModalHistory({
                surfaceId,
                instance: resolvedInstance ?? resolvedUsageId,
                parentInstance,
                layer,
                dismiss: () => onCloseRef.current(),
                restore: () => restoreRef.current(),
            });
            notifyModalHistoryOpen(surfaceId);
        }
        const unlockScroll = lockScrollGlobal();
        if (!panelRef.current?.contains(document.activeElement)) panelRef.current?.focus();

        return () => {
            registration.unregister();
            unlockScroll();
            clearSurfaceBlocked(surfaceId);
        };
    }, [
        consumerVisible,
        layer,
        surfaceId,
        participatesInHistory,
        resolvedInstance,
        resolvedUsageId,
        parentInstance,
    ]);

    useEffect(() => {
        if (process.env.NODE_ENV === 'production' || !visible) return;
        const root = bodyRef.current;
        if (!root) return;

        const offenders: Element[] = [];
        for (const btn of root.querySelectorAll('button')) {
            if (btn.closest('[data-component="Button"]')) continue;
            offenders.push(btn);
        }

        for (const btn of offenders) {
            console.warn(
                '[Modal] Botón ad-hoc en body: usar @/components/ui/button (Button Contract).',
                btn
            );
        }
    }, [children, visible]);

    const showNavBack = participatesInHistory && hasLiveModalParent(surfaceId);
    void historyVersion;
    void stackVersion;
    const backHandler = showNavBack ? () => requestCloseRef.current() : onBack;
    const isSubordinate = visible && isModalSurfaceSubordinate(surfaceId);

    if (!visible && !keepMounted) return null;

    const zClass = zIndexClass ?? MODAL_LAYER_Z_CLASS[layer];
    const backdropKind = modalBackdropDataAttr(layer);

    return createPortal(
        <div
            data-component={MODAL_COMPONENT_ID}
            data-variant={variant}
            data-scheme={scheme}
            data-instance={resolvedUsageId}
            data-parent-instance={parentInstance || undefined}
            data-layer={layer}
            className={cn(
                'fixed inset-0 box-border flex items-center justify-center animate-in fade-in duration-200',
                zClass,
                containerClassName
            )}
            aria-hidden={!visible || undefined}
            style={{
                display: visible ? undefined : 'none',
                paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))',
                paddingBottom: 'calc(max(1rem, env(safe-area-inset-bottom, 0px)) + var(--quick-tool-inset, 0px) + var(--quick-tools-row, 0px))',
                paddingLeft: 'max(1rem, env(safe-area-inset-left, 0px))',
                paddingRight: 'calc(max(1rem, env(safe-area-inset-right, 0px)) + var(--quick-calculator-side-inset, 0px))',
            }}
            onClick={containModalEvent}
            onPointerDown={containModalEvent}
            onMouseDown={containModalEvent}
            onTouchStart={containModalEvent}
            onTouchEnd={containModalEvent}
        >
            <button
                type="button"
                data-element="overlay"
                data-modal-backdrop={backdropKind}
                aria-label="Cerrar"
                className={cn(
                    'absolute inset-0 touch-none overscroll-none border-0 p-0',
                    backdropClassName
                )}
                onClick={closeOnBackdrop ? () => requestDismissRef.current() : undefined}
            />
            <div
                data-element="frame"
                className={cn(
                    'relative z-10 flex h-full max-h-full min-h-0 w-full max-w-full flex-col items-center justify-center pointer-events-none',
                    layout.maxWidthClass,
                    wrapperClassName
                )}
            >
                <div
                    ref={panelRef}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={hideHeader ? undefined : titleId}
                    aria-label={
                        hideHeader
                            ? (ariaLabel ?? (typeof title === 'string' ? title : undefined))
                            : hideTitle
                              ? ariaLabel
                              : undefined
                    }
                    tabIndex={-1}
                    data-subordinate={isSubordinate ? 'true' : undefined}
                    className={cn(
                        'pointer-events-auto flex max-h-full min-h-0 w-full max-w-full flex-col outline-none transition-[filter,opacity] duration-200',
                        isSubordinate && 'pointer-events-none',
                        panelHostClassName
                    )}
                >
                    <ModalPanelShell
                        title={title}
                        titleId={titleId}
                        subtitle={subtitle}
                        headerTone={headerTone}
                        scheme={scheme}
                        headerActionChrome={headerActionChrome}
                        onClose={() => requestDismissRef.current()}
                        onBack={backHandler}
                        onBackPlain={onBackPlain}
                        hideHeaderDivider={hideHeaderDivider}
                        hideTitle={hideTitle}
                        hideHeader={hideHeader}
                        headerTrailing={headerTrailing}
                        headerTitleAlign={headerTitleAlign}
                        headerCompact={headerCompact}
                        scrollContent={scrollContent}
                        fullBleedBody={fullBleedBody}
                        preferTall={layout.preferTall}
                        className={className}
                        loading={loading}
                        hideCloseButton={hideCloseButton}
                        footer={footer}
                        isSubordinate={isSubordinate}
                        bodyRef={bodyRef}
                    >
                        {children}
                    </ModalPanelShell>
                </div>
            </div>
        </div>,
        document.body
    );
}

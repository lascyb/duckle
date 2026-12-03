import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { createPortal } from 'react-dom';
import { X, Loader2, Check, ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react';
import {
    settingsGetProxy,
    settingsSetProxy,
    settingsGetAi,
    settingsSetAi,
    aiModels,
    type AiModelChoice,
    settingsGetMemoryLimit,
    settingsGetAllowUnsigned,
    settingsGetPower,
    settingsSetPower,
    settingsSetAllowUnsigned,
    settingsGetContextFile,
    settingsSetContextFile,
    gpuStatus,
    type GpuMode,
    type GpuStatus,
} from '../tauri-bridge';
import { isWebBackend } from '../web-fs';
import { loadPersisted, savePersisted } from '../persistence';
import { readMapTiles, saveMapTiles, type MapTiles } from '../geo/map-tiles';
import { usableTileUrl } from '../geo/map-view';
import { openExternal } from '../tauri-io';
import {
    DEFAULT_FONT_SIZE,
    MAX_FONT_SIZE,
    MIN_FONT_SIZE,
    getFontSize,
    setFontSize as applyAndSaveFontSize,
} from '../font-size';

/**
 * One collapsible category of settings.
 *
 * Declared here, not inside SettingsModal (#400): a component declared inside
 * another is a new component on every render, so React rebuilt each category,
 * and the field being typed in, on every keystroke. The focus fell to the page,
 * and the next key opened the canvas's quick-add search behind the dialog.
 */
function Section({
    id,
    title,
    expanded,
    onToggle,
    children,
}: {
    id: string;
    title: string;
    expanded: Set<string>;
    onToggle: (id: string) => void;
    children: ReactNode;
}) {
    const open = expanded.has(id);
    return (
        <div className="settings-section">
            <button
                type="button"
                className="settings-section-header"
                aria-expanded={open}
                onClick={() => onToggle(id)}
            >
                <span className="settings-cat-chevron" aria-hidden="true">
                    {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </span>
                <span className="settings-section-title">{title}</span>
            </button>
            {open ? <div className="settings-section-body">{children}</div> : null}
        </div>
    );
}

/**
 * App settings, grouped into collapsible categories so the panel stays simple
 * (#102). Workspace settings (proxy, memory cap, context file, AI endpoint) are
 * persisted per workspace to .duckle/settings.json via the Save button; UI
 * preferences (font size, Dives button) apply immediately and live in
 * localStorage.
 */
export function SettingsModal({
    workspace,
    onClose,
}: {
    workspace: string | null;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const [proxy, setProxy] = useState('');
    // #92: external OpenAI-compatible AI endpoint for the Duckie assistant.
    const [aiBaseUrl, setAiBaseUrl] = useState('');
    const [aiModel, setAiModel] = useState('');
    const [aiKey, setAiKey] = useState('');
    const [aiChoices, setAiChoices] = useState<AiModelChoice[] | null>(null);
    const [aiListError, setAiListError] = useState('');
    const [aiListing, setAiListing] = useState(false);
    // #102: per-workspace total memory cap in MB (empty = engine default).
    const [memLimit, setMemLimit] = useState('');
    // #143: allow loading unsigned / community DuckDB extensions (off by default).
    const [allowUnsigned, setAllowUnsigned] = useState(false);
    // Power mode: throughput settings. Empty concurrency = leave the host on
    // its own default, so a workspace that never opts in behaves as before.
    const [maxRuns, setMaxRuns] = useState('');
    const [spillDir, setSpillDir] = useState('');
    const [cpuCount, setCpuCount] = useState(1);
    // GPU acceleration through NVIDIA Sirius. Not offered by the web editor:
    // the server's GPU is its operator's to set, with --gpu or DUCKLE_GPU.
    const [gpu, setGpu] = useState<GpuMode>('auto');
    const [gpuState, setGpuState] = useState<GpuStatus | null>(null);
    const [gpuChecking, setGpuChecking] = useState(false);
    const checkGpu = (recheck: boolean) => {
        if (isWebBackend()) return;
        setGpuChecking(true);
        gpuStatus(recheck)
            .then(setGpuState)
            .catch(e => setGpuState({ mode: gpu, state: 'unavailable', reason: String(e), backend: null, cudaVersion: null }))
            .finally(() => setGpuChecking(false));
    };
    // Global context file: a key/value file auto-merged into the global context.
    const [contextFile, setContextFile] = useState('');
    // Local UI pref: show/hide the top-bar Dives button.
    const [showDives, setShowDives] = useState(() => !loadPersisted('hideDivesButton', false));
    // Local UI pref: show/hide the canvas minimap. On by default, because it
    // is how you find a node on a large graph; off for anyone who would rather
    // have the corner of the canvas back.
    const [showMinimap, setShowMinimap] = useState(() => !loadPersisted('hideMinimap', false));
    // Local UI pref: global font size (applies live, no Save).
    const [fontSize, setFontSize] = useState(() => getFontSize());
    const [loaded, setLoaded] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // Which categories are expanded. Persisted so the panel reopens as left.
    const [expanded, setExpanded] = useState<Set<string>>(
        () => new Set(loadPersisted<string[]>('settingsExpanded', ['appearance'])),
    );

    useEffect(() => {
        let alive = true;
        if (!workspace) {
            setLoaded(true);
            return;
        }
        Promise.all([
            settingsGetProxy(workspace),
            settingsGetAi(workspace),
            settingsGetMemoryLimit(workspace),
            settingsGetContextFile(workspace),
            settingsGetAllowUnsigned(workspace),
            settingsGetPower(workspace),
        ])
            .then(([p, ai, mem, ic, unsigned, power]) => {
                if (!alive) return;
                setProxy(p ?? '');
                setAiBaseUrl(ai.baseUrl ?? '');
                setAiModel(ai.model ?? '');
                setAiKey(ai.apiKey ?? '');
                setMemLimit(mem != null ? String(mem) : '');
                setContextFile(ic ?? '');
                setAllowUnsigned(unsigned ?? false);
                setMaxRuns(power.maxConcurrentRuns != null ? String(power.maxConcurrentRuns) : '');
                setSpillDir(power.spillDir ?? '');
                setCpuCount(power.cpuCount || 1);
                setGpu(power.gpu ?? 'auto');
                setLoaded(true);
                checkGpu(false);
            })
            .catch(e => {
                if (alive) {
                    setError(String(e));
                    setLoaded(true);
                }
            });
        return () => {
            alive = false;
        };
    }, [workspace]);

    const save = async () => {
        if (!workspace) return;
        setSaving(true);
        setError(null);
        setSaved(false);
        try {
            await settingsSetProxy(workspace, proxy.trim() || null);
            await settingsSetAi(workspace, {
                baseUrl: aiBaseUrl.trim() || null,
                model: aiModel.trim() || null,
                apiKey: aiKey.trim() || null,
            });
            const mb = parseInt(memLimit.trim(), 10);
            const memMb = Number.isFinite(mb) && mb > 0 ? mb : null;
            const runs = parseInt(maxRuns.trim(), 10);
            await settingsSetPower(workspace, {
                maxConcurrentRuns: Number.isFinite(runs) && runs > 0 ? runs : null,
                memoryLimitMb: memMb,
                spillDir: spillDir.trim() || null,
                gpu: gpu === 'auto' ? null : gpu,
            });
            await settingsSetAllowUnsigned(workspace, allowUnsigned);
            await settingsSetContextFile(workspace, contextFile.trim() || null);
            checkGpu(false);
            setSaved(true);
            setTimeout(() => setSaved(false), 1500);
        } catch (e) {
            setError(String(e));
        } finally {
            setSaving(false);
        }
    };

    // Local UI pref - applies immediately (no Save), broadcast so App re-reads.
    const toggleDives = (next: boolean) => {
        setShowDives(next);
        savePersisted('hideDivesButton', !next);
        window.dispatchEvent(new Event('duckle:dives-visibility'));
    };

    // #372: local UI pref, applied immediately like the toolbar's; a map reads it as it opens.
    const [mapTiles, setMapTiles] = useState(readMapTiles);
    const changeMapTiles = (next: MapTiles) => {
        setMapTiles(next);
        saveMapTiles(next);
    };

    const toggleMinimap = (next: boolean) => {
        setShowMinimap(next);
        savePersisted('hideMinimap', !next);
        window.dispatchEvent(new Event('duckle:minimap-visibility'));
    };

    // Font size applies live as it changes; clamped + persisted in font-size.ts.
    const changeFontSize = (next: number) => {
        setFontSize(applyAndSaveFontSize(next));
    };

    const toggleSection = (id: string) => {
        setExpanded(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            savePersisted('settingsExpanded', [...next]);
            return next;
        });
    };

    const handleBackdrop = (e: React.MouseEvent) => {
        if (e.target === e.currentTarget) onClose();
    };
    const btn: React.CSSProperties = {
        padding: '7px 14px',
        borderRadius: 8,
        border: '1px solid var(--border-2, #2a2a2a)',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        fontWeight: 600,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
    };
    const primary: React.CSSProperties = {
        ...btn,
        background: 'var(--accent, #ff7a45)',
        borderColor: 'var(--accent, #ff7a45)',
        color: '#0a0a0a',
    };
    const aiInput: React.CSSProperties = {
        width: '100%',
        padding: '8px 10px',
        borderRadius: 8,
        border: '1px solid var(--border-2, #2a2a2a)',
        background: 'var(--bg-1, #14161c)',
        color: 'inherit',
        boxSizing: 'border-box',
    };
    const help: React.CSSProperties = { marginTop: 0, marginBottom: 8, fontSize: '0.9231rem', opacity: 0.7 };
    // The security table. Deliberately two columns of plain text rather than a grid of
    // reassurance: the second column is where the honest answers live, and a reader
    // should be able to scan for the ones that are not green.
    const secTable: React.CSSProperties = {
        display: 'flex', flexDirection: 'column', gap: 6,
        borderTop: '1px solid var(--border-2, #2a2a2a)', paddingTop: 10,
    };
    const secRow: React.CSSProperties = {
        display: 'flex', justifyContent: 'space-between', gap: 16,
        fontSize: '0.9231rem', flexWrap: 'wrap',
    };
    const secWhat: React.CSSProperties = { opacity: 0.85 };
    const secGood: React.CSSProperties = { color: 'var(--success)', textAlign: 'right' };
    const secWarn: React.CSSProperties = { color: 'var(--accent-warn, #d0902f)', textAlign: 'right' };

    return createPortal(
        <div className="modal-backdrop" onClick={handleBackdrop}>
            <div
                className="modal"
                role="dialog"
                aria-modal="true"
                aria-label={t('settings.title')}
                style={{ maxWidth: 480 }}
            >
                <div className="modal-header">
                    <div className="modal-title">{t('settings.title')}</div>
                    <button type="button" className="modal-close" onClick={onClose} aria-label={t('common.close')}>
                        <X size={16} />
                    </button>
                </div>
                <div className="modal-body">
                    {!workspace ? (
                        <p style={{ fontSize: '0.9231rem', color: 'var(--danger, #ff4d6d)', margin: '0 0 8px' }}>
                            {t('settings.needWorkspace')}
                        </p>
                    ) : null}
                    {error ? (
                        <p style={{ fontSize: '0.9231rem', color: 'var(--danger, #ff4d6d)', margin: '0 0 8px' }}>
                            {error}
                        </p>
                    ) : null}

                    <Section expanded={expanded} onToggle={toggleSection} id="appearance" title={t('settings.appearance')}>
                        <label style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>
                            {t('settings.fontSize')}
                        </label>
                        <p style={help}>
                            {t('settings.fontSizeHelp', { min: MIN_FONT_SIZE, max: MAX_FONT_SIZE })}
                        </p>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <button
                                type="button"
                                style={{ ...btn, padding: '6px 10px' }}
                                onClick={() => changeFontSize(fontSize - 1)}
                                disabled={fontSize <= MIN_FONT_SIZE}
                                aria-label={t('settings.decreaseFont')}
                            >
                                <Minus size={14} />
                            </button>
                            <span style={{ minWidth: 56, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
                                {fontSize}px
                            </span>
                            <button
                                type="button"
                                style={{ ...btn, padding: '6px 10px' }}
                                onClick={() => changeFontSize(fontSize + 1)}
                                disabled={fontSize >= MAX_FONT_SIZE}
                                aria-label={t('settings.increaseFont')}
                            >
                                <Plus size={14} />
                            </button>
                            {fontSize !== DEFAULT_FONT_SIZE ? (
                                <button
                                    type="button"
                                    style={{ ...btn, padding: '6px 10px', marginLeft: 'auto' }}
                                    onClick={() => changeFontSize(DEFAULT_FONT_SIZE)}
                                >
                                    {t('settings.reset')}
                                </button>
                            ) : null}
                        </div>
                    </Section>

                    <Section expanded={expanded} onToggle={toggleSection} id="proxy" title={t('settings.proxy')}>
                        <p style={help}>
                            {t('settings.proxyHelp')}
                        </p>
                        <input
                            id="settings-proxy"
                            type="text"
                            value={proxy}
                            onChange={e => setProxy(e.target.value)}
                            placeholder="http://user:pass@proxy.company.com:8080"
                            disabled={!loaded || !workspace}
                            spellCheck={false}
                            autoComplete="off"
                            style={aiInput}
                        />
                    </Section>

                    <Section expanded={expanded} onToggle={toggleSection} id="memory" title={t('settings.memory')}>
                        <p style={help}>
                            {t('settings.memoryHelp')}
                        </p>
                        <input
                            id="settings-mem"
                            type="number"
                            min={0}
                            value={memLimit}
                            onChange={e => setMemLimit(e.target.value)}
                            placeholder={t('settings.memoryPlaceholder')}
                            disabled={!loaded || !workspace}
                            style={aiInput}
                        />
                    </Section>

                    <Section expanded={expanded} onToggle={toggleSection} id="power" title={t('settings.power')}>
                        <p style={help}>
                            {t('settings.powerHelp')}
                        </p>
                        <label htmlFor="settings-max-runs" style={{ fontSize: '0.9231rem', opacity: 0.8 }}>
                            {t('settings.pipelinesAtOnce')}
                        </label>
                        <input
                            id="settings-max-runs"
                            type="number"
                            min={1}
                            max={64}
                            value={maxRuns}
                            onChange={e => setMaxRuns(e.target.value)}
                            placeholder={t('settings.pipelinesAtOncePlaceholder', { n: cpuCount })}
                            disabled={!loaded || !workspace}
                            style={aiInput}
                        />
                        <p style={help}>
                            {t('settings.pipelinesAtOnceHelp')}
                        </p>
                        <label htmlFor="settings-spill" style={{ fontSize: '0.9231rem', opacity: 0.8 }}>
                            {t('settings.spillFolder')}
                        </label>
                        <input
                            id="settings-spill"
                            type="text"
                            value={spillDir}
                            onChange={e => setSpillDir(e.target.value)}
                            placeholder={t('settings.spillPlaceholder')}
                            disabled={!loaded || !workspace}
                            style={aiInput}
                        />
                        <p style={help}>
                            {t('settings.spillHelp')}
                        </p>
                        {!isWebBackend() ? (
                            <>
                                <label htmlFor="settings-gpu" style={{ fontSize: '0.9231rem', opacity: 0.8 }}>
                                    {t('settings.gpu')}
                                </label>
                                <select
                                    id="settings-gpu"
                                    value={gpu}
                                    onChange={e => setGpu(e.target.value as GpuMode)}
                                    disabled={!loaded || !workspace}
                                    style={aiInput}
                                >
                                    <option value="auto">{t('settings.gpuAuto')}</option>
                                    <option value="on">{t('settings.gpuOn')}</option>
                                    <option value="off">{t('settings.gpuOff')}</option>
                                </select>
                                <p style={help}>
                                    {t('settings.gpuHelp')}
                                </p>
                                <p style={help}>
                                    {gpuChecking
                                        ? t('settings.gpuChecking')
                                        : gpuState == null
                                          ? ''
                                          : gpuState.state === 'ready'
                                            ? t('settings.gpuReady', {
                                                  backend: gpuState.backend ?? '',
                                                  cuda: gpuState.cudaVersion ?? '?',
                                                  reason: gpuState.reason
                                                      ? t('settings.gpuReadyBut', { reason: gpuState.reason })
                                                      : '',
                                              })
                                            : gpuState.state === 'off'
                                              ? t('settings.gpuOffStatus')
                                              : t('settings.gpuNotInUse', {
                                                    reason: gpuState.reason ?? t('settings.gpuNoReason'),
                                                })}{' '}
                                    <button
                                        type="button"
                                        className="btn btn-secondary"
                                        onClick={() => checkGpu(true)}
                                        disabled={gpuChecking}
                                    >
                                        {t('settings.gpuCheckAgain')}
                                    </button>
                                </p>
                            </>
                        ) : null}
                    </Section>

                    <Section expanded={expanded} onToggle={toggleSection} id="unsigned" title={t('settings.unsigned')}>
                        <p style={help}>
                            {t('settings.unsignedHelp')}
                        </p>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                            <input
                                type="checkbox"
                                checked={allowUnsigned}
                                onChange={e => setAllowUnsigned(e.target.checked)}
                                disabled={!loaded || !workspace}
                            />
                            {t('settings.allowUnsigned')}
                        </label>
                    </Section>

                    <Section expanded={expanded} onToggle={toggleSection} id="context" title={t('settings.contextFile')}>
                        <p style={help}>
                            {t('settings.contextFileHelp')}
                        </p>
                        <input
                            id="settings-context-file"
                            type="text"
                            value={contextFile}
                            onChange={e => setContextFile(e.target.value)}
                            placeholder={t('settings.contextFilePlaceholder')}
                            disabled={!loaded || !workspace}
                            spellCheck={false}
                            autoComplete="off"
                            style={aiInput}
                        />
                    </Section>

                    <Section expanded={expanded} onToggle={toggleSection} id="ai" title={t('settings.ai')}>
                        <p style={help}>
                            {t('settings.aiHelp')}
                        </p>
                        <input
                            type="text"
                            value={aiBaseUrl}
                            onChange={e => setAiBaseUrl(e.target.value)}
                            placeholder={t('settings.aiBasePlaceholder')}
                            disabled={!loaded || !workspace}
                            spellCheck={false}
                            autoComplete="off"
                            style={aiInput}
                        />
                        <input
                            type="text"
                            value={aiModel}
                            onChange={e => setAiModel(e.target.value)}
                            placeholder={t('settings.aiModelPlaceholder')}
                            disabled={!loaded || !workspace}
                            spellCheck={false}
                            autoComplete="off"
                            style={{ ...aiInput, marginTop: 8 }}
                        />
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                            <button
                                type="button"
                                onClick={async () => {
                                    setAiListing(true);
                                    setAiListError('');
                                    try {
                                        const got = await aiModels(workspace ?? '', aiBaseUrl || null, aiKey || null);
                                        setAiChoices(got);
                                        if (got.length === 0) setAiListError(t('settings.aiNoModels'));
                                    } catch (e) {
                                        setAiChoices(null);
                                        setAiListError(e instanceof Error ? e.message : String(e));
                                    } finally {
                                        setAiListing(false);
                                    }
                                }}
                                disabled={!loaded || !workspace || !aiBaseUrl || aiListing}
                                style={{ ...aiInput, width: 'auto', cursor: 'pointer' }}
                            >
                                {aiListing ? t('settings.aiFetching') : t('settings.aiFetchModels')}
                            </button>
                            {aiChoices && aiChoices.some(m => m.chat) && (
                                <select
                                    value=""
                                    onChange={e => e.target.value && setAiModel(e.target.value)}
                                    style={{ ...aiInput, flex: 1 }}
                                >
                                    <option value="">
                                        {t('settings.aiPickModel', { n: aiChoices.filter(m => m.chat).length })}
                                    </option>
                                    {aiChoices.filter(m => m.chat).map(m => (
                                        <option key={m.id} value={m.id}>{m.id}</option>
                                    ))}
                                </select>
                            )}
                        </div>
                        {aiListError && <p style={{ ...help, color: '#f0803c' }}>{aiListError}</p>}
                        {aiChoices && aiChoices.some(m => !m.chat) && (
                            <p style={help}>
                                {t('settings.aiNonChatHelp', {
                                    skipped: aiChoices.filter(m => !m.chat).length,
                                    total: aiChoices.length,
                                })}
                            </p>
                        )}
                        <input
                            type="password"
                            value={aiKey}
                            onChange={e => setAiKey(e.target.value)}
                            placeholder={t('settings.aiKeyPlaceholder')}
                            disabled={!loaded || !workspace}
                            spellCheck={false}
                            autoComplete="off"
                            style={{ ...aiInput, marginTop: 8 }}
                        />
                    </Section>

                    <Section expanded={expanded} onToggle={toggleSection} id="toolbar" title={t('settings.toolbar')}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '1rem', cursor: 'pointer' }}>
                            <input type="checkbox" checked={showDives} onChange={e => toggleDives(e.target.checked)} />
                            {t('settings.showDives')}
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '1rem', cursor: 'pointer', marginTop: 10 }}>
                            <input type="checkbox" checked={showMinimap} onChange={e => toggleMinimap(e.target.checked)} />
                            {t('settings.showMinimap')}
                        </label>
                    </Section>

                    <Section expanded={expanded} onToggle={toggleSection} id="maptiles" title={t('settings.mapTiles')}>
                        <p style={help}>
                            {t('settings.mapTilesHelp')}
                        </p>
                        <input
                            id="settings-map-tiles"
                            type="text"
                            value={mapTiles.url}
                            onChange={e => changeMapTiles({ ...mapTiles, url: e.target.value })}
                            placeholder="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                            spellCheck={false}
                            autoComplete="off"
                            style={aiInput}
                        />
                        {mapTiles.url.trim() && !usableTileUrl(mapTiles.url) ? (
                            <p style={{ ...help, marginTop: 6, color: 'var(--danger, #ff4d6d)', opacity: 1 }}>
                                {t('settings.mapTilesInvalid')}
                            </p>
                        ) : null}
                        <input
                            id="settings-map-attribution"
                            type="text"
                            value={mapTiles.attribution}
                            onChange={e => changeMapTiles({ ...mapTiles, attribution: e.target.value })}
                            placeholder={t('settings.mapAttributionPlaceholder')}
                            spellCheck={false}
                            autoComplete="off"
                            style={{ ...aiInput, marginTop: 8 }}
                        />
                    </Section>

                    <Section expanded={expanded} onToggle={toggleSection} id="security" title={t('settings.security')}>
                        <p style={help}>
                            {t('settings.securityHelp')}
                        </p>

                        <div style={secTable}>
                            <div style={secRow}>
                                <span style={secWhat}>{t('settings.secConnectionSecrets')}</span>
                                <span style={secGood}>{t('settings.secAesPerValue')}</span>
                            </div>
                            <div style={secRow}>
                                <span style={secWhat}>{t('settings.secServerApiKeys')}</span>
                                <span style={secGood}>{t('settings.secAes')}</span>
                            </div>
                            <div style={secRow}>
                                <span style={secWhat}>{t('settings.secCachedGitToken')}</span>
                                <span style={secGood}>{t('settings.secAes')}</span>
                            </div>
                            <div style={secRow}>
                                <span style={secWhat}>{t('settings.secDecryptKey')}</span>
                                <span style={secWarn}>
                                    {t('settings.secDecryptKeyValue')}
                                </span>
                            </div>
                            <div style={secRow}>
                                <span style={secWhat}>{t('settings.secContextVars')}</span>
                                <span style={secWarn}>{t('settings.secPlainOnDisk')}</span>
                            </div>
                            <div style={secRow}>
                                <span style={secWhat}>{t('settings.secAiAndProxy')}</span>
                                <span style={secWarn}>{t('settings.secPlainSettings')}</span>
                            </div>
                            <div style={secRow}>
                                <span style={secWhat}>{t('settings.secPipelineValues')}</span>
                                <span style={secWarn}>{t('settings.secPlainEnvHint')}</span>
                            </div>
                        </div>

                        <p style={{ ...help, marginTop: 12 }}>
                            {t('settings.securityNote')}
                        </p>

                        <p style={{ ...help, marginTop: 12 }}>
                            <b>{t('settings.noTelemetry')}</b> {t('settings.noTelemetryHelp')}
                        </p>

                        {workspace ? (
                            <p style={{ ...help, marginTop: 12, wordBreak: 'break-all' }}>
                                {t('settings.thisWorkspace', { path: workspace })}
                            </p>
                        ) : null}

                        <button
                            type="button"
                            style={btn}
                            onClick={() =>
                                void openExternal(
                                    'https://github.com/slothflowlabs/duckle/blob/main/docs/current/client-server-architecture.md',
                                )
                            }
                        >
                            {t('settings.readArchitecture')}
                        </button>
                    </Section>

                    <Section expanded={expanded} onToggle={toggleSection} id="tour" title={t('settings.firstRun')}>
                        <p style={help}>
                            {t('settings.firstRunHelp')}
                        </p>
                        <button
                            type="button"
                            style={btn}
                            onClick={() => {
                                // Closed first, then dispatched: the tour spotlights elements on
                                // the workspace behind this modal, and starting it while the modal
                                // is still up would dim and cover the very thing it points at.
                                onClose();
                                setTimeout(() => window.dispatchEvent(new Event('duckle:start-tour')), 250);
                            }}
                        >
                            {t('settings.replayTour')}
                        </button>
                        <p style={{ ...help, marginTop: 14 }}>
                            {t('settings.setupAgainHelp')}
                        </p>
                        <button
                            type="button"
                            style={btn}
                            onClick={() => {
                                onClose();
                                setTimeout(
                                    () => window.dispatchEvent(new Event('duckle:reset-setup')),
                                    250,
                                );
                            }}
                        >
                            {t('settings.runSetupAgain')}
                        </button>
                    </Section>
                </div>
                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button type="button" style={btn} onClick={onClose}>
                        {t('common.close')}
                    </button>
                    <button type="button" style={primary} onClick={save} disabled={saving || !workspace}>
                        {saving ? <Loader2 size={14} className="spin" /> : saved ? <Check size={14} /> : null}
                        {saved ? t('settings.saved') : t('common.save')}
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
}

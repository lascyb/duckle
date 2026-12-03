import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { History, RotateCcw, Save, Trash2, X } from 'lucide-react';
import {
    watermarkClear,
    watermarkList,
    watermarkSet,
    type WatermarkEntry,
} from '../tauri-bridge';

type Props = {
    // The pipeline's file name, which its state is kept under; the name is shown.
    pipelineId: string;
    pipelineName: string;
    workspacePath: string | null;
    onClose: () => void;
};

// Backfill: inspect and reset the saved state that xf.incremental (a
// high-water mark) and src.ducklake.changes (a CDC snapshot id) advance only
// on a fully successful run. Editing it replays from an earlier point; clearing
// it forces a full reload on the next run. State only appears here after a node
// has run at least once and written state.
export default function BackfillModal({ pipelineId, pipelineName, workspacePath, onClose }: Props) {
    const { t } = useTranslation();
    const [entries, setEntries] = useState<WatermarkEntry[]>([]);
    // node_id -> edited value (controlled inputs)
    const [drafts, setDrafts] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const reload = useCallback(async () => {
        if (!workspacePath) {
            setEntries([]);
            setLoading(false);
            return;
        }
        setLoading(true);
        const list = await watermarkList(workspacePath, pipelineName, pipelineId);
        setEntries(list);
        setDrafts(Object.fromEntries(list.map(e => [e.node_id, e.value])));
        setLoading(false);
    }, [workspacePath, pipelineName, pipelineId]);

    useEffect(() => {
        void reload();
    }, [reload]);

    const handleBackdrop = (e: React.MouseEvent) => {
        if (e.target === e.currentTarget) onClose();
    };

    const save = async (entry: WatermarkEntry) => {
        if (!workspacePath) return;
        setBusy(entry.node_id);
        setError(null);
        try {
            await watermarkSet(
                workspacePath,
                pipelineName,
                entry.node_id,
                entry.kind,
                drafts[entry.node_id] ?? entry.value,
                entry.value_type,
                pipelineId,
            );
            await reload();
        } catch (e) {
            setError(String(e));
        } finally {
            setBusy(null);
        }
    };

    const clear = async (entry: WatermarkEntry) => {
        if (!workspacePath) return;
        setBusy(entry.node_id);
        setError(null);
        try {
            await watermarkClear(workspacePath, pipelineName, entry.node_id, pipelineId);
            await reload();
        } catch (e) {
            setError(String(e));
        } finally {
            setBusy(null);
        }
    };

    return createPortal(
        <div className="modal-backdrop" onClick={handleBackdrop}>
            <div className="modal modal-backfill">
                <div className="modal-header">
                    <div className="modal-title-row">
                        <History size={16} className="modal-title-icon" />
                        <div>
                            <div className="modal-title">{t('backfill.title')}</div>
                            <div className="modal-subtitle">
                                {t('backfill.pipeline')} <b>{pipelineName}</b>
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        className="modal-close"
                        onClick={onClose}
                        aria-label={t('common.close')}
                    >
                        <X size={16} />
                    </button>
                </div>

                <div className="modal-body modal-backfill-body">
                    <p className="backfill-intro">
                        {t('backfill.intro')}
                    </p>

                    {error ? <div className="backfill-error">{error}</div> : null}

                    {loading ? (
                        <div className="backfill-empty">{t('schedule.loading')}</div>
                    ) : entries.length === 0 ? (
                        <div className="backfill-empty">
                            {t('backfill.empty')}
                        </div>
                    ) : (
                        <table className="backfill-table">
                            <thead>
                                <tr>
                                    <th>{t('backfill.node')}</th>
                                    <th>{t('backfill.kind')}</th>
                                    <th>{t('backfill.value')}</th>
                                    <th></th>
                                </tr>
                            </thead>
                            <tbody>
                                {entries.map(e => (
                                    <tr key={e.node_id}>
                                        <td className="backfill-node">{e.node_id}</td>
                                        <td>
                                            <span className="backfill-kind">{e.kind}</span>
                                            {e.value_type ? (
                                                <span className="backfill-type">{e.value_type}</span>
                                            ) : null}
                                        </td>
                                        <td>
                                            <input
                                                className="modal-input backfill-value"
                                                disabled={e.editable === false}
                                                title={
                                                    e.editable === false
                                                        ? t('backfill.cannotResume', { kind: e.kind })
                                                        : undefined
                                                }
                                                value={drafts[e.node_id] ?? ''}
                                                onChange={ev =>
                                                    setDrafts(d => ({
                                                        ...d,
                                                        [e.node_id]: ev.target.value,
                                                    }))
                                                }
                                                spellCheck={false}
                                            />
                                        </td>
                                        <td className="backfill-actions">
                                            <button
                                                type="button"
                                                className="backfill-btn"
                                                disabled={
                                                    busy === e.node_id ||
                                                    e.editable === false ||
                                                    (drafts[e.node_id] ?? e.value) === e.value
                                                }
                                                onClick={() => save(e)}
                                                title={t('backfill.saveWatermark')}
                                            >
                                                <Save size={13} /> {t('common.save')}
                                            </button>
                                            <button
                                                type="button"
                                                className="backfill-btn backfill-btn-danger"
                                                disabled={busy === e.node_id}
                                                onClick={() => clear(e)}
                                                title={t('backfill.clearState')}
                                            >
                                                <Trash2 size={13} /> {t('backfill.clear')}
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}

                    <button type="button" className="backfill-refresh" onClick={() => void reload()}>
                        <RotateCcw size={13} /> {t('backfill.refresh')}
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}

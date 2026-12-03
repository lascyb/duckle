import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { ListTree, Clipboard } from 'lucide-react';
import type { Edge, Node } from '@xyflow/react';
import { compilePipelineSql, type StageSql } from '../tauri-bridge';
import { copyText } from '../tauri-io';
import type { DuckleNodeData } from '../pipeline-types';

type Props = {
    nodes: Node<DuckleNodeData>[];
    edges: Edge[];
    /** Saved connections resolve from here, as they do for a run (#363). */
    workspacePath: string | null;
};

// Live view of the compiled DuckDB SQL. Recompiles whenever the graph
// changes so the user can see exactly what each node lowers to (and
// catch planner-time errors - missing columns, bad joins - without
// having to run the pipeline).
export default function PlanView({ nodes, edges, workspacePath }: Props) {
    const { t } = useTranslation();
    const [stages, setStages] = useState<StageSql[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        let cancelled = false;
        if (nodes.length === 0) {
            setStages(null);
            setError(null);
            return;
        }
        setLoading(true);
        // Small debounce so we don't recompile on every keystroke while
        // the user edits node properties.
        const handle = setTimeout(async () => {
            try {
                const result = await compilePipelineSql(nodes, edges, workspacePath);
                if (cancelled) return;
                if (result === null) {
                    setStages(null);
                    setError(null); // browser/dev mode: engine not available
                } else {
                    setStages(result);
                    setError(null);
                }
            } catch (err) {
                if (cancelled) return;
                setStages(null);
                setError(String(err));
            } finally {
                if (!cancelled) setLoading(false);
            }
        }, 250);
        return () => {
            cancelled = true;
            clearTimeout(handle);
        };
    }, [nodes, edges, workspacePath]);

    if (nodes.length === 0) {
        return (
            <div className="empty-state">
                <ListTree size={32} strokeWidth={1.4} className="empty-icon" />
                <div className="empty-title">{t('planView.title')}</div>
                <div className="empty-desc">
                    {t('planView.empty')}
                </div>
            </div>
        );
    }

    if (error) {
        return (
            <div className="plan-view">
                <div className="plan-error">
                    <div className="plan-error-title">{t('planView.doesNotCompile')}</div>
                    <pre className="plan-error-body">{error}</pre>
                </div>
            </div>
        );
    }

    if (!stages) {
        return (
            <div className="empty-state">
                <ListTree size={32} strokeWidth={1.4} className="empty-icon" />
                <div className="empty-title">{t('planView.title')}</div>
                <div className="empty-desc">
                    {loading
                        ? t('planView.compiling')
                        : t('planView.desktopOnly')}
                </div>
            </div>
        );
    }

    const fullSql = stages
        .map(s => `-- ${s.kind.toUpperCase()} · ${s.label} (${s.node_id})\n${s.sql};`)
        .join('\n\n');

    return (
        <div className="plan-view">
            <div className="plan-view-toolbar">
                <span className="plan-view-count">
                    {stages.length === 1 ? t('planView.stageOne', { count: stages.length }) : t('planView.stageMany', { count: stages.length })}
                </span>
                <button
                    type="button"
                    className="plan-copy-btn"
                    onClick={() => void copyText(fullSql)}
                    title="{t('planView.copyAllSql')}"
                >
                    <Clipboard size={12} /> {t('planView.copySql')}
                </button>
            </div>
            <div className="plan-stages">
                {stages.map(s => (
                    <div className="plan-stage" key={s.node_id}>
                        <div className="plan-stage-head">
                            <span className={`plan-stage-kind plan-stage-kind-${s.kind}`}>
                                {s.kind}
                            </span>
                            <span className="plan-stage-label">{s.label}</span>
                            <span className="plan-stage-id">{s.node_id}</span>
                        </div>
                        <pre className="plan-stage-sql">{s.sql};</pre>
                    </div>
                ))}
            </div>
        </div>
    );
}

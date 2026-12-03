import { useTranslation } from 'react-i18next';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

type Props = {
    /** The link, as people read it: "Read orders -> Keep paid". */
    linkLabel: string;
    /** The breakpoint's condition now, or empty when the link has none. */
    condition: string;
    /** Save a condition; an empty one takes the breakpoint off. */
    onSave: (condition: string) => void;
    onCancel: () => void;
};

/**
 * Set the breakpoint on a link: a SQL condition on the rows that go down it. A
 * run started in the editor stops after the link's source step when any row
 * matches, and shows those rows; scheduled and deployed runs ignore it.
 */
export default function BreakpointModal({ linkLabel, condition, onSave, onCancel }: Props) {
    const { t } = useTranslation();
    const [draft, setDraft] = useState(condition);
    const ref = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        setTimeout(() => ref.current?.focus(), 30);
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onCancel();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onCancel]);

    return createPortal(
        <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            onClick={e => {
                if (e.target === e.currentTarget) onCancel();
            }}
        >
            <div className="modal modal-edge-editor">
                <div className="modal-header">
                    <div className="modal-title">{t('breakpoint.title', { link: linkLabel })}</div>
                    <button type="button" className="modal-close" onClick={onCancel} aria-label={t('common.close')}>
                        <X size={16} />
                    </button>
                </div>
                <div className="modal-body">
                    <div className="modal-field">
                        <label className="modal-field-label">{t('breakpoint.stopWhen')}</label>
                        <textarea
                            ref={ref}
                            className="modal-input modal-input-path"
                            value={draft}
                            placeholder="amount < 0 OR customer_id IS NULL"
                            onChange={e => setDraft(e.target.value)}
                            onKeyDown={e => {
                                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                                    e.preventDefault();
                                    onSave(draft);
                                }
                            }}
                            rows={3}
                            spellCheck={false}
                        />
                        <div className="modal-field-hint">
                            {t('breakpoint.intro')}
                        </div>
                    </div>
                </div>
                <div className="modal-footer">
                    {condition ? (
                        <button type="button" className="btn btn-secondary" onClick={() => onSave('')}>
                            {t('breakpoint.remove')}
                        </button>
                    ) : null}
                    <button type="button" className="btn btn-secondary" onClick={onCancel}>
                        {t('common.cancel')}
                    </button>
                    <button type="button" className="btn btn-primary" onClick={() => onSave(draft)}>
                        {t('common.save')}
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}

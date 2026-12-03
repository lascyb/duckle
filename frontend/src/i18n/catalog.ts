import type { TFunction } from 'i18next';

/**
 * Stable, dot-free slug for a source English string so i18next nesting
 * stays intact. Must stay in lockstep with the Python generator that
 * writes manifest.text.* keys (djb2, unsigned 32-bit, 8 hex digits).
 */
export function manifestTextSlug(text: string): string {
    let base = text.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (!base) base = 'x';
    if (/^[0-9]/.test(base)) base = 'n_' + base;
    if (base.length > 60) base = base.slice(0, 60);
    return `${base}_${djb2Hex(text)}`;
}

function djb2Hex(text: string): string {
    let h = 5381;
    for (let i = 0; i < text.length; i++) {
        h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

export type ManifestTextPart =
    | 'label'
    | 'description'
    | 'placeholder'
    | 'help'
    | 'section'
    | 'option'
    | 'port';

/** Translate a unique manifest English string via manifest.text.<part>.<slug>. */
export function tManifestText(t: TFunction, part: ManifestTextPart, fallback: string): string {
    if (!fallback) return fallback;
    // Manifest help text often contains JSON, {placeholders} and {{mustache}}
    // examples. Disable interpolation so those stay literal.
    const via = t(`manifest.text.${part}.${manifestTextSlug(fallback)}`, {
        defaultValue: '',
        interpolation: { prefix: '__never__', suffix: '__never__' },
    });
    return via || fallback;
}

/** Translate a manifest field string, falling back to the English source text. */
export function tManifestField(
    t: TFunction,
    componentId: string | undefined,
    fieldKey: string,
    part: 'label' | 'description' | 'placeholder' | 'help',
    fallback: string,
): string {
    const specific = componentId
        ? t(`manifest.${componentId}.fields.${fieldKey}.${part}`, { defaultValue: '', interpolation: { prefix: '__never__', suffix: '__never__' } })
        : '';
    if (specific) return specific;
    const common = t(`manifest.common.${fieldKey}.${part}`, { defaultValue: '', interpolation: { prefix: '__never__', suffix: '__never__' } });
    if (common) return common;
    return tManifestText(t, part, fallback);
}

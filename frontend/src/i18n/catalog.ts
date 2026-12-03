import type { TFunction } from 'i18next';

/** Translate a manifest field string, falling back to the English source text. */
export function tManifestField(
    t: TFunction,
    componentId: string | undefined,
    fieldKey: string,
    part: 'label' | 'description' | 'placeholder' | 'help',
    fallback: string,
): string {
    const specific = componentId
        ? t(`manifest.${componentId}.fields.${fieldKey}.${part}`, { defaultValue: '' })
        : '';
    if (specific) return specific;
    const common = t(`manifest.common.${fieldKey}.${part}`, { defaultValue: '' });
    if (common) return common;
    return fallback;
}

import { useCallback, useEffect, useState } from 'react';
import { detectBrowserLang, getStoredLang, setStoredLang, translate, type Lang } from './i18n';

export function useI18n() {
  const [lang, setLangState] = useState<Lang>(() => detectBrowserLang());

  useEffect(() => {
    let mounted = true;
    getStoredLang().then(l => {
      if (mounted) setLangState(l);
    });

    const listener = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => {
      if (area === 'local' && changes.velox_language) {
        const next = changes.velox_language.newValue;
        if (next === 'es' || next === 'en') setLangState(next);
      }
    };
    try {
      browser.storage.onChanged.addListener(listener);
    } catch { /* ignore */ }

    return () => {
      mounted = false;
      try {
        browser.storage.onChanged.removeListener(listener);
      } catch { /* ignore */ }
    };
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars),
    [lang]
  );

  const setLang = useCallback(async (next: Lang) => {
    setLangState(next);
    await setStoredLang(next);
  }, []);

  return { lang, t, setLang };
}

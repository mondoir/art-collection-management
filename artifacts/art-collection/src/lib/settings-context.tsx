import { bindCollection, guardRequests } from "@/lib/collection-guard";
import { bindSession } from "@/lib/session-context";
import { loadPhrases, say } from "@/lib/i18n/phrase";
import { Fragment, createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  useGetOrgSettings, getGetOrgSettingsQueryKey,
  useGetCurrentUser,
  getGetCurrentUserQueryKey,
  type OrgSettings,
  type CurrentOperator,
} from "@workspace/api-client-react";
import { currentUser } from "./current-user";
import { setActiveFormatConfig, displayMoney } from "@/lib/format";
import {
  SUPPORTED_LANGUAGES,
  getAvailableLanguages,
  isRtlLanguage,
  loadLocale,
  normalizeLangCode,
  setTranslationOverrides,
  translate,
  translateEnum,
  translateError,
  type LanguageOption,
  type SupportedLanguage,
  type TranslationKey,
} from "@/lib/i18n";

const LANG_STORAGE_KEY = "mondoir_ui_lang";

function readCachedLang(): SupportedLanguage {
  try {
    return normalizeLangCode(localStorage.getItem(LANG_STORAGE_KEY));
  } catch {
    return "en";
  }
}

interface AppRuntimeContextValue {
  settings: OrgSettings | null;
  operator: CurrentOperator | null;
  lang: SupportedLanguage;
  isRtl: boolean;
  availableLanguages: LanguageOption[];
  setLang: (code: string) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  tEnum: (value?: string | null) => string;
  tError: (err: unknown, fallback?: string) => string;
  formatMoney: (value: string | number | null | undefined, currency: string | null | undefined, amountOnly?: boolean) => string;
}

const DEFAULT_RUNTIME_CONTEXT: AppRuntimeContextValue = {
  settings: null,
  operator: null,
  lang: "en",
  isRtl: false,
  availableLanguages: [...SUPPORTED_LANGUAGES],
  setLang: () => {},
  t: (key, params) => translate("en", key, params),
  tEnum: (v) => translateEnum("en", v),
  tError: (err, fallback) => translateError("en", err, fallback),
  formatMoney: (value, currency, amountOnly) => displayMoney(value, currency, undefined, amountOnly),
};

const CONTEXT_SYMBOL = Symbol.for("mondoir.appRuntimeContext");
const g = globalThis as Record<symbol, ReturnType<typeof createContext<AppRuntimeContextValue>> | undefined>;
const AppRuntimeContext = (g[CONTEXT_SYMBOL] ??= createContext<AppRuntimeContextValue>(DEFAULT_RUNTIME_CONTEXT));

function isUnauthorizedErr(err: unknown): boolean {
  const e = err as { status?: number; response?: { status?: number } } | null;
  return (e?.status ?? e?.response?.status) === 401;
}

export function AppRuntimeProvider({ children }: { children: ReactNode }) {
  const { data: operator } = useGetCurrentUser({
    query: {
      queryKey: getGetCurrentUserQueryKey(),
      queryFn: currentUser,
      retry: (failureCount, err) => !isUnauthorizedErr(err) && failureCount < 4,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 5000),
      // A role or sign-in ended by an administrator is noticed on return.
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
  });
  // Settings are readable only with a session, so none are asked for without one.
  const { data: settings } = useGetOrgSettings({ query: { enabled: !!operator, queryKey: getGetOrgSettingsQueryKey() } });
  useEffect(() => bindCollection(operator?.collectionGeneration), [operator?.collectionGeneration]);
  const token = (operator as { csrfToken?: string } | undefined)?.csrfToken;
  useEffect(() => {
    guardRequests();
    bindSession(token, operator?.user.role);
  }, [token, operator?.user.role]);
  const [lang, setLangState] = useState<SupportedLanguage>(readCachedLang);
  const [, setLocaleRevision] = useState(0);
  const lastSyncedServerLangRef = useRef<string | null>(null);

  const applyLanguage = useCallback((rawCode: string) => {
    const next = normalizeLangCode(rawCode);
    setLangState(next);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    document.documentElement.lang = next;
    document.documentElement.dir = isRtlLanguage(next) ? "rtl" : "ltr";
    void loadLocale(next).then(() => {
      setLocaleRevision((r) => r + 1);
    });
  }, []);

  const [languageAsked, setLanguageAsked] = useState(false);

  // Load pre-auth server defaultLanguage on initial boot so Bootstrap, Login, and Setup Wizard open natively in the shipped language
  useEffect(() => {
    let cancelled = false;
    void loadLocale(lang).then(() => {
      if (!cancelled) setLocaleRevision((r) => r + 1);
    });
    document.documentElement.lang = lang;
    document.documentElement.dir = isRtlLanguage(lang) ? "rtl" : "ltr";

    fetch(`${import.meta.env.BASE_URL}api/auth/setup-status`, { credentials: "include", signal: AbortSignal.timeout(8000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { defaultLanguage?: string } | null) => {
        if (cancelled || !data?.defaultLanguage) return;
        const serverLang = normalizeLangCode(data.defaultLanguage);
        applyLanguage(serverLang);
      })
      .catch(() => {
        // offline or booting; cached lang remains active
      })
      .finally(() => {
        if (!cancelled) setLanguageAsked(true);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // R6-11: Synchronize with org_settings.language only when the server value itself changes (never override unsaved user selection)
  useEffect(() => {
    if (!settings) return;
    const serverOverrides = (settings as { translationOverrides?: Record<string, Record<string, string>> }).translationOverrides;
    if (serverOverrides && typeof serverOverrides === "object") {
      setTranslationOverrides(serverOverrides);
      setLocaleRevision((r) => r + 1);
    }
    if (settings.language) {
      const normalizedServer = normalizeLangCode(settings.language);
      if (lastSyncedServerLangRef.current !== normalizedServer) {
        lastSyncedServerLangRef.current = normalizedServer;
        applyLanguage(normalizedServer);
      }
    }
    setActiveFormatConfig({
      currencyCode: settings.currencyCode,
      currencySymbol: settings.currencySymbol,
      locale: settings.locale,
      dateFormat: settings.dateFormat,
      timezone: settings.timezone,
      regionCountry: settings.regionCountry,
      taxLabel: settings.taxLabel,
      taxRatePct: settings.taxRatePct,
    });
  }, [settings, applyLanguage]);

  const [phraseLang, setPhraseLang] = useState("en");
  useEffect(() => {
    let cancelled = false;
    void loadPhrases(lang).finally(() => {
      if (!cancelled) setPhraseLang(lang);
    });
    return () => {
      cancelled = true;
    };
  }, [lang]);

  // No screen is shown until the installation's language is known and loaded:
  // drawing it again afterwards would throw away what was typed into it.
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (languageAsked && phraseLang === lang) setStarted(true);
  }, [languageAsked, phraseLang, lang]);

  const formatMoney = (value: string | number | null | undefined, currency: string | null | undefined, amountOnly = false) => {
    const shown = displayMoney(value, currency, settings?.locale, amountOnly);
    return shown === "Not valued" ? say("Not valued") : shown === "Currency unavailable" ? say("Currency unavailable") : shown;
  };

  return (
    <AppRuntimeContext.Provider
      value={{
        settings: settings ?? null,
        operator: operator ?? null,
        lang,
        isRtl: isRtlLanguage(lang),
        availableLanguages: getAvailableLanguages(),
        setLang: applyLanguage,
        t: (key, params) => translate(lang, key, params),
        tEnum: (v) => translateEnum(lang, v),
        tError: (err, fallback) => translateError(lang, err, fallback),
        formatMoney,
      }}
    >
      {/* Screens are drawn again once their text for the language has arrived. */}
      <Fragment key={phraseLang}>{started ? children : <div className="min-h-[100dvh] bg-background" aria-busy="true" />}</Fragment>
    </AppRuntimeContext.Provider>
  );
}

export function useAppRuntime() {
  return useContext(AppRuntimeContext);
}

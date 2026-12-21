export type Lang = 'ja' | 'en' | 'unknown';

export interface LangConfig {
  contextUnit: 'word' | 'segment';
  contextCount: number;
  longTextThreshold: number;
  minCitedLength: number;
  normalizeCase: boolean;
  normalizeKana: boolean;
  normalizeWidth: boolean;
}

export const LANG_CONFIG: Record<'ja' | 'en', LangConfig> = {
  en: {
    contextUnit: 'word',
    contextCount: 3,
    longTextThreshold: 60,
    minCitedLength: 5,
    normalizeCase: true,
    normalizeKana: false,
    normalizeWidth: false,
  },
  ja: {
    contextUnit: 'segment',
    contextCount: 6,
    longTextThreshold: 30,
    minCitedLength: 4,
    normalizeCase: false,
    normalizeKana: true,
    normalizeWidth: true,
  },
};

export interface CitationHint {
  source_version?: string;
  start_index?: number;
  end_index?: number;
  page_hint?: number;
}

export interface SourceLocation {
  source_version?: string;
  start_index?: number;
  end_index?: number;
  hint_used?: boolean;
  source_origin?: 'remote' | 'provided';
}

export interface GenerateInput extends CitationHint {
  source_text?: string;
  source_pages?: string[];
  url: string;
  cited_text: string;
  lang?: Lang;
  context_count?: number;
}

export interface GenerateSuccess extends SourceLocation {
  fragment_url: string;
  detected_lang: Lang;
  is_unique: boolean;
  context_used: boolean;
  match_count: number;
  page_number?: number;
  end_page_number?: number;
  /** The actual text found on the page (original, pre-normalization) */
  matched_text?: string;
  /** Text surrounding the match for context verification */
  surrounding_context?: string;
  /** True if the URL path is disallowed by the site's robots.txt */
  robots_warning?: boolean;
}

export interface VerifyClaimInput extends CitationHint {
  quote?: string;
  url: string;
  claim: string;
  lang?: Lang;
}

export interface ClaimVerification extends SourceLocation {
  candidates?: import('./lib/retrieval.js').Candidate[];
  assessment?: import('./lib/decision.js').Assessment;
  evidence?: import('./lib/retrieval.js').Candidate;
  quote?: string;
  claim: string;
  url: string;
  status: 'verified' | 'not_found' | 'fetch_failed';
  fragment_url?: string;
  matched_text?: string;
  surrounding_context?: string;
  page_number?: number;
  end_page_number?: number;
  message?: string;
  /** True if the URL path is disallowed by the site's robots.txt */
  robots_warning?: boolean;
}

export interface VerifyClaimsResult {
  results: ClaimVerification[];
  summary: {
    total: number;
    verified: number;
    not_found: number;
    fetch_failed: number;
  };
}

export type GenerateErrorCode =
  | 'AMBIGUOUS'
  | 'NOT_FOUND'
  | 'FETCH_FAILED'
  | 'INVALID_URL'
  | 'TEXT_TOO_SHORT'
  | 'ENCODE_TOO_LONG';

export interface GenerateError {
  error: GenerateErrorCode;
  message: string;
  url: string;
  suggestion?: string;
}

export type GenerateResult = GenerateSuccess | GenerateError;

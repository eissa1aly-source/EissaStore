import React, { useState } from 'react';
import { ClipboardPaste, Eye, EyeOff, Check, X } from 'lucide-react';

export function cleanPastedTokenText(raw: string, stripEnvKeyPrefix = false): string {
  let cleaned = raw.replace(/\r/g, '').trim();
  if (!cleaned) return '';

  // If multiple lines were pasted into a single-line field, keep the first non-empty line
  if (cleaned.includes('\n')) {
    const firstNonEmpty = cleaned
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 0 && !l.startsWith('#'));
    if (firstNonEmpty) cleaned = firstNonEmpty;
  }

  // Strip KEY=VALUE prefix when pasting an .env line directly into a value field
  if (stripEnvKeyPrefix && /^[A-Za-z_][A-Za-z0-9_.-]{1,64}\s*=\s*.+$/.test(cleaned)) {
    const eqIdx = cleaned.indexOf('=');
    if (eqIdx !== -1) {
      cleaned = cleaned.slice(eqIdx + 1).trim();
    }
  }

  // Strip surrounding single or double quotes
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2)
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  return cleaned;
}

interface TokenInputWithPasteProps {
  value: string;
  onChangeValue: (next: string) => void;
  placeholder?: string;
  required?: boolean;
  isSecret?: boolean;
  showSecret?: boolean;
  onToggleSecret?: () => void;
  stripEnvKeyPrefix?: boolean;
  inputType?: 'text' | 'password' | 'url';
  dir?: 'ltr' | 'rtl';
  className?: string;
  ariaLabel?: string;
}

export function TokenInputWithPaste({
  value,
  onChangeValue,
  placeholder,
  required,
  isSecret = false,
  showSecret = false,
  onToggleSecret,
  stripEnvKeyPrefix = true,
  inputType,
  dir = 'ltr',
  className = '',
  ariaLabel,
}: TokenInputWithPasteProps) {
  const [pastedFeedback, setPastedFeedback] = useState(false);
  const [manualPasteOpen, setManualPasteOpen] = useState(false);

  const resolvedType =
    inputType || (isSecret ? (showSecret ? 'text' : 'password') : 'text');

  const applyCleanText = (raw: string) => {
    const cleaned = cleanPastedTokenText(raw, stripEnvKeyPrefix);
    if (cleaned) {
      onChangeValue(cleaned);
      setPastedFeedback(true);
      window.setTimeout(() => setPastedFeedback(false), 1400);
      setManualPasteOpen(false);
    }
  };

  const handleNativePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const raw = e.clipboardData?.getData('text/plain') || e.clipboardData?.getData('text') || '';
    if (!raw) return;
    e.preventDefault();
    const cleaned = cleanPastedTokenText(raw, stripEnvKeyPrefix);
    onChangeValue(cleaned);
    setPastedFeedback(true);
    window.setTimeout(() => setPastedFeedback(false), 1400);
  };

  const handlePasteButtonClick = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          applyCleanText(text);
          return;
        }
      }
    } catch {
      // Clipboard API blocked inside embedded iframe or permission denied -> open instant manual paste slot
    }
    setManualPasteOpen((prev) => !prev);
  };

  const rightPadClass = isSecret && onToggleSecret ? 'pl-16' : 'pl-9';

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <input
          required={required}
          type={resolvedType}
          dir={dir}
          value={value}
          onChange={(e) => onChangeValue(e.target.value)}
          onPaste={handleNativePaste}
          placeholder={placeholder}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          aria-label={ariaLabel}
          className={`w-full ${rightPadClass} pr-3 py-2 text-xs sm:text-sm font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/40 ${className}`}
        />

        <div className="absolute left-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          <button
            type="button"
            onClick={handlePasteButtonClick}
            title="لصق سريع من الحافظة"
            aria-label="لصق من الحافظة"
            className="p-1 text-slate-400 hover:text-teal-600 dark:hover:text-teal-400 rounded transition-colors"
          >
            {pastedFeedback ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <ClipboardPaste className="w-3.5 h-3.5" />
            )}
          </button>

          {isSecret && onToggleSecret && (
            <button
              type="button"
              onClick={onToggleSecret}
              title={showSecret ? 'إخفاء القيمة' : 'إظهار القيمة'}
              aria-label={showSecret ? 'إخفاء القيمة' : 'إظهار القيمة'}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded transition-colors"
            >
              {showSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {manualPasteOpen && (
        <div className="flex items-center gap-1.5 p-1.5 bg-teal-50/70 dark:bg-teal-950/30 border border-teal-300 dark:border-teal-800 rounded-lg">
          <input
            type="text"
            autoFocus
            dir="ltr"
            placeholder="اضغط Ctrl+V أو الصق هنا..."
            onPaste={(e) => {
              const raw =
                e.clipboardData?.getData('text/plain') || e.clipboardData?.getData('text') || '';
              if (raw) {
                e.preventDefault();
                applyCleanText(raw);
              }
            }}
            onChange={(e) => {
              if (e.target.value.trim()) applyCleanText(e.target.value);
            }}
            className="flex-1 px-2 py-1 text-xs font-mono bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded"
          />
          <button
            type="button"
            onClick={() => setManualPasteOpen(false)}
            className="p-1 text-slate-500 hover:text-slate-700"
            aria-label="إغلاق"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

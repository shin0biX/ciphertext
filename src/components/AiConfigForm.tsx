import { useState } from 'react';
import { Eye, EyeOff, Loader2, RefreshCw } from 'lucide-react';
import { aiProviderForKey, aiReasoningEfforts } from '../lib/ai-reasoning.mjs';
import {
  defaultModelForProvider,
  formatProviderLabel,
  type AiModelOption,
  type AiServerStatus,
  type AiSettings,
} from '../lib/ai';

interface AiConfigFormProps {
  settings: AiSettings;
  onChange: (updater: (prev: AiSettings) => AiSettings) => void;
  serverStatus: AiServerStatus | null;
  fetchedModels: AiModelOption[];
  fetchingModels: boolean;
  fetchModelsError: string | null;
  onFetchModels: () => void;
  idPrefix?: string;
}

const CUSTOM_MODEL_SENTINEL = '__custom__';

const OPENAI_PRESETS: Array<{ label: string; provider: AiSettings['provider']; baseUrl: string }> = [
  { label: 'OpenAI', provider: 'openai', baseUrl: 'https://api.openai.com/v1' },
  { label: 'OpenRouter', provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1' },
  { label: 'DeepSeek', provider: 'openai', baseUrl: 'https://api.deepseek.com/v1' },
  { label: 'Groq', provider: 'openai', baseUrl: 'https://api.groq.com/openai/v1' },
  { label: 'xAI', provider: 'openai', baseUrl: 'https://api.x.ai/v1' },
  { label: 'OpenCode Zen', provider: 'opencode', baseUrl: 'https://opencode.ai/zen/v1' },
  { label: 'OpenCode Go', provider: 'opencode', baseUrl: 'https://opencode.ai/zen/go/v1' },
];

export function AiConfigForm({
  settings,
  onChange,
  serverStatus,
  fetchedModels,
  fetchingModels,
  fetchModelsError,
  onFetchModels,
  idPrefix = 'ai',
}: AiConfigFormProps) {
  const [showKey, setShowKey] = useState(false);
  const [showAccessPassword, setShowAccessPassword] = useState(false);
  const [forceCustomModel, setForceCustomModel] = useState(false);

  const effectiveProvider = settings.provider !== 'auto'
    ? settings.provider
    : settings.apiKey.trim()
      ? aiProviderForKey(settings.apiKey.trim(), settings.baseUrl.trim())
      : serverStatus?.defaultProvider;
  const usesServerOpenCodePassword = Boolean(
    serverStatus?.opencodePasswordRequired &&
      !settings.apiKey.trim() &&
      effectiveProvider === 'opencode'
  );
  const defaultPlaceholder = (effectiveProvider === serverStatus?.defaultProvider && serverStatus?.defaultModel)
    || defaultModelForProvider(effectiveProvider);
  const efforts = aiReasoningEfforts({
    provider: effectiveProvider,
    model: settings.model.trim() || defaultPlaceholder,
    baseUrl: settings.baseUrl.trim(),
  });

  const hasModelInList =
    fetchedModels.length > 0 && fetchedModels.some((m) => m.id === settings.model);
  const showSelect =
    fetchedModels.length > 0 && !forceCustomModel && (settings.model === '' || hasModelInList);

  return (
    <div className="space-y-2.5 text-[12px]">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label htmlFor={`${idPrefix}-provider`} className="block text-[11.5px] text-[var(--fg-muted)]">
            API Provider
          </label>
          <select
            id={`${idPrefix}-provider`}
            value={settings.provider}
            onChange={(e) => {
              const nextProvider = e.target.value as AiSettings['provider'];
              setForceCustomModel(false);
              onChange((prev) => ({
                ...prev,
                provider: nextProvider,
                model: '',
                baseUrl: '',
              }));
            }}
            className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)]"
          >
            <option value="auto">
              Auto (
              {serverStatus?.serverConfigured
                || settings.apiKey.trim()
                ? formatProviderLabel(effectiveProvider)
                : 'detect from key'}
              )
            </option>
            <option value="openai">OpenAI-compatible / Custom URL</option>
            <option value="gemini">Google Gemini</option>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="opencode">OpenCode Go</option>
          </select>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`${idPrefix}-model`} className="block text-[11.5px] text-[var(--fg-muted)]">
              Model
            </label>
            <button
              type="button"
              onClick={onFetchModels}
              disabled={fetchingModels}
              className="cursor-pointer inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:opacity-50"
            >
              {fetchingModels ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
              )}
              <span>Fetch models</span>
            </button>
          </div>

          {showSelect ? (
            <select
              id={`${idPrefix}-model`}
              value={settings.model}
              onChange={(e) => {
                const val = e.target.value;
                if (val === CUSTOM_MODEL_SENTINEL) {
                  setForceCustomModel(true);
                  return;
                }
                onChange((prev) => ({ ...prev, model: val }));
              }}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)]"
            >
              <option value="">Default ({defaultPlaceholder})</option>
              {fetchedModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.free ? `${m.id} (free)` : m.id}
                </option>
              ))}
              <option value={CUSTOM_MODEL_SENTINEL}>Custom model ID…</option>
            </select>
          ) : (
            <div className="mt-1 flex gap-1">
              <input
                id={`${idPrefix}-model`}
                type="text"
                value={settings.model}
                onChange={(e) => onChange((prev) => ({ ...prev, model: e.target.value }))}
                placeholder={defaultPlaceholder}
                className="w-full min-w-0 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)]"
              />
              {fetchedModels.length > 0 && (
                <button
                  type="button"
                  onClick={() => setForceCustomModel(false)}
                  className="cursor-pointer shrink-0 rounded-md border border-[var(--border)] px-2 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
                >
                  List
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div>
        <label htmlFor={`${idPrefix}-effort`} className="block text-[11.5px] text-[var(--fg-muted)]">
          Reasoning effort
        </label>
        <select
          id={`${idPrefix}-effort`}
          aria-describedby={`${idPrefix}-effort-help`}
          disabled={efforts.length === 0}
          value={efforts.some((effort) => effort === settings.reasoningEffort) ? settings.reasoningEffort : 'auto'}
          onChange={(event) => {
            const reasoningEffort = efforts.find((effort) => effort === event.target.value) ?? 'auto';
            onChange((prev) => ({ ...prev, reasoningEffort }));
          }}
          className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)] disabled:opacity-60"
        >
          <option value="auto">Model default</option>
          {efforts.map((effort) => (
            <option key={effort} value={effort}>
              {effort === 'xhigh' ? 'Extra high' : effort[0].toUpperCase() + effort.slice(1)}
            </option>
          ))}
        </select>
        <p id={`${idPrefix}-effort-help`} className="mt-1 text-[11px] text-[var(--fg-muted)]">
          {efforts.length === 0
            ? 'This model has no adjustable reasoning effort.'
            : 'Higher effort can take longer and use more tokens.'}
        </p>
      </div>

      {fetchModelsError && (
        <p role="alert" className="text-[11.5px] text-[var(--danger)]">
          {fetchModelsError}
        </p>
      )}

      {usesServerOpenCodePassword && (
        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`${idPrefix}-access-password`} className="block text-[11.5px] text-[var(--fg-muted)]">
              OpenCode Go access password
            </label>
            {settings.accessPassword && (
              <button
                type="button"
                onClick={() => onChange((prev) => ({ ...prev, accessPassword: '' }))}
                className="cursor-pointer text-[11px] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:underline"
              >
                Clear password
              </button>
            )}
          </div>
          <div className="relative mt-1">
            <input
              id={`${idPrefix}-access-password`}
              type={showAccessPassword ? 'text' : 'password'}
              value={settings.accessPassword}
              onChange={(e) => onChange((prev) => ({ ...prev, accessPassword: e.target.value }))}
              placeholder="Enter password to use server OpenCode Go"
              autoComplete="off"
              className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 pr-9 text-[12px] text-[var(--fg)]"
            />
            <button
              type="button"
              onClick={() => setShowAccessPassword((v) => !v)}
              aria-label={showAccessPassword ? 'Hide access password' : 'Show access password'}
              className="cursor-pointer absolute inset-y-0 right-1 my-auto flex h-7 w-7 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
            >
              {showAccessPassword ? (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
          <p className="mt-1 text-[11px] text-[var(--fg-muted)]">
            Required by the server owner to use OpenCode Go. Leave blank if you enter your own API key below.
          </p>
        </div>
      )}

      <div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`${idPrefix}-api-key`} className="block text-[11.5px] text-[var(--fg-muted)]">
            API key (stored only in this browser)
          </label>
          {settings.apiKey && (
            <button
              type="button"
              onClick={() => onChange((prev) => ({ ...prev, apiKey: '' }))}
              className="cursor-pointer text-[11px] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:underline"
            >
              Use server/system key
            </button>
          )}
        </div>
        <div className="relative mt-1">
          <input
            id={`${idPrefix}-api-key`}
            type={showKey ? 'text' : 'password'}
            value={settings.apiKey}
            onChange={(e) => onChange((prev) => ({ ...prev, apiKey: e.target.value }))}
            placeholder={
              serverStatus?.serverConfigured
                ? `Using ${formatProviderLabel(serverStatus.defaultProvider)} server/system key`
                : 'Paste any provider API key'
            }
            autoComplete="off"
            className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 pr-9 text-[12px] text-[var(--fg)]"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            aria-label={showKey ? 'Hide API key' : 'Show API key'}
            className="cursor-pointer absolute inset-y-0 right-1 my-auto flex h-7 w-7 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
          >
            {showKey ? (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {settings.provider !== 'gemini' && (
        <div>
          <label htmlFor={`${idPrefix}-base-url`} className="block text-[11.5px] text-[var(--fg-muted)]">
            Base URL (optional, for any OpenAI-compatible or Anthropic endpoint)
          </label>
          <input
            id={`${idPrefix}-base-url`}
            type="url"
            value={settings.baseUrl}
            onChange={(e) => onChange((prev) => ({ ...prev, baseUrl: e.target.value }))}
            placeholder={
              settings.provider === 'opencode'
                ? 'https://opencode.ai/zen/go/v1'
                : settings.provider === 'anthropic'
                  ? 'https://api.anthropic.com/v1'
                  : 'https://api.openai.com/v1'
            }
            className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)]"
          />
          <div className="mt-1.5 flex flex-wrap gap-1">
            {OPENAI_PRESETS.map((preset) => {
              const active = settings.baseUrl === preset.baseUrl;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setForceCustomModel(false);
                    onChange((prev) => ({
                      ...prev,
                      provider: preset.provider,
                      baseUrl: preset.baseUrl,
                      model: '',
                    }));
                  }}
                  className={`cursor-pointer rounded border px-1.5 py-0.5 text-[10.5px] transition-colors ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--fg)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <label className="flex cursor-pointer items-center justify-between rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[12.5px]">
        <span>Auto-apply AI note edits</span>
        <input
          type="checkbox"
          checked={settings.autoApply}
          onChange={(e) =>
            onChange((prev) => ({ ...prev, autoApply: e.target.checked }))
          }
          className="h-4 w-4 accent-[var(--accent)]"
        />
      </label>
    </div>
  );
}

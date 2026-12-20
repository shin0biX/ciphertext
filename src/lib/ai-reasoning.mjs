const STANDARD = ['low', 'medium', 'high'];
const EXTENDED = ['low', 'medium', 'high', 'xhigh'];

export const AI_REASONING_EFFORTS = [...EXTENDED, 'max'];

export function aiEndpointHost(baseUrl) {
  try {
    return new URL(baseUrl).hostname;
  } catch {
    return '';
  }
}

export function aiProviderForKey(apiKey, baseUrl = '') {
  if (apiKey.startsWith('AIza')) return 'gemini';
  if (apiKey.startsWith('sk-ant-')) return 'anthropic';
  if (aiEndpointHost(baseUrl) === 'opencode.ai' || (!baseUrl && apiKey.startsWith('oc_'))) return 'opencode';
  return 'openai';
}

export function aiReasoningEfforts({ provider, model, baseUrl }) {
  const id = model.toLowerCase().replace(/^models\//, '');
  const host = aiEndpointHost(baseUrl);

  if (provider === 'opencode' || host === 'opencode.ai') {
    if (/^deepseek-v4-pro|^glm-5\.2/.test(id)) return ['high', 'max'];
    if (/^subq-savant|^deepseek-v4\.1-flash|^glm-5\.[34]|^kimi-k3\.1-pro/.test(id)) return ['low', 'high', 'max'];
    if (id === 'kimi-k3') return ['max'];
    if (id.startsWith('hy4')) return ['high'];
    if (/^longcat|^iceman|^mimo/.test(id)) return [];
    if (/^gpt-[56]|^minimax-m(?:3\.1|4)|^beam-/.test(id)) return AI_REASONING_EFFORTS;
    return STANDARD;
  }
  if (provider === 'gemini') {
    if (id.includes('image')) return [];
    if (id.startsWith('gemini-3-pro')) return ['low', 'high'];
    if (/^gemini-(?:4|helium|hydrogen)/.test(id)) return EXTENDED;
    return /^gemini-(?:2\.5|3)/.test(id) ? STANDARD : [];
  }
  if (provider === 'anthropic') {
    if (/^claude-(?:opus|sonnet)-4-6/.test(id)) return [...STANDARD, 'max'];
    if (id.startsWith('claude-opus-4-5')) return STANDARD;
    return /^claude-(?:opus|sonnet|haiku|fable|mythos)-(?:4-[7-9]|[5-9])/.test(id)
      ? AI_REASONING_EFFORTS : [];
  }
  if (host === 'openrouter.ai') return EXTENDED;
  if (host === 'api.deepseek.com' && /^deepseek-(?:v4-)?(?:flash|pro)/.test(id)) {
    return id.includes('pro') ? ['high', 'max'] : ['low', 'high', 'max'];
  }
  if (provider === 'openai' && (!host || host === 'api.openai.com')) {
    if (/^gpt-[56]/.test(id)) return /^gpt-(?:5\.[2-9]|6)/.test(id) ? EXTENDED : STANDARD;
    if (/^o[134](?:-|$)/.test(id)) return STANDARD;
    return [];
  }
  return STANDARD;
}

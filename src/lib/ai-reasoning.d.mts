import type { AiProvider } from './types';

export type ReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export const AI_REASONING_EFFORTS: readonly ReasoningEffort[];

export function aiEndpointHost(baseUrl?: string): string;
export function aiProviderForKey(apiKey: string, baseUrl?: string): AiProvider;
export function aiReasoningEfforts(config: {
  provider?: AiProvider | null;
  model: string;
  baseUrl?: string;
}): readonly ReasoningEffort[];

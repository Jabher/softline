import { completeStructuredModel, type StructuredModelConfig, type StructuredModelRequest } from './structured-model.js';
export type GigaChatConfig = Pick<StructuredModelConfig, 'apiKey' | 'fetchImpl'>;
export type GigaChatRequest = StructuredModelRequest;
export function completeGigaChat(request: GigaChatRequest, config: GigaChatConfig) {
  return completeStructuredModel(request, { ...config, endpoint: 'https://foundation-models.api.cloud.ru/v1', model: 'GigaChat/GigaChat-4-708B-A41' });
}

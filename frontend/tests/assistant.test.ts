import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  computeUsagePercentage,
  formatCentsToYuan,
  getProviderLabel,
  isAgentServiceDisabledError,
  isModelExpired,
} from '../src/features/assistant/assistant_helpers';

test('formatCentsToYuan and computeUsagePercentage accurately format AI budget figures', () => {
  assert.equal(formatCentsToYuan(200), '¥2.00');
  assert.equal(formatCentsToYuan(10000), '¥100.00');
  assert.equal(formatCentsToYuan(undefined), '—');

  assert.equal(computeUsagePercentage(80, 100), 80);
  assert.equal(computeUsagePercentage(150, 100), 100);
  assert.equal(computeUsagePercentage(-10, 100), 0);
  assert.equal(computeUsagePercentage(10, 0), 0);
});

test('getProviderLabel maps four designated providers', () => {
  assert.equal(getProviderLabel('deepseek'), 'DeepSeek');
  assert.equal(getProviderLabel('openrouter'), 'OpenRouter');
  assert.equal(getProviderLabel('volcengine'), '火山引擎');
  assert.equal(getProviderLabel('openai'), 'OpenAI');
});

test('isModelExpired detects expired price table entries', () => {
  assert.equal(isModelExpired(undefined), false);
  assert.equal(isModelExpired('2020-01-01T00:00:00Z'), true);
  assert.equal(isModelExpired('2099-01-01T00:00:00Z'), false);
});

test('isAgentServiceDisabledError detects service-level disabled 503 responses', () => {
  assert.equal(
    isAgentServiceDisabledError({
      response: {status: 503, data: {error: 'agent_service_disabled'}},
    }),
    true,
  );
  assert.equal(
    isAgentServiceDisabledError({
      response: {status: 503, data: {message: 'model unavailable'}},
    }),
    false,
  );
});

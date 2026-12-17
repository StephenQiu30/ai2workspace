import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadConfig} from '#agent/core/config/agent.config';
import {stepDispatch} from '#agent/tasks/step.schema';
import {createTestApp} from './create_test_app.ts';

test('broker configuration is optional and validates every address', () => {
  assert.equal(loadConfig({}).brokers, undefined);
  assert.deepEqual(
    loadConfig({KAFKA_BROKERS: 'kafka:19092, [::1]:9092'}).brokers,
    ['kafka:19092', '[::1]:9092'],
  );
  for (const brokers of [
    'kafka:65536',
    'kafka:0',
    'kafka:9092,',
    'http://broker:9092',
  ]) {
    assert.throws(() => loadConfig({KAFKA_BROKERS: brokers}));
  }
});

test('readiness reflects the configured broker independently of liveness', async () => {
  let online = false;
  const server = await createTestApp(
    {},
    {
      check: async () => {
        if (!online) {
          throw new Error('broker offline');
        }
      },
    },
  );
  try {
    assert.equal((await server.inject('/health')).statusCode, 200);
    assert.equal((await server.inject('/ready')).statusCode, 503);
    online = true;
    assert.equal((await server.inject('/ready')).statusCode, 200);
  } finally {
    await server.close();
  }
});

test('step dispatch only accepts versioned references to an existing run', () => {
  const step = {version: 1, eventId: 'event', runId: 'run', stepId: 'step'};
  assert.deepEqual(stepDispatch.parse(step), step);
  for (const change of [
    {version: 2},
    {stepId: ''},
    {prompt: 'private document'},
  ]) {
    assert.equal(stepDispatch.safeParse({...step, ...change}).success, false);
  }
});

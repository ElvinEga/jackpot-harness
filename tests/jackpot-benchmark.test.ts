import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

for (const override of [{BENCHMARK_SIZE: '400'}, {BENCHMARK_YEAR: '2025'}, {CURRENT_ONLY: '1'}]) {
  test(`full accuracy gate rejects a bypass through ${Object.keys(override)[0]}`, () => {
    const env = {...process.env};
    delete env.BENCHMARK_SIZE;
    delete env.BENCHMARK_YEAR;
    delete env.CURRENT_ONLY;
    const result = spawnSync(process.execPath, ['scripts/benchmark-jackpot.ts', '6ac4e7e', '--check'], {
      env: {...env, ...override}, encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /subset overrides cannot bypass a gate/);
  });
}

test('original manifest fixes unique target and market membership counts', async () => {
  const {readFileSync} = await import('node:fs');
  const {fixtures} = JSON.parse(readFileSync('data/processed/validation/jackpot-original-sample.json', 'utf8'));
  assert.equal(fixtures.length, 374);
  assert.equal(new Set(fixtures.map(f => f.key)).size, 374);
  assert.equal(fixtures.filter(f => f.hasMarket).length, 104);
});

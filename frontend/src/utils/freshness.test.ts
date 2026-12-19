import { describe, expect, it } from 'vitest';
import { computeFreshness, extractExtraTelemetryFields } from './freshness';

describe('freshness and schema tolerance', () => {
  it('computes fresh, delayed, stale, and disconnected states', () => {
    const now = 100_000;
    expect(computeFreshness(now - 1000, now, 'connected', true).state).toBe('fresh');
    expect(computeFreshness(now - 5000, now, 'connected', true).state).toBe('delayed');
    expect(computeFreshness(now - 10000, now, 'connected', true).state).toBe('stale');
    expect(computeFreshness(now - 20000, now, 'connected', true).state).toBe('disconnected');
    expect(computeFreshness(now - 500, now, 'reconnecting', true).state).toBe('disconnected');
    expect(computeFreshness(now - 500, now, 'connected', false).state).toBe('disconnected');
  });

  it('extracts unexpected/additional telemetry fields gracefully', () => {
    const extras = extractExtraTelemetryFields({
      battery: { percent: 88, voltage: 24.1, temperature: 30, remaining_flight_time: 500, health_cycles: 42 },
      thermal_sensor: { hotspot_c: 145.5 },
    });
    expect(extras).toEqual([
      { key: 'battery.health_cycles', value: '42' },
      { key: 'thermal_sensor.hotspot_c', value: '145.50' },
    ]);
  });
});

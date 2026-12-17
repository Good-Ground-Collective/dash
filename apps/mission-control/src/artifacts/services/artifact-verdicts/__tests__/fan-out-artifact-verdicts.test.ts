import { describe, expect, it } from 'vitest';

import { ArtifactRecordFixtures } from '#src/artifacts/__tests__/support/records/artifact-record-fixtures.ts';
import { FanOutArtifactVerdicts } from '#src/artifacts/services/artifact-verdicts/fan-out-artifact-verdicts.ts';
import { RecordingVerdicts } from '#src/renderer/__tests__/support/recording-verdicts.ts';

const artifactId = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c00a1';
const settlement = {
  principalId: '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c00b1',
  artifact: ArtifactRecordFixtures.artifact({
    id: artifactId,
    principalId: '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c00b1',
  }),
  version: ArtifactRecordFixtures.version({ artifactId }),
  redelivery: true,
};

describe('FanOutArtifactVerdicts', () => {
  it('tells every listener what settled', async () => {
    const gate = new RecordingVerdicts();
    const attention = new RecordingVerdicts();
    const verdicts = new FanOutArtifactVerdicts({
      listeners: [gate, attention],
    });

    await verdicts.settled(settlement);

    expect([gate.told, attention.told]).toEqual([
      [
        {
          artifact: settlement.artifact,
          version: settlement.version,
          redelivery: true,
        },
      ],
      [
        {
          artifact: settlement.artifact,
          version: settlement.version,
          redelivery: true,
        },
      ],
    ]);
  });

  it('stops at a listener that rejects and rejects too, so the delivery is retried', async () => {
    const gate = new RecordingVerdicts();
    gate.failTimes = 1;
    const attention = new RecordingVerdicts();
    const verdicts = new FanOutArtifactVerdicts({
      listeners: [gate, attention],
    });

    await expect(verdicts.settled(settlement)).rejects.toThrow(
      'The verdicts are unavailable',
    );
    expect(attention.told).toEqual([]);
  });
});

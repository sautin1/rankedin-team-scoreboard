import { describe, expect, it } from 'vitest';
import { assignmentFromConfig, deal, decodeTeams, encodeTeams, parsePots, withTeams } from './draw';
import type { TournamentConfig } from './types';

function seeded(seed: number): () => number {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

const pots36 = '111111222222333333444444555555666666';

describe('parsePots', () => {
  it('reads one pot per player', () => {
    expect(parsePots(pots36, 36, 6).slice(5, 8)).toEqual([0, 1, 1]);
  });

  it('rejects a pot that does not match the team count', () => {
    expect(() => parsePots('111111122222333333444444555555666666'.slice(0, 36), 36, 6)).toThrow(/Pot 1 has 7/);
  });

  it('rejects a code of the wrong length', () => {
    expect(() => parsePots('1111', 36, 6)).toThrow();
  });
});

describe('deal', () => {
  it('puts every pot into different teams and fills all teams evenly', () => {
    const pots = parsePots('123456'.repeat(6), 36, 6);
    for (let s = 1; s < 200; s++) {
      const a = deal(pots, 6, seeded(s));
      for (let pot = 0; pot < 6; pot++) {
        const teams = a.filter((_, i) => pots[i] === pot);
        expect(new Set(teams).size).toBe(6);
      }
      for (let t = 0; t < 6; t++) expect(a.filter((x) => x === t)).toHaveLength(6);
    }
  });

  it('varies between draws', () => {
    const pots = parsePots(pots36, 36, 6);
    expect(encodeTeams(deal(pots, 6, seeded(1)))).not.toBe(encodeTeams(deal(pots, 6, seeded(2))));
  });
});

describe('teams code', () => {
  const config: TournamentConfig = {
    slug: 't', rankedinId: 1, url: '', format: { gamesToWin: 2, pointsPerGame: 11, decider: 'goldenPoint' },
    teams: [{ id: 'a', name: 'A', color: '#f00', players: [] }, { id: 'b', name: 'B', color: '#00f', players: [] }],
    draw: { players: [{ id: 'R1', name: 'One' }, { id: 'R2', name: 'Two' }, { id: 'R3', name: 'Three' }] },
  };

  it('round-trips through the config', () => {
    const a = decodeTeams('101', 3, 2);
    const filled = withTeams(config, a);
    expect(filled.teams[0].players.map((p) => p.id)).toEqual(['R2']);
    expect(filled.teams[1].players.map((p) => p.id)).toEqual(['R1', 'R3']);
    expect(assignmentFromConfig(filled)).toEqual(a);
  });

  it('has no assignment while teams are empty', () => {
    expect(assignmentFromConfig(config)).toBeUndefined();
  });

  it('rejects a team index past the last team', () => {
    expect(() => decodeTeams('102', 3, 2)).toThrow();
  });
});

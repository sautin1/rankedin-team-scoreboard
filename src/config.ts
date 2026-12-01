import type { TournamentConfig } from './types';

const files = import.meta.glob<{ default: Omit<TournamentConfig, 'slug'> }>('../tournaments/*.json', { eager: true });

export const tournaments: TournamentConfig[] = Object.entries(files)
  .map(([path, mod]) => ({ ...mod.default, slug: path.match(/([^/]+)\.json$/)![1] }))
  .sort((a, b) => a.name.localeCompare(b.name));

export function iconUrl(icon: string): string {
  return /^https?:/.test(icon) ? icon : import.meta.env.BASE_URL + icon;
}

/**
 * The openings with a free guide on chesshelper.ai, matched by the opening
 * family in lichess-org/chess-openings names (the text before the first ":").
 */

export const GUIDE_BASE_URL = 'https://chesshelper.ai/openings/'

/** [slug, family-name prefixes]; a family matches if it starts with a prefix. */
const GUIDES: Array<[string, string[]]> = [
  ['sicilian-defense', ['Sicilian Defense']],
  ['italian-game', ['Italian Game']],
  ['ruy-lopez', ['Ruy Lopez']],
  ['london-system', ['London System']],
  ['french-defense', ['French Defense']],
  ['caro-kann', ['Caro-Kann Defense']],
  ['english-opening', ['English Opening']],
  ['kings-indian', ["King's Indian Defense"]],
  // Queen's Gambit, Queen's Gambit Accepted, Queen's Gambit Declined
  ['queens-gambit', ["Queen's Gambit"]],
  ['scandinavian-defense', ['Scandinavian Defense']],
  ['scotch-game', ['Scotch Game']],
  // Vienna Game, Vienna Gambit
  ['vienna-game', ['Vienna']],
  // King's Gambit, King's Gambit Accepted, King's Gambit Declined
  ['kings-gambit', ["King's Gambit"]],
  ['pirc-defense', ['Pirc Defense']],
  ['alekhine-defense', ['Alekhine Defense']],
  ['nimzo-indian', ['Nimzo-Indian Defense']],
  ['grunfeld-defense', ['Grünfeld Defense']],
  // The Slav guide covers the Semi-Slav too.
  ['slav-defense', ['Slav Defense', 'Semi-Slav Defense']],
  ['catalan-opening', ['Catalan Opening']],
  ['reti-opening', ['Réti Opening']],
  ['petrov-defense', ["Petrov's Defense"]],
  ['dutch-defense', ['Dutch Defense']],
  ['queens-indian', ["Queen's Indian"]],
  ['benoni-defense', ['Benoni Defense']],
]

export const GUIDE_SLUGS: readonly string[] = GUIDES.map(([slug]) => slug)

/** The guide's slug for an opening name, or null. */
export function guideSlugFor(name: string): string | null {
  // London System lines are also filed under "Queen's Pawn Game" and "Indian Defense".
  if (name.includes('London System')) return 'london-system'
  const family = name.split(':')[0].trim()
  for (const [slug, prefixes] of GUIDES) {
    if (prefixes.some((p) => family.startsWith(p))) return slug
  }
  return null
}

export function guideUrlFor(name: string): string | undefined {
  const slug = guideSlugFor(name)
  return slug ? GUIDE_BASE_URL + slug : undefined
}

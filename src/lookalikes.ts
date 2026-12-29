/** Letters of other scripts that look like a Latin letter. */
const PAIRS: [string, string][] = [
  // Cyrillic
  ['аеорсухікѕјԁһмтвн', 'aeopcyxiksjdhmtbh'],
  ['АЕОРСУХІКЅЈМТВНӀӏ', 'AEOPCYXIKSJMTBHIl'],
  // Greek
  ['αεορτυικν', 'aeoptuikv'],
  ['ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ', 'ABEZHIKMNOPTYX'],
  // Armenian, dotless i, and small capitals
  ['ոօսıɪɴᴋᴀᴇᴏᴛ', 'nouiinkaeot'],
  // Lisu, Coptic, and Cyrillic or Latin letters with a hook
  ['ꓲꓠꓗⲒⲚⲔҜҚӃҞƘꞮƝƗӇӉ', 'INKINKKKKKKINIHH'],
]

const LATIN = new Map(PAIRS.flatMap(([from, to]) => [...from].map((c, i): [string, string] => [c, to[i]!])))

export const toLatin = (text: string): string => [...text].map((c) => LATIN.get(c) ?? c).join('')

/** True for a word such as "Оfficial" with a Cyrillic first letter. Honest names do not mix scripts inside a word. */
export const mixesScripts = (word: string): boolean =>
  /\p{Script=Latin}/u.test(word) &&
  /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Cherokee}]/u.test(word)

/**
 * The trial's 50 words, spelled as app/fixtures/vocab.db stores them. Their sentences come from
 * the fixture. They are picked to be hard in different ways, not to be a fair sample.
 */
export const WORDS: readonly string[] = [
  // Several unrelated or distant meanings: is the most common one first?
  "Colon", "Grace", "Reserve", "barb", "bend", "canal", "commission", "crook", "cue", "foil",
  "grouse", "hawking", "hitch", "hull", "mercury", "patch", "pitch", "shell", "smack", "staple",
  "stern", "tender", "temples", "wake", "securities",
  // Rare, technical or informal: does the model know them, and say so in natural Hungarian?
  "thrum", "doohickey", "seigniorage", "valise", "skedaddle", "wampum", "kowtowing", "sticklebacks",
  // Inflected forms: is the lemma right, and the translation in dictionary form?
  "averted", "teed", "mauled", "stoked", "ushered",
  // Looked up in several sentences: is each sentence matched to its meaning?
  "stalk", "propulsion", "carapace", "commodity", "crest", "dawn", "seam",
  // Abstract words with close synonyms: are the shades told apart?
  "prudent", "subtle", "fastidious", "contempt", "convivial",
];

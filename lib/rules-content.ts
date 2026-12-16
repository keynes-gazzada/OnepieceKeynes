export type RuleContent = {
  id: string;
  title: string;
  description: string;
  image: string;
  deleted?: boolean;
};
export const defaultRules: RuleContent[] = [
  {
    id: 'punti',
    title: 'Punti e voti',
    description:
      'La taglia è il totale dei punti ottenuti con i voti e le registrazioni giornaliere. Le verifiche e i progetti trasformano i voti in punti secondo i moltiplicatori indicati qui sotto. Il Narratore registra anche le attività quotidiane e gli eventuali punti extra.',
    image: '/images/TagliaBase.png',
  },
  {
    id: 'classifiche',
    title: 'Classifica',
    description:
      'La classifica ordina gli studenti per taglia, sommando voti, attività e punti già assegnati. Ogni studente consulta la propria classe; il Narratore può confrontare le classi e scegliere un anno o una rotta quando sono disponibili.',
    image: '/images/nave-tramonto.png',
  },
  {
    id: 'ciurme',
    title: 'Ciurme e ruoli',
    description:
      'Ogni pirata può far parte di una ciurma della propria classe. Il Narratore assegna i membri e i ruoli, che possono essere aggiornati nel corso del viaggio. Nel profilo trovi la tua ciurma e i compagni di equipaggio.',
    image: '/images/one-piece/straw-hat-crew.jpg',
  },
  {
    id: 'armi-misteri',
    title: 'Armi e misteri',
    description:
      'Il registro permette di segnare l’uso di Poseidon, Pluton e Uranus. Pluton raddoppia i punti del voto se è l’unico dello studente nella stessa data; se ci sono più voti, il Narratore lo collega alla prova scelta. Ogni mistero ha quattro indizi. Il Narratore assegna alla ciurma i punti configurati per la risoluzione e registra separatamente i punti degli indizi.',
    image: '/images/powers/poseidon.svg',
  },
];
export const rulesSheetPrefix = '__rules:';
export function validRule(value: unknown): value is RuleContent {
  if (!value || typeof value !== 'object') return false;
  const rule = value as RuleContent;
  return (
    typeof rule.id === 'string' &&
    /^[a-z0-9-]{1,60}$/.test(rule.id) &&
    typeof rule.title === 'string' &&
    !!rule.title.trim() &&
    rule.title.length <= 150 &&
    typeof rule.description === 'string' &&
    rule.description.length <= 10000 &&
    typeof rule.image === 'string' &&
    rule.image.length <= 2000 &&
    (!rule.image || /^https:\/\//i.test(rule.image) || /^\/(?!\/)/.test(rule.image)) &&
    (rule.deleted === undefined || typeof rule.deleted === 'boolean')
  );
}

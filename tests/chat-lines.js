// Ordinary short chat lines, written for these tests. The English filter must let the first
// group through and keep most of the second on this device.
const FOREIGN = {
  de: ['was ist das', 'was machst du', 'was geht ab', 'warum so low', 'du bist so sick', 'das war insane', 'wie high ist das', 'ist er dead',
    'im game ist es easy', 'der boss ist hard', 'wo ist er', 'er hat mich killed', 'so ein noob', 'was war das', 'kommt heute noch was', 'ich will auch',
    'das ist so nice', 'wer hat gewonnen', 'im stream war er besser', 'mach mal music an', 'hast du das gesehen'],
  es: ['he ganado', 'lo has visto', 'me has matado', 'has perdido', 'he visto eso', 'no me lo creo', 'que crazy', 'muy nice', 'ha sido easy',
    'esto es insane', 'no way tio', 'he muerto otra vez', 'has visto eso', 'eso fue sick', 'dale play', 'no puede ser', 'me he reido mucho'],
  pt: ['no way mano', 'que crazy mano', 'time bom demais', 'muito nice', 'boa play', 'esse time some', 'o boss morreu', 'joga na easy', 'no fim ele morre', 'to rindo muito', 'to com sono'],
  fr: ['il est dead', 'on a gagné', 'trop easy', 'on va win', 'elle est sick', 'il a kill le boss', 'on y va', 'but magnifique', 'on dirait un bot', 'il me fait rire', 'on se voit demain'],
  nl: ['wat is dat', 'is dat zo', 'dat is goed', 'was dat echt', 'hoe is het', 'is dit live', 'we gaan winnen', 'of niet', 'we zijn er', 'waar is hij', 'dat was mooi', 'nu of nooit', 'is hij dood', 'we hebben gewonnen', 'even wachten'],
  it: ['i miei preferiti', 'i ragazzi sono forti', 'ma come he fatto', 'no dai', 'che crazy', 'come stai', 'non ho visto', 'era easy', 'i soldi sono finiti', 'come on ragazzi dai'],
  pl: ['to jest dobre', 'co to jest', 'to jest super', 'my gramy dalej', 'i co teraz', 'to jest easy', 'jak to zrobiles', 'no nie wiem', 'to nie tak', 'kto to jest', 'i tak wygra', 'we dwoje'],
  cs: ['co to je', 'to je dobry', 'my jsme vyhrali', 'to bylo easy', 'no jasne', 'i kdyz ne', 'kdo to je', 'to je pravda'],
  sk: ['co to je', 'to je super', 'my sme vyhrali', 'no jasne'],
  sl: ['kaj je to', 'to je dobro', 'kdo je to', 'to ni res'],
  hr: ['to je to', 'i ja isto', 'sto je to', 'to nije istina', 'i meni', 'no dobro'],
  ro: ['are dreptate', 'ce are asta', 'to be fair e bun', 'a fost easy', 'are mult noroc', 'e prea nice'],
  sv: ['var is den', 'han var bra', 'vi was inte dar', 'hon kan inte', 'en till game', 'nu kor vi', 'i dag blir det bra', 'jag vet inte'],
  da: ['i dag er det godt', 'han er her', 'er du her', 'min mine er vaek', 'vi ses i morgen', 'by er lukket', 'jeg ved det ikke'],
  no: ['han er her', 'i dag er det bra', 'er du her', 'vi vant i dag', 'min mine er borte', 'jeg vet ikke'],
  tr: ['her zaman', 'her sey iyi', 'on dakika', 'ne oldu simdi', 'bu ne ya', 'cok nice oldu'],
  hu: ['most jon', 'most mi van', 'ez nagyon easy', 'nem tudom', 'mi a baj'],
  id: ['game ini bagus', 'dia win lagi', 'aku mau main game', 'lagi apa', 'mau play game'],
  fi: ['on hyva peli', 'on se hyva', 'en tieda', 'no niin', 'mita kuuluu', 'se on easy'],
  et: ['see on hea', 'mis see on', 'must on parem', 'kus see on', 'ma ei tea'],
  ca: ['has vist aixo', 'he guanyat', 'no ho se', 'any nou', 'has perdut', 'que easy'],
  vi: ['say qua roi', 'than than oi', 'hay qua ban oi']
};
const ENGLISH = [
  'what is that', 'what is this', 'is he ok', 'we did it', 'of course', 'he is so good', 'that was close', 'this is insane', 'no way dude', 'how is he alive',
  'i love this game', 'he has no health', 'was that a bug', 'to be honest', 'we are so back', 'i am so bad', 'is this live', 'is it over', 'it was me', 'so easy',
  'he won', 'we won', 'we lost', 'i know right', 'good game', 'good play', 'nice one', 'well played', 'lets go', 'lets goooo', 'his aim is crazy', 'you got this', 'come on man',
  'bro is cooked', 'chat is this real', 'why is chat so slow', 'she is winning', 'they are dead', 'one more game', 'are you ok', 'do it again', 'he did what', 'has he won',
  'im so tired', 'im dead', 'thats crazy', 'thats so sad', 'can you play this', 'where are you from', 'how old are you', 'first time here', 'what a play', 'what a game',
  'oh my god', 'omg so good', 'lmao what', 'wtf was that', 'who is that', 'on my way', 'it is what it is', 'to the moon', 'hes so good', 'shes right', 'dont do it',
  'just win', 'skill issue', 'get good', 'get him', 'go go go', 'you are the best', 'happy new year', 'this song is great', 'more music please', 'play it again',
  'is he streaming tomorrow', 'when is the next stream', 'i was there', 'he was right', 'we want more', 'time to sleep', 'back to work', 'same here', 'not again', 'never again',
  'insane clutch', 'clean shot', 'free win', 'easy win', 'bad luck', 'nice clutch', 'huge play', 'great stream', 'good stream', 'love the stream', 'big fan', 'gg well played',
  'he is him', 'she won it', 'we take those', 'i can do it', 'i will win', 'top ten', 'so close', 'too good', 'no health', 'last one', 'hard game', 'new song', 'old game', 'hot take', 'cool hat',
  'he said no', 'did he win', 'is she new', 'was it you', 'am i late', 'are we live', 'who won', 'who is winning', 'how did he do that', 'that boss is hard', 'the boss is dead'
];
module.exports = { FOREIGN, ENGLISH };

// The offline models learned from ordinary writing. They turn chat laughter into
// words such as "eaten" and can invent swearing. Handle the commonest chat forms
// here and give the engine only the rest of the line.
const OFFLINE_PHRASES = {
  // Short greetings and questions where the model can repeat the answer,
  // invent a reply or translate an idiom literally. Match the whole phrase.
  be: { 'добры вечар': 'Good evening' },
  ca: { 'quina passada': 'That’s amazing' },
  eu: { 'zer moduz': 'How are you?' },
  hbs: { 'šta se dešava': 'What’s going on?', 'шта се дешава': 'What’s going on?', 'hvala na prijenosu': 'Thanks for the stream' },
  nn: { 'korleis går det': 'How’s it going?', 'eg veit ikkje': 'I don’t know', 'kva heiter spelet': 'What’s the game called?' },
  ja: {
    'ナイス': 'nice', 'ナイスー': 'nice', 'それな': 'so true', 'わかる': 'I get it', 'まって': 'wait', '待って': 'wait',
    'えぐい': 'insane', 'エグい': 'insane', 'やばい': 'that’s crazy', 'ヤバい': 'that’s crazy', 'うまい': 'well played', 'うますぎる': 'way too good',
    'どんまい': 'don’t worry about it', 'ドンマイ': 'don’t worry about it', '神プレイ': 'godlike play', '神': 'godlike',
    '初見': 'first time here', '初見です': 'hi, first time here', 'おつ': 'good stream', '乙': 'good stream',
    'お疲れ': 'good work', 'おつかれ': 'good work', 'お疲れ様': 'good work', 'おつかれさま': 'good work',
    'お疲れ様です': 'good work', 'おつかれさまです': 'good work', 'お疲れ様でした': 'good work today', 'おつかれさまでした': 'good work today',
    '配信ありがとう': 'thanks for the stream', '配信ありがとうございます': 'thanks for the stream', '配信ありがとうございました': 'thanks for the stream',
    'がんばれ': 'you can do it', '頑張れ': 'you can do it', 'うぽつ': 'thanks for the upload'
  },
  ko: {
    '대박': 'awesome', '화이팅': 'you can do it', '파이팅': 'you can do it', '나이스': 'nice', '아깝다': 'so close',
    '뭐야 이거': 'what is this', '이게 뭐야': 'what is this', '뭐야': 'what?', '헐': 'whoa', '미쳤다': 'that’s crazy',
    '수고': 'good work', '수고하셨습니다': 'good work today', '수고하셨어요': 'good work today', '방종': 'end of stream',
    '방송 감사합니다': 'thanks for the stream', '아님': 'nope', '아니': 'no', '그거 아님': 'not that'
  }
};

// Each match becomes its own part, wherever it is in the line.
const OFFLINE_PARTS = {
  ja: [
    [/^[(（]?笑[)）]?$|[(（]笑[)）]$/u, 'lol'],
    [/^[wｗ]{2,}$|^[wｗ]{2,}(?=[^\p{Script=Latin}.\d])|(?<=[^\p{Script=Latin}\s\d])[wｗ]+$|(?<=\s)[wｗ]{2,}$/iu, 'lol'],
    [/^草+$|(?<=[\p{Script=Hiragana}\p{Script=Katakana}ー、。！!？?\s])草+$/u, 'lol'],
    [/(?<!\d)[8８]{3,}(?!\d)/u, '👏']
  ],
  ko: [
    // Abbreviations first, as some contain a laughing letter.
    [/ㅇㅋ/u, 'ok'], [/ㅊㅋ/u, 'congrats'], [/ㅎㅇ/u, 'hi'], [/ㄱㅅ/u, 'thanks'], [/ㅈㅅ/u, 'sorry'],
    [/ㅅㄱ/u, 'good work'], [/ㄹㅇ/u, 'for real'], [/ㄱㄷ/u, 'hold on'], [/ㅂㅂ/u, 'bye'],
    [/ㅋ+|ㅎ{2,}/u, 'lol'], [/[ㅠㅜ]+/u, '😭'], [/ㄷ{2,}/u, 'whoa'], [/ㄱ{2,}/u, 'let’s go'],
    [/ㄴ{2,}/u, 'no'], [/ㅇ{2,}/u, 'yeah']
  ]
};

// Split a line into finished text and text for the engine.
function offlineParts(text, source) {
  let parts = [{ text }];
  for (const [pattern, english] of OFFLINE_PARTS[source] || []) {
    parts = parts.flatMap((part) => {
      if (part.done) return [part];
      const out = [];
      let rest = part.text;
      for (let match = pattern.exec(rest); match; match = pattern.exec(rest)) {
        out.push({ text: rest.slice(0, match.index) }, { text: english, done: true });
        rest = rest.slice(match.index + match[0].length);
      }
      return [...out, { text: rest }];
    });
  }
  return parts.filter((part) => part.text.trim()).map((part) => {
    if (part.done) return part;
    // Long runs of one character make the engine repeat itself.
    const line = part.text.trim().replace(/(.)\1{4,}/gsu, '$1$1$1');
    if (!/\p{L}/u.test(line)) return { text: line, done: true };
    const [, phrase, mark] = line.match(/^(.*?)([\s！!？?。.…~〜～ー]*)$/su);
    const known = OFFLINE_PHRASES[source]?.[phrase.toLowerCase()];
    return typeof known === 'string' ? { text: known + (/[！!]/.test(mark) && !known.endsWith('?') ? '!' : ''), done: true } : { text: line };
  });
}

function translateChat(text, source, translate) {
  return offlineParts(text, source).map((part) => part.done ? part.text : translate(part.text).trim()).filter(Boolean).join(' ')
    .replace(/ (?=[!?.,…])/g, '');
}

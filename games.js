// The category a stream is showing, for the local model only. It fixes names such as
// Kayn or Roshan, but some words also need a hint. Each one below was wrong without it.
const NOT_GAMES = new Set(('just-chatting irl special-events always-on music art asmr sports talk-shows-and-podcasts ' +
  'pools-hot-tubs-and-beaches food-and-drink travel-and-outdoors makers-and-crafting fitness-and-health politics ' +
  'science-and-technology software-and-game-development co-working-and-studying animals-aquariums-and-zoos ' +
  'beauty-and-body-art miniatures-and-models writing-and-reading crypto dj djs slots virtual-casino retro ' +
  'games-demos games-plus-demos movie-night').split(' '));

const GACHA = '天井 = pity limit, すり抜け = lost the 50/50, 完凸 = max constellation, 歪 = lost the 50/50, 保底 = pity';
const GAME_TERMS = {
  'minecraft': '匠 = Creeper, エンドラ = Ender Dragon, ブラマイ = branch mining, крипер = Creeper',
  'league-of-legends': '용 = dragon',
  'counter-strike': 'дефай = defend, плент = bomb site, раскид = grenade line-up, эко = eco round',
  'valorant': 'エコ = eco round, ラーク = lurking, 設置 = plant, 解除 = defuse, 漁夫 = third party',
  'apex-legends': '漁夫 = third party, 激ロー = one shot, 物資 = loot, 最終円 = final ring, 確キル = finishing kill',
  'dota-2': 'мидер = mid player, байбек = buyback',
  'dead-by-daylight': '板 = pallet, 救助 = unhook, 旋回 = looping, 通電 = gates powered',
  'street-fighter-6': '凹 = risky reversal, 立ち回り = neutral, 起き攻め = oki, 昇龍 = Shoryuken',
  'monster-hunter-wilds': '乙 = fainted, 3乙 = quest failed, 剥ぎ取り = carve, 閃光 = flash pod',
  'genshin-impact': GACHA + ', 聖遺物 = artifacts',
  'honkai-star-rail': GACHA
};

// The page supplies this, so keep only a short name and a plain identifier.
function readGame(game) {
  const id = String(game?.id || '').toLowerCase();
  const name = String(game?.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return name && /^[a-z0-9-]{1,80}$/.test(id) && !NOT_GAMES.has(id) ? { id, name } : null;
}

function gameLine(game) {
  if (!game) return '';
  const terms = Object.hasOwn(GAME_TERMS, game.id) ? ` In this game: ${GAME_TERMS[game.id]}.` : '';
  return ` The stream is showing ${game.name}, so use its usual names for characters, items and places.${terms}`;
}

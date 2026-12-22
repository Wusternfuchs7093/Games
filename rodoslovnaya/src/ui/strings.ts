/** All texts of the game live here. */
import { EFFECTS as E, type PartCategory, type PartKind } from '../config/parts';
import { CELL } from '../config/cell';
import { mouthUse } from '../genome/stats';
import type { PatternId } from '../config/skin';
import type { Refusal } from '../editor/session';
import type { Diet, StageId } from '../stages/stage';

export const T = {
  dna: 'ДНК',
  complexity: 'Сложность',
  undo: 'Отменить',
  redo: 'Вернуть',
  random: 'Случайное тело',
  night: 'Ночь',
  day: 'День',
  water: 'Вода',
  land: 'Суша',
  test: 'Проверить',
  back: 'В редактор',
  parade: 'Парад 50',
  done: 'Готово',
  remove: 'Убрать',
  close: 'Закрыть',
  size: 'Размер',
  tilt: 'Наклон',
  width: 'Ширина',
  place: 'Место',
  around: 'Высота на теле',
  level: 'Уровень',
  bought: 'Стоит на теле',
  thickness: 'Толщина',
  flat: 'Ширина тела',
  wholeBody: 'Всё тело',
  bodyPlace: (i: number, n: number) => `Место ${i} из ${n}`,
  bodyHelp: 'Нажми на тело, чтобы выбрать место',
  upgrade: 'Улучшить',
  topLevel: 'Максимум',
  levelOf: (n: number) => `Уровень ${n} из 3`,
  nothingToUpgrade: 'Поставь части на тело, и здесь появится, что можно улучшить',
  count: (n: number, max: number) => `Стоит ${n} из ${max}`,
  more: 'ещё',
  notFound: 'Ещё не найдено',
  ownedBy: (who: string) => `Носит ${who}`,
  locked: (part: string) => `${part}: ещё не найдено`,
  lockedAt: (part: string, who: string) => `${part}: добудь у соседа по имени ${who}`,
  zoomIn: 'Ближе',
  zoomOut: 'Дальше',
  noMouth: 'Без рта потомок не сможет есть. Поставь рот',
  baseColor: 'Тело',
  accentColor: 'Узор и плавники',
  glowColor: 'Свечение',
  pattern: 'Рисунок',
  glowPower: 'Яркость',
  stick: 'Движение',
  lift: 'Всплыть или нырнуть',
  toMenu: 'В меню',
  noWebgl: 'Не получилось запустить 3D-графику. Обнови браузер или открой игру на другом устройстве.',
  fps: (n: number) => `${n} кадров/с`,
} as const;

export const STAGE_NAMES: Record<StageId, string> = { cell: 'Клетка', ocean: 'Океан', creature: 'Существо', tribe: 'Племя', civilization: 'Цивилизация' };

export const MENU = {
  title: 'Родословная',
  motto: 'Один род: от клетки до хозяев планеты',
  resume: 'Продолжить',
  fresh: 'Новая игра',
  slots: 'Мои роды',
  slotsHint: 'Выбери, за кого играть',
  back: 'Назад',
  play: 'Играть',
  empty: 'Свободное место',
  replay: 'Стадию заново',
  replaySure: 'Точно заново?',
  remove: 'Удалить',
  removeSure: 'Точно удалить?',
  full: 'Все три места заняты. Удали один род, чтобы начать новый.',
  generation: (n: number) => `поколение ${n}`,
  noName: 'Безымянный род',
  path: 'Кем станет твой род?',
  kinName: 'Название рода',
  colour: 'Цвет',
  newborn: 'Твоя первая клетка',
  begin: 'Начать',
  skip: 'Пропустить',
  fullscreen: 'На весь экран',
  soon: 'скоро',
} as const;

export const PATHS: Record<Diet, { name: string; info: string }> = {
  plant: { name: 'Травоядный', info: 'Ест водоросли. Новые части чаще созревают в них.' },
  meat: { name: 'Хищник', info: 'Охотится на соседей и забирает их части.' },
  both: { name: 'Всеядный', info: 'Ест всё, но от каждого куска пользы меньше.' },
};

export const INTRO_LINES = [
  'Планета Омма. Тёплые моря, и ни одной живой души.',
  'Но издалека уже летит гость.',
  'Он принёс с собой жизнь.',
] as const;

export const CELL_TEXT = {
  grow: 'Рост',
  dash: 'Рывок',
  zap: 'Разряд',
  mate: 'Позвать пару',
  mateMet: 'Скоро появится потомок',
  go: 'В океан!',
  goHint: 'Клетка выросла. Можно выйти в океан',
  found: (name: string) => `Новая часть: ${name}`,
  bigger: 'Ты выросла!',
  leech: 'Прилипала! Крутись, чтобы её сбросить',
  meteor: 'Падает метеорит!',
  crit: 'Крит',
  block: 'Панцирь!',
  refuse: { plant: 'Твой рот не ест растения', meat: 'Твой рот не ест мясо' },
  death: 'Новая клетка вышла из яйца. ДНК стало меньше на десятую часть',
  move: 'Веди пальцем',
  help: [
    'Еда жуётся не сразу. Если тебя ударят, кусок выпадет.',
    'Кусай сзади, сбоку или пока враг кружится: удар сильнее. Укусы подряд тоже усиливаются.',
    'Красный клин на воде показывает, куда прыгнет охотник. Уйди вбок, он промахнётся и закружится.',
    'Части тела выпадают из побеждённых соседей, созревают в водорослях и лежат у чужих остатков.',
    'У соседа с золотым кольцом часть есть точно.',
    'Сердечко зовёт пару: там ставятся найденные части.',
    'Рывок и разряд появятся, когда поставишь нужные части.',
  ],
  grownTitle: 'Клетка выросла',
  grownText: 'Течение несёт её в открытый океан. Тело вытянулось, жгутик стал хвостом, по бокам прорезались плавники.',
  grownStats: { generation: 'Поколений', plants: 'Съедено растений', meat: 'Съедено мяса', wins: 'Побед' },
  stay: 'Ещё поплаваю',
} as const;

export const DEV = {
  title: 'Режим разработчика',
  places: 'Куда перейти',
  cheats: 'Помощь',
  view: 'Заставка',
  path: 'Выбор пути',
  editor: 'Редактор',
  size: (n: number) => `Клетка ${n}`,
  dna: '+200 ДНК',
  parts: 'Все части',
  heal: 'Бессмертие',
  finish: 'Закончить стадию',
  adapt: 'Глубина 120 м',
  meteor: 'Метеорит',
  leader: 'Вожак с частью',
  onlyCell: 'Это работает только на клетке',
  allFound: 'Все части уже найдены',
  speed: (n: number) => `Время ×${n}`,
  noGame: 'Сначала начни или загрузи игру',
  noStage: 'Это работает только на самой стадии',
  noNext: 'Следующей стадии ещё нет',
  onlyOcean: 'Это работает только в океане',
  hide: 'Спрятать кнопку DEV',
  hidden: 'Кнопка DEV спрятана. Вернуть: семь раз нажми на название игры',
} as const;

export const LAYERS = { light: 'Светлый слой', twilight: 'Сумрачный слой', dark: 'Тёмный слой' } as const;

export const OCEAN_TEXT = {
  health: 'Здоровье',
  stamina: 'Запас сил',
  bite: 'Укус',
  dash: 'Рывок',
  nest: 'В гнездо',
  menu: 'Пауза',
  pause: 'Пауза',
  resume: 'Играть дальше',
  how: 'Как играть',
  gotIt: 'Понятно',
  frames: (n: number) => `Игра шла на ${n} кадрах в секунду`,
  depth: (now: number, limit: number) => `${now} м из ${limit}`,
  metres: (n: number) => `${n} м`,
  pressure: 'Давит! Поднимись выше',
  adapting: 'Привыкаешь к глубине',
  adaptReady: 'Привыкание готово, вернись в гнездо',
  adapted: (n: number) => `Новое поколение выдержит ${n} м`,
  found: (name: string) => `Найдена часть: ${name}. Её можно поставить в гнезде`,
  noticed: 'Хищник тебя заметил',
  escaped: 'Хищник отстал',
  beaten: 'Ты прогнал хищника: +40 ДНК',
  death: 'Из гнезда вышла новая рыба. Десятая часть ДНК потеряна',
  help: [
    'Левый палец ведёт рыбу, правый поворачивает взгляд.',
    'Ползунок справа поднимает и опускает.',
    'Подплыви к еде ртом, чтобы съесть. От хищника спасают рывок и водоросли.',
    'Набери ДНК и вернись в гнездо, чтобы вырастить новое тело.',
    'Голубые кристаллы в глубине открывают новые части тела.',
  ],
} as const;

export const MODES = { body: 'Тело', parts: 'Части', upgrade: 'Улучшить', paint: 'Цвет' } as const;

export const CATEGORY_NAMES: Record<PartCategory, string> = { mouth: 'Рты', move: 'Движение', attack: 'Атака', defence: 'Защита', senses: 'Чувства' };

export const REFUSALS: Record<Refusal, string> = {
  dna: 'Не хватает ДНК',
  complexity: 'Тело станет слишком сложным',
  count: 'Больше таких частей не поставить',
};

export const PATTERN_NAMES: Record<PatternId, string> = {
  plain: 'Гладкий', belly: 'Брюшко', stripes: 'Полосы', spots: 'Пятна', rings: 'Кольца',
};

export interface PartText {
  name: string;
  /** What the part does, in a few words. */
  info: string;
  /** What gets better with levels: `of` is told the strength of a level. */
  gain: { name: string; of(power: number): string }[];
}
const n0 = (v: number) => String(Math.round(v));
const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;

export const PART_TEXT: Record<PartKind, PartText> = {
  simpleMouth: { name: 'Простой рот', info: 'Ест всё, но кусает слабо', gain: [{ name: 'Укус', of: (p) => n0(E.simpleMouthBite * p) }, { name: 'Польза еды', of: (p) => pct(mouthUse(p) - 1 || 0) }] },
  predatorJaw: { name: 'Челюсть хищника', info: 'Сильный укус, ест только мясо', gain: [{ name: 'Укус', of: (p) => n0(E.predatorJawBite * p) }, { name: 'Польза еды', of: (p) => pct(mouthUse(p) - 1 || 0) }] },
  herbivoreMouth: { name: 'Рот травоядного', info: 'Ест только растения', gain: [{ name: 'Польза еды', of: (p) => pct(mouthUse(p) - 1 || 0) }] },
  bigEyes: { name: 'Большие глаза', info: 'Видно дальше', gain: [{ name: 'Обзор', of: (p) => pct(E.bigEyesView * p) }] },
  whiskers: { name: 'Чуткие усы', info: 'Чуют тех, кто прячется', gain: [] },
  fins: { name: 'Боковые плавники', info: 'Скорость, а на суше лапы', gain: [{ name: 'Скорость', of: (p) => pct(E.finSpeed * p) }] },
  tailFin: { name: 'Хвостовой плавник', info: 'Много скорости, на суше хвост', gain: [{ name: 'Скорость', of: (p) => pct(E.tailFinSpeed * p) }] },
  flagellum: { name: 'Жгутик', info: 'Плывёшь быстрее. Рывка не даёт', gain: [{ name: 'Скорость', of: (p) => pct(E.flagellumSpeed * p) }] },
  jet: { name: 'Ускоритель', info: 'Даёт рывок и запас сил на него', gain: [{ name: 'Рывков подряд', of: (p) => String(Math.floor(CELL.stamina / (CELL.dashCost * (1 - E.jetSaving * (p - 1))))) }] },
  sail: { name: 'Плавник-парус', info: 'Поворачиваешь быстрее', gain: [{ name: 'Поворот', of: (p) => pct(E.sailTurn * p) }] },
  gills: { name: 'Жабры', info: 'Дышат в воде', gain: [] },
  strongTail: { name: 'Мощный хвост', info: 'Мышцы для скорости', gain: [{ name: 'Скорость', of: (p) => pct(E.strongTailSpeed * p) }] },
  spikes: { name: 'Шипы', info: 'Колют с той стороны, где растут', gain: [{ name: 'Урон', of: (p) => n0(E.spikes * p) }] },
  sucker: { name: 'Присоска', info: 'Укус лечит тебя', gain: [{ name: 'Лечит от урона', of: (p) => `${n0(E.drain * p * 100)}%` }] },
  electro: { name: 'Электроорган', info: 'Кнопка «Разряд»: бьёт и оглушает всех вокруг', gain: [{ name: 'Урон', of: (p) => n0(E.zap * p) }] },
  ramHead: { name: 'Таранный лоб', info: 'Удар на рывке. Заработает позже', gain: [] },
  poison: { name: 'Ядовитые железы', info: 'Травят тех, кто укусил. Чужой яд не страшен', gain: [{ name: 'Урон в секунду', of: (p) => n0(E.venom * p) }] },
  shell: { name: 'Панцирь', info: 'Закрывает бока и спину, голова открыта', gain: [{ name: 'Броня', of: (p) => n0(E.shellArmor * p) }] },
  inkSac: { name: 'Чернильный мешок', info: 'Чернильное облако. Заработает позже', gain: [] },
  healingSlime: { name: 'Целебная слизь', info: 'Раны сами заживают', gain: [{ name: 'Лечит в секунду', of: (p) => (E.healPerSecond * p).toLocaleString('ru-RU') }] },
  chameleon: { name: 'Маскировка', info: 'Замри, и тебя почти не видно', gain: [{ name: 'Заметность', of: (p) => pct(-E.chameleonHide * p) }] },
  lightPattern: { name: 'Светоузор', info: 'Успокаивает: хищники замечают позже', gain: [] },
  voiceSac: { name: 'Голосовой пузырь', info: 'Громкий зов. Заработает позже', gain: [] },
  crest: { name: 'Гребень', info: 'Нравится сородичам. Заработает позже', gain: [] },
};

export const STAT_NAMES = {
  health: 'Здоровье', speed: 'Скорость', turn: 'Поворот', bite: 'Укус', armor: 'Броня', view: 'Обзор', visibility: 'Заметность',
} as const;

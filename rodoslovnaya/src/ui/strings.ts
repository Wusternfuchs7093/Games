/** All texts of the game live here. */
import type { InstinctId, PartCategory, PartKind } from '../config/parts';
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
  bought: 'есть',
  thickness: 'Толщина',
  flat: 'Ширина тела',
  wholeBody: 'Всё тело',
  bodyPlace: (i: number, n: number) => `Место ${i} из ${n}`,
  bodyHelp: 'Нажми на тело, чтобы выбрать место',
  upgrade: (n: number, cost: number) => `До уровня ${n} за ${cost} ДНК`,
  topLevel: 'Высший уровень',
  locked: 'Эту часть ещё надо найти',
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
  begin: 'Начать',
  skip: 'Пропустить',
  fullscreen: 'На весь экран',
  soon: 'скоро',
} as const;

export const PATHS: Record<Diet, { name: string; info: string }> = {
  plant: { name: 'Травоядный', info: 'Ест растения. Еды много, но от зубастых придётся убегать.' },
  meat: { name: 'Хищник', info: 'Ест мясо и охотится. Мясо даёт больше ДНК.' },
  both: { name: 'Всеядный', info: 'Ест всё подряд, но пользы от каждого куска меньше.' },
};

export const INTRO_LINES = [
  'Планета Омма. Тёплые моря, и ни одной живой души.',
  'Но издалека уже летит гость.',
  'Он принёс с собой жизнь.',
] as const;

export const CELL_TEXT = {
  grow: 'Рост',
  dash: 'Рывок',
  mate: 'Позвать пару',
  mateComing: 'Пара уже плывёт. Держись рядом',
  mateMet: 'Скоро появится потомок',
  go: 'В океан!',
  goHint: 'Клетка выросла. Можно выйти в океан',
  found: (name: string) => `Найдена часть: ${name}. Позови пару, чтобы поставить её`,
  sizes: ['Ты самая маленькая в этой луже', 'Ты выросла! Бывшие великаны теперь ростом с тебя', 'Ты выросла! Вода вокруг становится глубже', 'Ты выросла! Слышно, как шумит океан', 'Последний рост: дальше только океан'],
  noticed: 'За тобой гонятся! Уходи рывком',
  refuse: { plant: 'Твой рот не ест растения. Ищи мясо', meat: 'Твой рот не ест мясо. Ищи зелень' },
  death: 'Из яйца вышла новая клетка. Десятая часть ДНК потеряна',
  hints: {
    move: 'Веди пальцем: клетка плывёт за ним.',
    plant: 'Ешь зелёные комочки, чтобы расти.',
    meat: 'Ешь красные кусочки и кусай тех, кто меньше.',
    both: 'Ешь зелёные комочки и красные кусочки.',
    dash: 'Второй палец или кнопка справа дают рывок.',
    mate: 'Набрал ДНК? Позови пару и измени тело потомка.',
  },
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
  hints: [
    'Левый палец ведёт рыбу, правый поворачивает взгляд.',
    'Ползунок справа поднимает и опускает.',
    'Подплыви к еде ртом, чтобы съесть. От хищника спасают рывок и водоросли.',
    'Набери ДНК и вернись в гнездо, чтобы вырастить новое тело.',
    'Голубые кристаллы в глубине открывают новые части тела.',
  ],
} as const;

export const MODES = { body: 'Тело', parts: 'Части', paint: 'Цвет' } as const;

export const CATEGORY_NAMES: Record<PartCategory, string> = { mouth: 'Рты', senses: 'Чувства', move: 'Движение', fight: 'Бой', special: 'Особые' };

export const HINTS: Record<keyof typeof MODES | 'part' | 'test', string> = {
  body: 'Тяни за нос, хвост или спину. Два пальца меняют толщину.',
  parts: 'Нажми на часть или вытащи её пальцем на тело.',
  paint: 'Цвет, рисунок и свечение бесплатны.',
  part: 'Тяни часть по телу. Унеси её в сторону, чтобы убрать.',
  test: 'Левый палец ведёт, правый поворачивает камеру.',
};

export const INSTINCTS: Record<InstinctId, string> = { aggression: 'Агрессия', bond: 'Общение', cunning: 'Хитрость' };

export const REFUSALS: Record<Refusal, string> = {
  dna: 'Не хватает ДНК',
  complexity: 'Тело станет слишком сложным',
  count: 'Больше таких частей не поставить',
};

export const PATTERN_NAMES: Record<PatternId, string> = {
  plain: 'Гладкий', belly: 'Брюшко', stripes: 'Полосы', spots: 'Пятна', rings: 'Кольца',
};

export const PART_TEXT: Record<PartKind, { name: string; info: string }> = {
  simpleMouth: { name: 'Простой рот', info: 'укус 5' },
  predatorJaw: { name: 'Челюсть хищника', info: 'укус 12' },
  herbivoreMouth: { name: 'Рот травоядного', info: 'еда из растений +30%' },
  bigEyes: { name: 'Большие глаза', info: 'обзор +25%' },
  whiskers: { name: 'Чуткие усы', info: 'видит скрытое на 15 м' },
  fins: { name: 'Боковые плавники', info: 'на суше лапы' },
  tailFin: { name: 'Хвостовой плавник', info: 'скорость, на суше хвост' },
  flagellum: { name: 'Жгутик', info: 'немного скорости' },
  sail: { name: 'Плавник-парус', info: 'поворот +30%' },
  gills: { name: 'Жабры', info: 'дыхание в воде' },
  spikes: { name: 'Шипы', info: 'возврат 20% урона' },
  ramHead: { name: 'Таранный лоб', info: 'удар в рывке 20' },
  strongTail: { name: 'Мощный хвост', info: 'скорость +15%' },
  shell: { name: 'Панцирь', info: 'броня 3, скорость -8%' },
  inkSac: { name: 'Чернильный мешок', info: 'облако на 4 с' },
  lightPattern: { name: 'Светоузор', info: 'доверие +20%' },
  voiceSac: { name: 'Голосовой пузырь', info: 'зов на 40 м' },
  healingSlime: { name: 'Целебная слизь', info: 'лечение 2/с вне боя' },
  crest: { name: 'Гребень', info: 'спутники +1' },
  chameleon: { name: 'Хамелеон', info: 'заметность -30%' },
};

export const STAT_NAMES = {
  health: 'Здоровье', speed: 'Скорость', turn: 'Поворот', bite: 'Укус', armor: 'Броня', view: 'Обзор', visibility: 'Заметность',
} as const;

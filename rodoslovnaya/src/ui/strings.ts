/** All texts of the game live here. */
import type { InstinctId, PartCategory, PartKind } from '../config/parts';
import type { PatternId } from '../config/skin';
import type { Refusal } from '../editor/session';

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
  done: (n: number) => `Вырастить поколение ${n}`,
  go: 'Выпустить в океан',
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
  addVertebra: 'Добавить позвонок',
  removeVertebra: 'Убрать позвонок',
  baseColor: 'Тело',
  accentColor: 'Узор и плавники',
  glowColor: 'Свечение',
  pattern: 'Рисунок',
  glowPower: 'Яркость',
  stick: 'Движение',
  lift: 'Всплыть или нырнуть',
  noWebgl: 'Не получилось запустить 3D-графику. Обнови браузер или открой игру на другом устройстве.',
  fps: (n: number) => `${n} кадров/с`,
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
  resume: 'Плыть дальше',
  restart: 'Начать игру заново',
  restartSure: 'Точно? Рыба и ДНК пропадут',
  frames: (n: number) => `Игра шла на ${n} кадрах в секунду`,
  depth: (now: number, limit: number) => `${now} м из ${limit}`,
  metres: (n: number) => `${n} м`,
  pressure: 'Давит! Поднимись выше',
  adapting: 'Привыкаешь к глубине',
  adaptReady: 'Привыкание готово, вернись в гнездо',
  adapted: (n: number) => `Новое поколение выдержит ${n} м`,
  noticed: 'Хищник тебя заметил',
  escaped: 'Хищник отстал',
  beaten: 'Ты прогнал хищника: +40 ДНК',
  death: 'Из гнезда вышла новая рыба. Десятая часть ДНК потеряна',
  hints: [
    'Левый палец ведёт рыбу, правый поворачивает взгляд.',
    'Ползунок справа поднимает и опускает.',
    'Подплыви к еде ртом, чтобы съесть. От хищника спасают рывок и водоросли.',
    'Набери ДНК и вернись в гнездо, чтобы вырастить новое тело.',
  ],
} as const;

export const TABS: Record<'body' | PartCategory | 'paint', string> = {
  body: 'Тело', mouth: 'Рты', senses: 'Чувства', move: 'Движение', fight: 'Бой', special: 'Особые', paint: 'Цвет',
};

export const HINTS: Record<keyof typeof TABS | 'part' | 'test', string> = {
  body: 'Потяни позвонок, чтобы изменить форму. Верхняя точка меняет толщину.',
  mouth: 'Перетащи рот на тело или нажми на него.',
  senses: 'Перетащи часть на тело. Свайп по пустому месту вращает.',
  move: 'Плавники на суше станут лапами: широкие сильнее, узкие быстрее.',
  fight: 'Часть, поставленная на середину спины, будет одна, сбоку станет парной.',
  special: 'Перетащи часть на тело или нажми на неё.',
  paint: 'Цвет, рисунок и свечение бесплатны.',
  part: 'Тяни часть по телу. Унеси её в сторону, чтобы убрать.',
  test: 'Левый палец ведёт, правый поворачивает камеру.',
};

export const INSTINCTS: Record<InstinctId, string> = { aggression: 'Агрессия', bond: 'Общение', cunning: 'Хитрость' };

export const REFUSALS: Record<Refusal, string> = {
  dna: 'Не хватает ДНК',
  complexity: 'Тело станет слишком сложным',
  count: 'Больше таких частей не поставить',
  spine: 'Позвонков может быть от 4 до 8',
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

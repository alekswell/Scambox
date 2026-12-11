'use strict';
// SCAMBOX: сервер party-игр без внешних зависимостей (только Node.js 18+).
// Игры: «Ляп-дуэль», «Чат-выживание», «Викторина на вылет», «Принт-баттл».
// HTTP раздаёт public/, WebSocket реализован вручную (RFC 6455).

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = +process.env.PORT || 3000;
const SCALE = +process.env.TIMER_SCALE || 1; // для тестов можно ускорить таймеры
const ROUNDS = 2;
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 8;
const T = {
  answer: 75000 * SCALE,
  vote: 20000 * SCALE,
  reveal: 7000 * SCALE,
  scores: 8000 * SCALE,
  cAnswer: 60000 * SCALE,
  cVote: 30000 * SCALE,
  cReveal: 9000 * SCALE,
  qAnswer: 15000 * SCALE,
  qReveal: 6000 * SCALE,
  pDraw: 60000 * SCALE,
  pCap: 40000 * SCALE,
  pVote: 30000 * SCALE,
  pReveal: 9000 * SCALE,
  gGuess: 20000 * SCALE,
  gVote: 12000 * SCALE,
  gReveal: 7000 * SCALE,
  fAnswer: 15000 * SCALE,
  fVote: 30000 * SCALE,
  fReveal: 8000 * SCALE,
};
const FAKE_ROUNDS = 4;
const LIVES = 3;
const CHAT_ROUNDS = 5;
const QUIZ_ROUNDS = 8;

const GAMES = [
  { id: 'duel', name: 'Ляп-дуэль', icon: '🥊', desc: 'Смешные ответы, все голосуют', ready: true },
  { id: 'chat', name: 'Чат-выживание', icon: '💬', desc: 'Отвечай на сообщения, худший теряет жизнь', ready: true },
  { id: 'quiz', name: 'Викторина на вылет', icon: '💀', desc: 'Ошибся — потерял жизнь', ready: true },
  { id: 'tees', name: 'Принт-баттл', icon: '👕', desc: 'Рисуем принты, придумываем подписи', ready: true },
  { id: 'pct', name: 'Процентник', icon: '📊', desc: 'Угадай процент, остальные: больше или меньше', ready: true },
  { id: 'fake', name: 'Самозванец', icon: '🕵️', desc: 'Один не знает вопроса — найдите его', ready: true },
];

// ---------- данные для «Процентника» и «Самозванца» ----------
// (значения приблизительные, для игры)
const PCT = [
  ['Какую часть поверхности Земли покрывает вода?', 71],
  ['Сколько % воздуха — кислород?', 21],
  ['Сколько % воздуха — азот?', 78],
  ['Сколько % людей на Земле — левши?', 10],
  ['Сколько % суши Земли покрыто лесами?', 31],
  ['Сколько % Антарктиды покрыто льдом?', 98],
  ['Сколько % людей на Земле — рыжие?', 2],
  ['Сколько % населения Земли живёт в городах?', 57],
  ['Сколько % массы арбуза — вода?', 92],
  ['Сколько % массы яблока — вода?', 86],
  ['Сколько % всей воды на Земле — пресная?', 3],
  ['Сколько % населения Земли живёт в Азии?', 59],
  ['Сколько % поверхности Луны видно с Земли?', 59],
  ['Какую часть суши занимает Россия (в %)?', 11],
  ['Сколько % массы Солнечной системы приходится на Солнце?', 99],
  ['Сколько % людей на Земле имеют голубые глаза?', 9],
  ['Сколько % тела взрослого человека — вода?', 60],
  ['Сколько % земной коры по массе — кислород?', 46],
  ['Сколько % людей на Земле — правши?', 90],
  ['Сколько % зарядки у телефона обычно хватает, чтобы дожить до вечера? Угадай, сколько % людей говорят «хватает»', 40],
].slice(0, 19);
const FAKEQ = [
  'Насколько ты любишь острую еду?',
  'Насколько ты любишь рано вставать?',
  'Насколько ты боишься пауков?',
  'Насколько тебе нравится ананас на пицце?',
  'Насколько ты любишь холодный душ?',
  'Как часто ты опаздываешь?',
  'Насколько ты любишь караоке?',
  'Насколько ты любишь выступать перед людьми?',
  'Насколько ты любишь сладкое?',
  'Насколько ты любишь ходить пешком?',
  'Насколько ты любишь фильмы ужасов?',
  'Насколько ты любишь убираться дома?',
  'Насколько ты любишь высоту?',
  'Насколько тебе нравится зима?',
  'Насколько ты любишь танцевать?',
  'Как часто ты сидишь в телефоне перед сном?',
];
const isLivesGame = (g) => g === 'chat' || g === 'quiz';

// первый вариант в списке — правильный (порядок перемешивается при показе)
const QUIZ = [
  ['Столица Австралии?', ['Канберра', 'Сидней', 'Мельбурн', 'Перт']],
  ['Сколько планет в Солнечной системе?', ['8', '7', '9', '10']],
  ['Какой океан самый большой?', ['Тихий', 'Атлантический', 'Индийский', 'Северный Ледовитый']],
  ['Кто написал «Войну и мир»?', ['Лев Толстой', 'Фёдор Достоевский', 'Антон Чехов', 'Иван Тургенев']],
  ['Химический символ золота?', ['Au', 'Ag', 'Go', 'Gd']],
  ['Сколько ног у паука?', ['8', '6', '10', '12']],
  ['Самая высокая гора мира над уровнем моря?', ['Эверест', 'Килиманджаро', 'Эльбрус', 'Монблан']],
  ['В каком году человек впервые высадился на Луну?', ['1969', '1961', '1975', '1957']],
  ['Какой газ преобладает в атмосфере Земли?', ['Азот', 'Кислород', 'Углекислый газ', 'Водород']],
  ['Сколько клавиш у стандартного пианино?', ['88', '66', '76', '100']],
  ['Столица Канады?', ['Оттава', 'Торонто', 'Монреаль', 'Ванкувер']],
  ['Самое большое млекопитающее?', ['Синий кит', 'Слон', 'Белая акула', 'Жираф']],
  ['Какой металл жидкий при комнатной температуре?', ['Ртуть', 'Свинец', 'Олово', 'Алюминий']],
  ['Кто нарисовал «Мону Лизу»?', ['Леонардо да Винчи', 'Микеланджело', 'Рафаэль', 'Ван Гог']],
  ['Самое быстрое наземное животное?', ['Гепард', 'Лев', 'Лошадь', 'Антилопа']],
  ['Сколько минут в сутках?', ['1440', '1200', '1600', '1240']],
  ['Какая планета ближе всего к Солнцу?', ['Меркурий', 'Венера', 'Марс', 'Земля']],
  ['Что измеряют в герцах?', ['Частоту', 'Мощность', 'Силу тока', 'Давление']],
  ['Столица Турции?', ['Анкара', 'Стамбул', 'Измир', 'Анталья']],
  ['Сколько игроков одной команды на поле в футболе?', ['11', '10', '9', '12']],
];

const THEMES = [
  'Грустный банан', 'Кот-программист', 'Пингвин в отпуске', 'Космический борщ',
  'Дракон на диете', 'Влюблённый робот', 'Привидение-бухгалтер', 'Утка-детектив',
  'Бабушка-хакер', 'Динозавр на работе', 'Пельмень-супергерой', 'Хомяк-миллионер',
];
const SHIRT_COLS = ['#e0566b', '#4fa3e0', '#5cc48a', '#e0b84f', '#a77be0', '#e08a4f', '#4fc7c7', '#d96bb0'];
const PNG_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
// картинка-заглушка для тех, кто не успел нарисовать
const PLACEHOLDER_IMG =
  'data:image/svg+xml;base64,' +
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><circle cx="150" cy="150" r="100" fill="#ffd23f"/><circle cx="115" cy="125" r="12" fill="#111"/><circle cx="185" cy="125" r="12" fill="#111"/><path d="M105 195 Q150 170 195 195" stroke="#111" stroke-width="9" fill="none" stroke-linecap="round"/></svg>'
  ).toString('base64');

const CHAT_PROMPTS = [
  'Друг пишет: «Я случайно отправил начальнику мем про него. Что мне делать?»',
  'Мама пишет: «Сынок, я завела аккаунт во всех соцсетях сразу. Как удалить интернет?»',
  'Сосед пишет в домовой чат: «Кто-то украл мой коврик. Я знаю, что это один из вас»',
  'Незнакомец пишет: «Привет, это ты выиграл круиз на Луну?»',
  'Коллега пишет: «Совещание перенесли на 6 утра. Приносим печеньки»',
  'Брат пишет: «Я купил говорящего попугая, а он знает твои секреты»',
  'Банк пишет: «Ваша карта грустит. Пополните её, чтобы она улыбнулась»',
  'Одноклассник пишет: «Вспомнил, что ты должен мне 50 рублей с 2009 года. Проценты набежали»',
  'Учитель пишет в родительский чат: «Кто принёс в школу живого краба?»',
  'Бабушка пишет: «Внучок, я нашла твой дневник в интернете. Он очень популярный»',
  'Курьер пишет: «Я у двери. Дверь смотрит на меня странно»',
  'Соседка снизу пишет: «Милый, вы там случайно не тренируете слона?»',
  'Девушка пишет: «Нам надо серьёзно поговорить про твоего кота»',
  'Начальник пишет: «Зайди ко мне. Не волнуйся. Волнуйся»',
  'Друг пишет: «Я записал нас на марафон. Он начинается через 10 минут»',
  'Робот-пылесос пишет: «Я нашёл что-то под диваном. Не спрашивай»',
  'Таксист пишет: «Я приехал. Вы где? Я где?»',
  'Хозяин квартиры пишет: «Про дракона в договоре мы уже говорили»',
  'Фитнес-клуб пишет: «Мы заметили, что вы нас избегаете. Мы вас тоже»',
  'Подруга пишет: «Угадай, кого я встретила в магазине. Подсказка: ты ей должен»',
  'Дедушка пишет: «Нашёл в гараже что-то странное. Оно пищит»',
  'Школьный друг пишет: «Помнишь капсулу времени, которую мы закопали? Её откопала полиция»',
  'Курс медитации пишет: «Ваше спокойствие закончилось. Продлить?»',
  'Директор пишет: «Кто оставил в холодильнике подписанную рыбу?»',
  'Сестра пишет: «Я записала твой голос во сне. Хочешь послушать?»',
  'Мастер пишет: «Я всё починил. Но теперь это уже не холодильник»',
  'Неизвестный номер пишет: «Это опять я. Помнишь?»',
  'Турагент пишет: «Отель отличный. Только его ещё не построили»',
  'Соседский пёс (через хозяина) требует встречи по вопросу забора',
  'Друг пишет: «Срочно! Нужен совет, как вежливо отказаться от свадьбы. Моей»',
];

const PROMPTS = [
  'Худшее, что можно услышать от стоматолога',
  'Название нового вкуса чипсов, который никто не купит',
  'Что на самом деле делает кот, пока вы на работе',
  'Неожиданный побочный эффект от волшебной палочки',
  'Самый странный пункт в списке дел супергероя',
  'Отмазка, почему я опоздал на собственную свадьбу',
  'Что бы написал в резюме динозавр',
  'Худший слоган для школы плавания',
  'Что на самом деле лежит у бабушки в холодильнике',
  'Странное правило в отеле для инопланетян',
  'Новая олимпийская дисциплина, в которой я бы взял золото',
  'Самое неловкое, что можно сказать на первом свидании',
  'Название фильма ужасов про бытовую технику',
  'Что шепчет робот-пылесос по ночам',
  'Худшее имя для домашней рыбки',
  'Подпись под семейным фото, где все в носках',
  'Что написано мелким шрифтом в договоре с драконом',
  'Самая бесполезная суперсила',
  'Рекламный слоган для будильника',
  'Что скажет навигатор, когда вы окончательно заблудились',
  'Как объяснить начальнику, почему я сплю на работе',
  'Секретное хобби президента',
  'Новое правило в детском саду для взрослых',
  'Что находится в самом конце интернета',
  'Неудачная идея для стартапа на миллион',
  'Что кричит чайка, укравшая мороженое',
  'Странная фраза, которую услышишь только в такси',
  'Название духов с запахом понедельника',
  'О чём мечтает холодильник',
  'Совет от мудрого хомяка',
  'Худшая тема для школьного сочинения',
  'Чем занимаются зомби в выходной',
  'Последнее, что хочется найти в тарелке супа',
  'Блюдо, которое нельзя вносить в меню ресторана',
  'Самая неубедительная угроза',
  'Что на самом деле значит «скоро буду»',
  'Режим в смартфоне, которого всем не хватает',
  'Народная примета: если ..., то будет счастье',
  'Что слышно, если приложить ухо к стене в офисе',
  'Название реалити-шоу про пингвинов',
];

// ---------- утилиты ----------
function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const rid = (n) => crypto.randomBytes(n).toString('hex');

function lanIPs() {
  const out = [];
  // в приложении на Android адрес передаёт оболочка (os.networkInterfaces там может быть закрыт)
  for (const ip of String(process.env.SCAMBOX_IP || '').split(',')) if (ip.trim()) out.push(ip.trim());
  try {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const i of list || []) {
        if (i.family === 'IPv4' && !i.internal && !out.includes(i.address)) out.push(i.address);
      }
    }
  } catch (e) {}
  return out;
}

// ---------- HTTP ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
const PUB = path.join(__dirname, 'public');

const server = http.createServer((req, res) => {
  let url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/api/info') {
    // CORS нужен, чтобы приложение на ТВ/телефоне могло найти сервер в сети
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ app: 'scambox', ips: lanIPs(), port: PORT }));
    return;
  }
  if (url === '/') url = '/play.html';
  if (url === '/host') url = '/host.html';
  const file = path.normalize(path.join(PUB, url));
  if (!file.startsWith(PUB + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Не найдено');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

// ---------- WebSocket (RFC 6455, минимум) ----------
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function frame(op, payload) {
  const l = payload.length;
  let h;
  if (l < 126) h = Buffer.from([0x80 | op, l]);
  else if (l < 65536) {
    h = Buffer.alloc(4);
    h[0] = 0x80 | op;
    h[1] = 126;
    h.writeUInt16BE(l, 2);
  } else {
    h = Buffer.alloc(10);
    h[0] = 0x80 | op;
    h[1] = 127;
    h.writeBigUInt64BE(BigInt(l), 2);
  }
  return Buffer.concat([h, payload]);
}

function send(ws, obj) {
  if (ws && ws.socket && !ws.socket.destroyed && ws.socket.writable) {
    ws.socket.write(frame(1, Buffer.from(JSON.stringify(obj))));
  }
}

function parseFrames(ws) {
  for (;;) {
    const b = ws.buf;
    if (b.length < 2) return;
    const fin = !!(b[0] & 0x80);
    const op = b[0] & 0x0f;
    const masked = !!(b[1] & 0x80);
    let len = b[1] & 0x7f;
    let off = 2;
    if (len === 126) {
      if (b.length < 4) return;
      len = b.readUInt16BE(2);
      off = 4;
    } else if (len === 127) {
      if (b.length < 10) return;
      len = Number(b.readBigUInt64BE(2));
      off = 10;
    }
    if (len > 1048576 || !masked) {
      ws.socket.destroy();
      return;
    }
    if (b.length < off + 4 + len) return;
    const mask = b.subarray(off, off + 4);
    const data = Buffer.from(b.subarray(off + 4, off + 4 + len));
    for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
    ws.buf = b.subarray(off + 4 + len);
    if (op === 8) {
      ws.socket.end(frame(8, Buffer.alloc(0)));
      return;
    }
    if (op === 9) {
      ws.socket.write(frame(10, data));
      continue;
    }
    if (op === 10) continue;
    if (op === 1 || op === 0) {
      if (op === 1) ws.frag = [data];
      else if (ws.frag) ws.frag.push(data);
      if (fin && ws.frag) {
        const text = Buffer.concat(ws.frag).toString('utf8');
        ws.frag = null;
        handle(ws, text);
      }
    }
  }
}

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' +
      accept +
      '\r\n\r\n'
  );
  socket.setNoDelay(true);
  const ws = { socket, buf: Buffer.alloc(0), frag: null, role: null, room: null, pid: null };
  socket.on('data', (d) => {
    ws.buf = Buffer.concat([ws.buf, d]);
    try {
      parseFrames(ws);
    } catch (e) {
      console.error('ws error', e);
      socket.destroy();
    }
  });
  socket.on('close', () => onClose(ws));
  socket.on('error', () => socket.destroy());
});

// ---------- игровая логика ----------
const rooms = new Map();

function newCode() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += L[crypto.randomInt(L.length)];
    if (!rooms.has(c)) return c;
  }
}

function createRoom(ws) {
  const room = {
    code: newCode(),
    hostToken: rid(8),
    hostWs: ws,
    players: [],
    phase: 'menu',
    game: null,
    answers: {},
    cvotes: {},
    opts: [],
    cprompt: '',
    cresult: null,
    q: null,
    t: null,
    g: null,
    f: null,
    round: 0,
    prompts: [],
    idx: -1,
    used: new Set(),
    deadline: null,
    dur: 0,
    timer: null,
    next: null,
    touched: Date.now(),
  };
  rooms.set(room.code, room);
  return room;
}

function setPhase(room, phase, ms, next) {
  clearTimeout(room.timer);
  room.phase = phase;
  room.dur = ms || 0;
  room.deadline = ms ? Date.now() + ms : null;
  room.next = next || null;
  if (ms && next) room.timer = setTimeout(next, ms);
  broadcast(room);
}

function pendingFor(room, pid) {
  const out = [];
  for (const p of room.prompts) {
    if (p.a.pid === pid && p.a.text === null) out.push({ prompt: p, slot: 'a' });
    if (p.b.pid === pid && p.b.text === null) out.push({ prompt: p, slot: 'b' });
  }
  return out;
}

function votersOf(room, p) {
  return room.players.filter((x) => x.id !== p.a.pid && x.id !== p.b.pid);
}

function takePrompt(room) {
  let pool = PROMPTS.filter((t) => !room.used.has(t));
  if (!pool.length) {
    room.used.clear();
    pool = PROMPTS;
  }
  const t = pool[crypto.randomInt(pool.length)];
  room.used.add(t);
  return t;
}

function startGame(room) {
  room.players = room.players.filter((p) => p.connected);
  if (room.players.length < MIN_PLAYERS) return false;
  room.round = 0;
  room.used.clear();
  for (const p of room.players) p.score = 0;
  startRound(room);
  return true;
}

function startRound(room) {
  room.round++;
  const ids = shuffle(room.players.map((p) => p.id));
  const n = ids.length;
  room.prompts = ids.map((pid, k) => ({
    id: k,
    text: takePrompt(room),
    a: { pid, text: null },
    b: { pid: ids[(k + 1) % n], text: null },
    votes: {},
    auto: false,
    result: null,
  }));
  room.idx = -1;
  setPhase(room, 'answering', T.answer, () => endAnswering(room));
}

function checkAnswersDone(room) {
  if (room.phase !== 'answering') return;
  const waiting = room.players.some((p) => p.connected && pendingFor(room, p.id).length);
  if (!waiting) endAnswering(room);
}

function endAnswering(room) {
  room.idx = -1;
  nextDuel(room);
}

function nextDuel(room) {
  for (;;) {
    room.idx++;
    if (room.idx >= room.prompts.length) return endRound(room);
    const p = room.prompts[room.idx];
    const ha = p.a.text !== null;
    const hb = p.b.text !== null;
    if (!ha && !hb) continue;
    if (!ha || !hb) {
      p.auto = true;
      return resolve(room);
    }
    p.votes = {};
    setPhase(room, 'voting', T.vote, () => resolve(room));
    checkVotesDone(room);
    return;
  }
}

function checkVotesDone(room) {
  if (room.phase !== 'voting') return;
  const p = room.prompts[room.idx];
  const waiting = votersOf(room, p).some((v) => v.connected && !p.votes[v.id]);
  if (!waiting) resolve(room);
}

function resolve(room) {
  const p = room.prompts[room.idx];
  const mult = room.round;
  const nv = votersOf(room, p).length;
  let va = 0;
  let vb = 0;
  for (const v of Object.values(p.votes)) {
    if (v === 'a') va++;
    else if (v === 'b') vb++;
  }
  const pa = room.players.find((x) => x.id === p.a.pid);
  const pb = room.players.find((x) => x.id === p.b.pid);
  let ptsA = 0;
  let ptsB = 0;
  let swA = false;
  let swB = false;
  if (p.auto) {
    if (p.a.text !== null) ptsA = 100 * mult;
    else ptsB = 100 * mult;
  } else {
    ptsA = va * 100 * mult;
    ptsB = vb * 100 * mult;
    if (nv >= 2) {
      if (va === nv) {
        swA = true;
        ptsA += 250 * mult;
      }
      if (vb === nv) {
        swB = true;
        ptsB += 250 * mult;
      }
    }
  }
  if (pa) pa.score += ptsA;
  if (pb) pb.score += ptsB;
  p.result = { va, vb, ptsA, ptsB, swA, swB };
  setPhase(room, 'reveal', T.reveal, () => nextDuel(room));
}

function endRound(room) {
  if (room.round < ROUNDS) {
    setPhase(room, 'scores', T.scores, () => startRound(room));
  } else {
    setPhase(room, 'final', 0, null);
  }
}

function toMenu(room) {
  clearTimeout(room.timer);
  room.players = room.players.filter((p) => p.connected);
  for (const p of room.players) {
    p.score = 0;
    p.lives = LIVES;
  }
  room.round = 0;
  room.prompts = [];
  room.idx = -1;
  room.game = null;
  room.answers = {};
  room.cvotes = {};
  room.opts = [];
  room.cresult = null;
  room.q = null;
  room.t = null;
  room.g = null;
  room.f = null;
  setPhase(room, 'menu', 0, null);
}

// ---------- игра «Викторина на вылет» ----------
// У каждого 3 жизни. На каждый вопрос 15 секунд. Ошибся или не успел — минус жизнь.
// Верный ответ даёт очки: 100 + до 50 за скорость.
function startQuiz(room) {
  room.players = room.players.filter((p) => p.connected);
  if (room.players.length < MIN_PLAYERS) return false;
  room.round = 0;
  for (const p of room.players) {
    p.score = 0;
    p.lives = LIVES;
  }
  room.q = { qs: shuffle(QUIZ).slice(0, QUIZ_ROUNDS), cur: null, ans: {}, res: null };
  quizRound(room);
  return true;
}

function quizRound(room) {
  room.round++;
  const [text, opts] = room.q.qs[room.round - 1];
  const sh = shuffle(opts.map((o, i) => [o, i === 0]));
  room.q.cur = { text, opts: sh.map((x) => x[0]), correct: sh.findIndex((x) => x[1]) };
  room.q.ans = {};
  room.q.res = null;
  setPhase(room, 'q_answer', T.qAnswer, () => quizResolve(room));
}

function checkQuizAnswers(room) {
  if (room.phase !== 'q_answer') return;
  const waiting = aliveP(room).some((p) => p.connected && !room.q.ans[p.id]);
  if (!waiting) quizResolve(room);
}

function quizResolve(room) {
  const q = room.q;
  const lost = [];
  for (const p of aliveP(room)) {
    const a = q.ans[p.id];
    if (a && a.k === q.cur.correct) p.score += a.pts;
    else {
      p.lives--;
      lost.push(p.name);
    }
  }
  q.res = { lost };
  setPhase(room, 'q_reveal', T.qReveal, () => {
    if (aliveP(room).length <= 1 || room.round >= QUIZ_ROUNDS) setPhase(room, 'final', 0, null);
    else quizRound(room);
  });
}

// ---------- игра «Принт-баттл» ----------
// Все рисуют принт на тему, потом подписывают рисунок соседа. Получаются футболки
// (рисунок одного + подпись другого). Голосуют за лучшую, за свои нельзя. Очки получают оба автора.
function startTees(room) {
  room.players = room.players.filter((p) => p.connected);
  if (room.players.length < MIN_PLAYERS) return false;
  room.round = 1;
  for (const p of room.players) {
    p.score = 0;
    p.lives = LIVES;
  }
  const theme = THEMES[crypto.randomInt(THEMES.length)];
  room.t = { theme, draws: {}, caps: {}, capOf: {}, shirts: [], votes: {}, res: null };
  setPhase(room, 'p_draw', T.pDraw, () => teesEndDraw(room));
  return true;
}

function teesCheckDraw(room) {
  if (room.phase !== 'p_draw') return;
  if (!room.players.some((p) => p.connected && !room.t.draws[p.id])) teesEndDraw(room);
}

function teesEndDraw(room) {
  const t = room.t;
  for (const p of room.players) if (!t.draws[p.id]) t.draws[p.id] = PLACEHOLDER_IMG;
  const order = shuffle(room.players.map((p) => p.id));
  order.forEach((id, k) => {
    t.capOf[id] = order[(k + 1) % order.length];
  });
  setPhase(room, 'p_cap', T.pCap, () => teesEndCap(room));
}

function teesCheckCap(room) {
  if (room.phase !== 'p_cap') return;
  if (!room.players.some((p) => p.connected && !room.t.caps[p.id])) teesEndCap(room);
}

function teesEndCap(room) {
  const t = room.t;
  for (const p of room.players) if (!t.caps[p.id]) t.caps[p.id] = '…без подписи…';
  t.shirts = room.players.map((p, k) => {
    const capBy = Object.keys(t.capOf).find((id) => t.capOf[id] === p.id);
    return { author: p.id, capBy, img: t.draws[p.id], cap: t.caps[capBy], col: SHIRT_COLS[k % SHIRT_COLS.length] };
  });
  t.votes = {};
  setPhase(room, 'p_vote', T.pVote, () => teesResolve(room));
  teesCheckVotes(room);
}

const teesEligible = (room, pid) =>
  room.t.shirts.map((s, k) => ({ s, k })).filter((o) => o.s.author !== pid && o.s.capBy !== pid);

function teesCheckVotes(room) {
  if (room.phase !== 'p_vote') return;
  const waiting = room.players.some((p) => p.connected && room.t.votes[p.id] === undefined && teesEligible(room, p.id).length);
  if (!waiting) teesResolve(room);
}

function teesResolve(room) {
  const t = room.t;
  const votes = t.shirts.map(() => 0);
  for (const k of Object.values(t.votes)) if (votes[k] !== undefined) votes[k]++;
  t.res = votes.map((v) => ({ votes: v }));
  t.shirts.forEach((s, k) => {
    const a = room.players.find((x) => x.id === s.author);
    const b = room.players.find((x) => x.id === s.capBy);
    if (a) a.score += votes[k] * 100;
    if (b) b.score += votes[k] * 100;
  });
  setPhase(room, 'p_reveal', T.pReveal, () => setPhase(room, 'final', 0, null));
}

// ---------- игра «Чат-выживание» ----------
// У каждого 3 жизни. В раунде все живые отвечают на одно сообщение, затем все
// голосуют за лучший ответ (за свой нельзя). Худший ответ (или молчание) = минус жизнь.
function aliveP(room) {
  return room.players.filter((p) => p.lives > 0);
}

function startChat(room) {
  room.players = room.players.filter((p) => p.connected);
  if (room.players.length < MIN_PLAYERS) return false;
  room.round = 0;
  room.used.clear();
  for (const p of room.players) {
    p.score = 0;
    p.lives = LIVES;
  }
  startChatRound(room);
  return true;
}

function takeChatPrompt(room) {
  let pool = CHAT_PROMPTS.filter((t) => !room.used.has(t));
  if (!pool.length) {
    room.used.clear();
    pool = CHAT_PROMPTS;
  }
  const t = pool[crypto.randomInt(pool.length)];
  room.used.add(t);
  return t;
}

function startChatRound(room) {
  room.round++;
  room.cprompt = takeChatPrompt(room);
  room.answers = {};
  room.cvotes = {};
  room.opts = [];
  room.cresult = null;
  setPhase(room, 'c_answer', T.cAnswer, () => endChatAnswer(room));
}

function checkChatAnswers(room) {
  if (room.phase !== 'c_answer') return;
  const waiting = aliveP(room).some((p) => p.connected && room.answers[p.id] === undefined);
  if (!waiting) endChatAnswer(room);
}

function endChatAnswer(room) {
  room.opts = shuffle(Object.keys(room.answers));
  if (room.opts.length < 2) return chatResolve(room);
  room.cvotes = {};
  setPhase(room, 'c_vote', T.cVote, () => chatResolve(room));
  checkChatVotes(room);
}

// варианты, доступные для голосования конкретному игроку (кроме его собственного ответа)
function chatVoteOptions(room, pid) {
  return room.opts.map((id, k) => ({ id, k })).filter((o) => o.id !== pid);
}

function checkChatVotes(room) {
  if (room.phase !== 'c_vote') return;
  const waiting = room.players.some(
    (p) => p.connected && room.cvotes[p.id] === undefined && chatVoteOptions(room, p.id).length
  );
  if (!waiting) chatResolve(room);
}

function chatResolve(room) {
  const counts = {};
  for (const id of Object.keys(room.answers)) counts[id] = 0;
  for (const id of Object.values(room.cvotes)) if (counts[id] !== undefined) counts[id]++;
  const alive = aliveP(room);
  const answered = alive.filter((p) => room.answers[p.id] !== undefined);
  const silent = alive.filter((p) => room.answers[p.id] === undefined);
  const losers = new Set(silent.map((p) => p.id));
  if (answered.length >= 2) {
    const vals = answered.map((p) => counts[p.id]);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    if (min !== max) for (const p of answered) if (counts[p.id] === min) losers.add(p.id);
  }
  for (const p of alive) {
    if (losers.has(p.id)) p.lives--;
    if (counts[p.id] !== undefined) p.score += counts[p.id];
  }
  room.cresult = {
    prompt: room.cprompt,
    items: answered
      .map((p) => ({ pid: p.id, name: p.name, text: room.answers[p.id], votes: counts[p.id], lost: losers.has(p.id), lives: p.lives }))
      .sort((a, b) => b.votes - a.votes),
    silent: silent.map((p) => ({ pid: p.id, name: p.name, lives: p.lives })),
  };
  setPhase(room, 'c_reveal', T.cReveal, () => nextChat(room));
}

function nextChat(room) {
  if (aliveP(room).length <= 1 || room.round >= CHAT_ROUNDS) return setPhase(room, 'final', 0, null);
  startChatRound(room);
}

// ---------- представления ----------

// ---------- игра «Процентник» ----------
// Каждый раунд один игрок (ходит по очереди) двигает ползунок: сколько % людей...
// Остальные голосуют «больше» или «меньше». Игрок получает очки за точность (до 300),
// угадавшие направление — по 100.
function startPct(room) {
  room.players = room.players.filter((p) => p.connected);
  if (room.players.length < MIN_PLAYERS) return false;
  for (const p of room.players) p.score = 0;
  room.round = 0;
  const order = shuffle(room.players.map((p) => p.id));
  const total = Math.min(8, Math.max(room.players.length, 4));
  room.g = { qs: shuffle(PCT), order, total, cur: null, active: null, guess: null, votes: {}, res: null };
  pctRound(room);
  return true;
}

function pctRound(room) {
  const g = room.g;
  room.round++;
  const [text, real] = g.qs[room.round - 1];
  g.cur = { text, real };
  const live = g.order.filter((id) => room.players.some((p) => p.id === id && p.connected));
  g.active = live.length ? live[(room.round - 1) % live.length] : g.order[0];
  g.guess = null;
  g.votes = {};
  g.res = null;
  setPhase(room, 'g_guess', T.gGuess, () => {
    if (g.guess === null) g.guess = 50;
    pctVotePhase(room);
  });
}

function pctVotePhase(room) {
  setPhase(room, 'g_vote', T.gVote, () => pctResolve(room));
  pctCheckVotes(room);
}

function pctVoters(room) {
  return room.players.filter((p) => p.connected && p.id !== room.g.active);
}

function pctCheckVotes(room) {
  if (room.phase !== 'g_vote') return;
  if (pctVoters(room).every((p) => room.g.votes[p.id])) pctResolve(room);
}

function pctResolve(room) {
  const g = room.g;
  if (room.phase !== 'g_vote') return;
  const real = g.cur.real;
  const diff = Math.abs(g.guess - real);
  const ptsActive = Math.max(0, 300 - diff * 6);
  const act = room.players.find((p) => p.id === g.active);
  if (act) act.score += ptsActive;
  const dir = real > g.guess ? 'hi' : real < g.guess ? 'lo' : null;
  const right = [];
  for (const p of room.players) {
    if (p.id === g.active) continue;
    if (dir && g.votes[p.id] === dir) {
      p.score += 100;
      right.push(p.name);
    }
  }
  g.res = { real, guess: g.guess, diff, ptsActive, right, hi: Object.values(g.votes).filter((x) => x === 'hi').length, lo: Object.values(g.votes).filter((x) => x === 'lo').length };
  setPhase(room, 'g_reveal', T.gReveal, () => {
    if (room.round >= g.total) setPhase(room, 'final', 0, null);
    else pctRound(room);
  });
}

// ---------- игра «Самозванец» ----------
// Всем показывают вопрос «насколько ты...», ответ от 1 до 5. Один игрок вопроса не видит —
// он самозванец и выбирает наугад. Потом все видят ответы и голосуют, кто самозванец.
function startFake(room) {
  room.players = room.players.filter((p) => p.connected);
  if (room.players.length < MIN_PLAYERS) return false;
  for (const p of room.players) p.score = 0;
  room.round = 0;
  room.f = { qs: shuffle(FAKEQ), imps: [], imp: null, text: '', ans: {}, votes: {}, res: null };
  fakeRound(room);
  return true;
}

function fakeRound(room) {
  const f = room.f;
  room.round++;
  f.text = f.qs[room.round - 1];
  const cand = room.players.filter((p) => p.connected && !f.imps.includes(p.id));
  const pool = cand.length ? cand : room.players.filter((p) => p.connected);
  f.imp = pool[Math.floor(Math.random() * pool.length)].id;
  f.imps.push(f.imp);
  f.ans = {};
  f.votes = {};
  f.res = null;
  setPhase(room, 'f_answer', T.fAnswer, () => {
    for (const p of room.players) if (p.connected && !f.ans[p.id]) f.ans[p.id] = Math.ceil(Math.random() * 5);
    fakeVotePhase(room);
  });
}

function fakeCheckAnswers(room) {
  if (room.phase !== 'f_answer') return;
  if (room.players.filter((p) => p.connected).every((p) => room.f.ans[p.id])) fakeVotePhase(room);
}

function fakeVotePhase(room) {
  setPhase(room, 'f_vote', T.fVote, () => fakeResolve(room));
}

function fakeCheckVotes(room) {
  if (room.phase !== 'f_vote') return;
  if (room.players.filter((p) => p.connected).every((p) => room.f.votes[p.id])) fakeResolve(room);
}

function fakeResolve(room) {
  const f = room.f;
  if (room.phase !== 'f_vote') return;
  const tally = {};
  for (const v of Object.values(f.votes)) tally[v] = (tally[v] || 0) + 1;
  const max = Math.max(0, ...Object.values(tally));
  const top = Object.keys(tally).filter((k) => tally[k] === max);
  const caught = top.length === 1 && top[0] === f.imp;
  const right = [];
  for (const p of room.players) {
    if (p.id !== f.imp && f.votes[p.id] === f.imp) {
      p.score += 200;
      right.push(p.name);
    }
  }
  const imp = room.players.find((p) => p.id === f.imp);
  if (imp && !caught) imp.score += 400;
  f.res = { caught, right, tally };
  setPhase(room, 'f_reveal', T.fReveal, () => {
    if (room.round >= FAKE_ROUNDS) setPhase(room, 'final', 0, null);
    else fakeRound(room);
  });
}

function standings(room) {
  const lg = isLivesGame(room.game);
  return room.players
    .map((p, i) => ({ id: p.id, name: p.name, score: p.score, lives: lg ? p.lives : undefined, connected: p.connected, i }))
    .sort((a, b) => (lg ? b.lives - a.lives || b.score - a.score : b.score - a.score));
}

function nameOf(room, pid) {
  const p = room.players.find((x) => x.id === pid);
  return p ? p.name : '?';
}

function revealObj(room) {
  const p = room.prompts[room.idx];
  if (!p || !p.result) return null;
  const r = p.result;
  const missing = '(не успел ответить)';
  return {
    prompt: p.text,
    auto: p.auto,
    a: { name: nameOf(room, p.a.pid), pid: p.a.pid, text: p.a.text === null ? missing : p.a.text, votes: r.va, pts: r.ptsA, sweep: r.swA },
    b: { name: nameOf(room, p.b.pid), pid: p.b.pid, text: p.b.text === null ? missing : p.b.text, votes: r.vb, pts: r.ptsB, sweep: r.swB },
  };
}

function baseView(room) {
  return {
    t: 'state',
    code: room.code,
    phase: room.phase,
    game: room.game,
    games: GAMES,
    round: room.round,
    rounds: room.game === 'chat' ? CHAT_ROUNDS : room.game === 'quiz' ? QUIZ_ROUNDS : room.game === 'tees' ? 1 : room.game === 'pct' ? (room.g ? room.g.total : 0) : room.game === 'fake' ? FAKE_ROUNDS : ROUNDS,
    left: room.deadline ? Math.max(0, room.deadline - Date.now()) : null,
    dur: room.dur,
    min: MIN_PLAYERS,
    max: MAX_PLAYERS,
  };
}

function hostView(room) {
  const v = baseView(room);
  v.players = room.players.map((p, i) => ({
    id: p.id,
    name: p.name,
    score: p.score,
    connected: p.connected,
    i,
    lives: isLivesGame(room.game) && room.round ? p.lives : undefined,
    out: isLivesGame(room.game) && room.round ? p.lives <= 0 : undefined,
    done:
      room.phase === 'answering'
        ? pendingFor(room, p.id).length === 0
        : room.phase === 'c_answer'
          ? room.answers[p.id] !== undefined || p.lives <= 0
          : room.phase === 'q_answer'
            ? !!room.q.ans[p.id] || p.lives <= 0
            : room.phase === 'p_draw'
              ? !!room.t.draws[p.id]
              : room.phase === 'p_cap'
                ? !!room.t.caps[p.id]
                : undefined,
  }));
  if (room.phase === 'voting') {
    const p = room.prompts[room.idx];
    const vs = votersOf(room, p);
    v.duel = {
      n: room.idx + 1,
      total: room.prompts.length,
      prompt: p.text,
      a: p.a.text,
      b: p.b.text,
      voted: vs.filter((x) => p.votes[x.id]).length,
      needed: vs.length,
    };
  } else if (room.phase === 'reveal') {
    v.reveal = revealObj(room);
    v.duelN = room.idx + 1;
    v.duelTotal = room.prompts.length;
  } else if (room.phase === 'scores' || room.phase === 'final') {
    v.standings = standings(room);
  } else if (room.phase === 'c_answer') {
    v.cprompt = room.cprompt;
  } else if (room.phase === 'c_vote') {
    v.cprompt = room.cprompt;
    v.options = room.opts.map((id) => room.answers[id]);
    const need = room.players.filter((x) => x.connected && chatVoteOptions(room, x.id).length);
    v.voted = need.filter((x) => room.cvotes[x.id] !== undefined).length;
    v.needed = need.length;
  } else if (room.phase === 'c_reveal') {
    v.creveal = room.cresult;
  } else if (room.phase === 'q_answer' || room.phase === 'q_reveal') {
    const c = room.q.cur;
    const al = aliveP(room);
    v.q = { text: c.text, opts: c.opts, n: room.round, total: QUIZ_ROUNDS, answered: al.filter((p) => room.q.ans[p.id]).length, needed: al.length };
    if (room.phase === 'q_reveal') {
      v.q.correct = c.correct;
      v.q.lost = room.q.res.lost;
    }
  } else if (room.phase === 'p_draw' || room.phase === 'p_cap') {
    v.theme = room.t.theme;
  } else if (room.phase === 'p_vote' || room.phase === 'p_reveal') {
    v.theme = room.t.theme;
    const rev = room.phase === 'p_reveal';
    v.shirts = room.t.shirts.map((s, k) => ({
      k,
      img: s.img,
      cap: s.cap,
      col: s.col,
      votes: rev ? room.t.res[k].votes : undefined,
      pts: rev ? room.t.res[k].votes * 100 : undefined,
      by: rev ? nameOf(room, s.author) : undefined,
      capBy: rev ? nameOf(room, s.capBy) : undefined,
    }));
    if (!rev) {
      v.voted = room.players.filter((p) => room.t.votes[p.id] !== undefined).length;
      v.needed = room.players.filter((p) => teesEligible(room, p.id).length).length;
    }
  }
  if (room.phase === 'g_guess' || room.phase === 'g_vote' || room.phase === 'g_reveal') {
    const g = room.g;
    v.pg = { text: g.cur.text, active: nameOf(room, g.active), activeId: g.active, n: room.round, total: g.total };
    if (room.phase !== 'g_guess') v.pg.guess = g.guess;
    if (room.phase === 'g_vote') {
      v.pg.voted = pctVoters(room).filter((p) => g.votes[p.id]).length;
      v.pg.needed = pctVoters(room).length;
    }
    if (room.phase === 'g_reveal') v.pg.res = g.res;
    for (const pl of v.players) pl.done = room.phase === 'g_vote' ? pl.id === g.active || !!g.votes[pl.id] : undefined;
  }
  if (room.phase === 'f_answer' || room.phase === 'f_vote' || room.phase === 'f_reveal') {
    const f = room.f;
    v.fk = { n: room.round, total: FAKE_ROUNDS };
    if (room.phase !== 'f_answer') {
      v.fk.answers = room.players.map((p) => ({ id: p.id, name: p.name, k: f.ans[p.id] || 0 }));
      v.fk.text = room.phase === 'f_reveal' ? f.text : undefined;
    }
    if (room.phase === 'f_reveal') {
      v.fk.imp = nameOf(room, f.imp);
      v.fk.caught = f.res.caught;
      v.fk.right = f.res.right;
    } else v.fk.text = room.phase === 'f_answer' ? f.text : undefined;
    for (const pl of v.players) pl.done = room.phase === 'f_answer' ? !!f.ans[pl.id] : room.phase === 'f_vote' ? !!f.votes[pl.id] : undefined;
    if (room.phase === 'f_vote') v.fk.voted = Object.keys(f.votes).length;
  }
  return v;
}

function vipId(room) {
  const p = room.players.find((x) => x.connected);
  return p ? p.id : null;
}

function playerView(room, me) {
  const v = baseView(room);
  v.me = { id: me.id, name: me.name, score: me.score, lives: isLivesGame(room.game) && room.round ? me.lives : undefined };
  v.vip = vipId(room) === me.id;
  v.count = room.players.filter((p) => p.connected).length;
  v.names = room.players.map((p, i) => ({ name: p.name, connected: p.connected, i }));
  if (room.phase === 'answering') {
    const pend = pendingFor(room, me.id);
    v.pending = pend.length;
    v.ask = pend.length ? { id: pend[0].prompt.id, text: pend[0].prompt.text } : null;
  } else if (room.phase === 'voting') {
    const p = room.prompts[room.idx];
    const inDuel = p.a.pid === me.id || p.b.pid === me.id;
    v.inDuel = inDuel;
    v.prompt = p.text;
    if (!inDuel) {
      v.a = p.a.text;
      v.b = p.b.text;
      v.choice = p.votes[me.id] || null;
    }
  } else if (room.phase === 'reveal') {
    v.reveal = revealObj(room);
  } else if (room.phase === 'scores' || room.phase === 'final') {
    v.standings = standings(room);
    v.rank = standings(room).findIndex((x) => x.id === me.id) + 1;
  } else if (room.phase === 'c_answer') {
    v.cprompt = room.cprompt;
    v.out = me.lives <= 0;
    v.answered = room.answers[me.id] !== undefined;
  } else if (room.phase === 'c_vote') {
    v.cprompt = room.cprompt;
    v.options = chatVoteOptions(room, me.id).map((o) => ({ k: o.k, text: room.answers[o.id] }));
    v.voted = room.cvotes[me.id] !== undefined;
  } else if (room.phase === 'c_reveal') {
    const r = room.cresult;
    const it = r && r.items.find((x) => x.pid === me.id);
    const sl = r && r.silent.find((x) => x.pid === me.id);
    v.mine = it ? { votes: it.votes, lost: it.lost, lives: it.lives } : sl ? { silent: true, lost: true, lives: sl.lives } : null;
    v.out = !it && !sl;
  } else if (room.phase === 'q_answer') {
    const c = room.q.cur;
    v.q = { text: c.text, opts: c.opts, n: room.round, total: QUIZ_ROUNDS };
    v.out = me.lives <= 0;
    v.answered = !!room.q.ans[me.id];
  } else if (room.phase === 'q_reveal') {
    const c = room.q.cur;
    const a = room.q.ans[me.id];
    v.q = { text: c.text, correct: c.correct, n: room.round, total: QUIZ_ROUNDS };
    v.mine = { answered: !!a, ok: !!a && a.k === c.correct, pts: a && a.k === c.correct ? a.pts : 0, lost: room.q.res.lost.includes(me.name), lives: me.lives };
  } else if (room.phase === 'p_draw') {
    v.theme = room.t.theme;
    v.done = !!room.t.draws[me.id];
  } else if (room.phase === 'p_cap') {
    v.theme = room.t.theme;
    v.done = !!room.t.caps[me.id];
    v.target = room.t.draws[room.t.capOf[me.id]] || null;
  } else if (room.phase === 'p_vote') {
    v.theme = room.t.theme;
    v.voted = room.t.votes[me.id] !== undefined;
    v.shirts = room.t.shirts.map((s, k) => ({ k, img: s.img, cap: s.cap, col: s.col, mine: s.author === me.id || s.capBy === me.id }));
  } else if (room.phase === 'p_reveal') {
    let gain = 0;
    room.t.shirts.forEach((s, k) => {
      if (s.author === me.id || s.capBy === me.id) gain += room.t.res[k].votes * 100;
    });
    v.gain = gain;
  }
  if (room.phase === 'g_guess' || room.phase === 'g_vote' || room.phase === 'g_reveal') {
    const g = room.g;
    v.pg = { text: g.cur.text, active: nameOf(room, g.active), isActive: g.active === me.id, n: room.round, total: g.total };
    if (room.phase !== 'g_guess') v.pg.guess = g.guess;
    if (room.phase === 'g_vote') v.pg.voted = g.votes[me.id] || null;
    if (room.phase === 'g_reveal') {
      v.pg.res = g.res;
      v.pg.right = g.res.right.includes(me.name);
    }
  }
  if (room.phase === 'f_answer' || room.phase === 'f_vote' || room.phase === 'f_reveal') {
    const f = room.f;
    const isImp = f.imp === me.id;
    v.fk = { n: room.round, total: FAKE_ROUNDS, isImp };
    if (room.phase === 'f_answer') {
      v.fk.text = isImp ? null : f.text;
      v.fk.answered = !!f.ans[me.id];
    } else if (room.phase === 'f_vote') {
      v.fk.text = isImp ? null : f.text;
      v.fk.voted = f.votes[me.id] || null;
      v.fk.cands = room.players.filter((p) => p.id !== me.id).map((p) => ({ id: p.id, name: p.name, k: f.ans[p.id] || 0 }));
    } else {
      v.fk.text = f.text;
      v.fk.imp = nameOf(room, f.imp);
      v.fk.caught = f.res.caught;
      v.fk.right = f.res.right.includes(me.name);
    }
  }
  return v;
}

function broadcast(room) {
  room.touched = Date.now();
  if (room.hostWs) send(room.hostWs, hostView(room));
  for (const p of room.players) if (p.ws) send(p.ws, playerView(room, p));
}

// ---------- обработка сообщений ----------
function err(ws, msg, code) {
  send(ws, { t: 'err', msg, code });
}

function cleanName(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 14);
}

function handle(ws, text) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return;
  }
  if (!m || typeof m.t !== 'string') return;
  const room = ws.room;

  switch (m.t) {
    case 'host_create': {
      const r = createRoom(ws);
      ws.role = 'host';
      ws.room = r;
      send(ws, { t: 'room', code: r.code, hostToken: r.hostToken });
      broadcast(r);
      break;
    }
    case 'host_resume': {
      const r = rooms.get(String(m.code || '').toUpperCase());
      if (!r || r.hostToken !== m.hostToken) return err(ws, 'Комната не найдена', 'no_room');
      if (r.hostWs && r.hostWs !== ws) r.hostWs.socket.destroy();
      r.hostWs = ws;
      ws.role = 'host';
      ws.room = r;
      send(ws, { t: 'room', code: r.code, hostToken: r.hostToken });
      broadcast(r);
      break;
    }
    case 'join': {
      const r = rooms.get(String(m.code || '').toUpperCase().trim());
      if (!r) return err(ws, 'Комната с таким кодом не найдена', 'no_room');
      let p = m.token ? r.players.find((x) => x.token === m.token) : null;
      if (p) {
        if (p.ws && p.ws !== ws) {
          p.ws.pid = null;
          p.ws.socket.destroy();
        }
      } else {
        const name = cleanName(m.name);
        if (!name) return err(ws, 'Введи имя');
        if (r.phase !== 'lobby' && r.phase !== 'menu') return err(ws, 'Игра уже идёт, дождись следующей партии');
        if (r.players.length >= MAX_PLAYERS) return err(ws, 'Комната заполнена');
        if (r.players.some((x) => x.name.toLowerCase() === name.toLowerCase())) return err(ws, 'Такое имя уже занято');
        p = { id: rid(4), token: rid(8), name, score: 0, lives: LIVES, connected: true, ws: null };
        r.players.push(p);
      }
      p.ws = ws;
      p.connected = true;
      ws.role = 'player';
      ws.room = r;
      ws.pid = p.id;
      send(ws, { t: 'joined', code: r.code, token: p.token, name: p.name });
      broadcast(r);
      break;
    }
    case 'start': {
      if (!room || room.phase !== 'lobby') return;
      const isHost = ws.role === 'host';
      const isVip = ws.role === 'player' && vipId(room) === ws.pid;
      if (!isHost && !isVip) return;
      if (room.players.filter((p) => p.connected).length < MIN_PLAYERS) {
        return err(ws, 'Нужно минимум ' + MIN_PLAYERS + ' игрока');
      }
      if (room.game === 'chat') startChat(room);
      else if (room.game === 'quiz') startQuiz(room);
      else if (room.game === 'tees') startTees(room);
      else if (room.game === 'pct') startPct(room);
      else if (room.game === 'fake') startFake(room);
      else startGame(room);
      break;
    }
    case 'qanswer': {
      if (!room || ws.role !== 'player' || room.phase !== 'q_answer') return;
      const me = room.players.find((x) => x.id === ws.pid);
      if (!me || me.lives <= 0 || room.q.ans[me.id]) return;
      const k = +m.k;
      if (!Number.isInteger(k) || k < 0 || k > 3) return;
      const left = room.deadline && room.dur ? Math.max(0, Math.min(1, (room.deadline - Date.now()) / room.dur)) : 0;
      room.q.ans[me.id] = { k, pts: k === room.q.cur.correct ? 100 + Math.round(50 * left) : 0 };
      broadcast(room);
      checkQuizAnswers(room);
      break;
    }
    case 'tdraw': {
      if (!room || ws.role !== 'player' || room.phase !== 'p_draw' || room.t.draws[ws.pid]) return;
      const img = String(m.img || '');
      room.t.draws[ws.pid] = PNG_RE.test(img) && img.length < 400000 ? img : PLACEHOLDER_IMG;
      broadcast(room);
      teesCheckDraw(room);
      break;
    }
    case 'tcap': {
      if (!room || ws.role !== 'player' || room.phase !== 'p_cap' || room.t.caps[ws.pid]) return;
      const txt = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 90);
      if (!txt) return;
      room.t.caps[ws.pid] = txt;
      broadcast(room);
      teesCheckCap(room);
      break;
    }
    case 'tvote': {
      if (!room || ws.role !== 'player' || room.phase !== 'p_vote' || room.t.votes[ws.pid] !== undefined) return;
      const k = +m.k;
      if (!teesEligible(room, ws.pid).some((o) => o.k === k)) return;
      room.t.votes[ws.pid] = k;
      broadcast(room);
      teesCheckVotes(room);
      break;
    }
    case 'gguess': {
      if (!room || ws.role !== 'player' || room.phase !== 'g_guess' || room.g.active !== ws.pid) return;
      const v = Math.round(+m.v);
      if (!Number.isFinite(v) || v < 0 || v > 100) return;
      room.g.guess = v;
      pctVotePhase(room);
      break;
    }
    case 'gvote': {
      if (!room || ws.role !== 'player' || room.phase !== 'g_vote' || room.g.active === ws.pid || room.g.votes[ws.pid]) return;
      if (m.k !== 'hi' && m.k !== 'lo') return;
      room.g.votes[ws.pid] = m.k;
      broadcast(room);
      pctCheckVotes(room);
      break;
    }
    case 'fanswer': {
      if (!room || ws.role !== 'player' || room.phase !== 'f_answer' || room.f.ans[ws.pid]) return;
      const k = +m.k;
      if (!Number.isInteger(k) || k < 1 || k > 5) return;
      room.f.ans[ws.pid] = k;
      broadcast(room);
      fakeCheckAnswers(room);
      break;
    }
    case 'fvote': {
      if (!room || ws.role !== 'player' || room.phase !== 'f_vote' || room.f.votes[ws.pid]) return;
      const id = String(m.id || '');
      if (id === ws.pid || !room.players.some((p) => p.id === id)) return;
      room.f.votes[ws.pid] = id;
      broadcast(room);
      fakeCheckVotes(room);
      break;
    }
    case 'pick': {
      if (!room || ws.role !== 'host' || room.phase !== 'menu') return;
      const g = GAMES.find((x) => x.id === m.game && x.ready);
      if (!g) return;
      room.game = g.id;
      setPhase(room, 'lobby', 0, null);
      break;
    }
    case 'canswer': {
      if (!room || ws.role !== 'player' || room.phase !== 'c_answer') return;
      const me = room.players.find((x) => x.id === ws.pid);
      if (!me || me.lives <= 0 || room.answers[me.id] !== undefined) return;
      const txt = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 90);
      if (!txt) return;
      room.answers[me.id] = txt;
      broadcast(room);
      checkChatAnswers(room);
      break;
    }
    case 'cvote': {
      if (!room || ws.role !== 'player' || room.phase !== 'c_vote') return;
      const target = room.opts[m.k];
      if (!target || target === ws.pid) return;
      room.cvotes[ws.pid] = target;
      broadcast(room);
      checkChatVotes(room);
      break;
    }
    case 'answer': {
      if (!room || ws.role !== 'player' || room.phase !== 'answering') return;
      const txt = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 90);
      if (!txt) return;
      const p = room.prompts.find((x) => x.id === m.id);
      if (!p) return;
      const slot = p.a.pid === ws.pid && p.a.text === null ? 'a' : p.b.pid === ws.pid && p.b.text === null ? 'b' : null;
      if (!slot) return;
      p[slot].text = txt;
      broadcast(room);
      checkAnswersDone(room);
      break;
    }
    case 'vote': {
      if (!room || ws.role !== 'player' || room.phase !== 'voting') return;
      const p = room.prompts[room.idx];
      if (p.a.pid === ws.pid || p.b.pid === ws.pid) return;
      if (m.choice !== 'a' && m.choice !== 'b') return;
      p.votes[ws.pid] = m.choice;
      broadcast(room);
      checkVotesDone(room);
      break;
    }
    case 'skip': {
      if (!room || ws.role !== 'host' || !room.next) return;
      const fn = room.next;
      clearTimeout(room.timer);
      fn();
      break;
    }
    case 'again':
    case 'menu': {
      if (!room || ws.role !== 'host') return;
      if (room.phase !== 'final' && room.phase !== 'lobby') return;
      toMenu(room);
      break;
    }
  }
}

function onClose(ws) {
  const room = ws.room;
  if (!room) return;
  if (ws.role === 'host' && room.hostWs === ws) {
    room.hostWs = null;
  } else if (ws.role === 'player') {
    const p = room.players.find((x) => x.id === ws.pid);
    if (p && p.ws === ws) {
      p.ws = null;
      p.connected = false;
      if (room.phase === 'lobby' || room.phase === 'menu') room.players = room.players.filter((x) => x !== p);
      broadcast(room);
      checkAnswersDone(room);
      checkVotesDone(room);
      checkChatAnswers(room);
      checkChatVotes(room);
      if (room.q) checkQuizAnswers(room);
      if (room.g) pctCheckVotes(room);
      if (room.f) {
        fakeCheckAnswers(room);
        fakeCheckVotes(room);
      }
      if (room.t) {
        teesCheckDraw(room);
        teesCheckCap(room);
        teesCheckVotes(room);
      }
    }
  }
}

// чистим старые комнаты
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    if (now - r.touched > 3 * 3600 * 1000) {
      clearTimeout(r.timer);
      rooms.delete(code);
    }
  }
}, 600000).unref();

server.listen(PORT, '0.0.0.0', () => {
  console.log('SCAMBOX запущен!');
  console.log('  Экран ведущего (ПК):  http://localhost:' + PORT + '/host');
  for (const ip of lanIPs()) console.log('  Игроки с телефонов:   http://' + ip + ':' + PORT + '/');
  console.log('Телефоны и ПК должны быть в одной Wi-Fi сети.');
});

module.exports = { server };

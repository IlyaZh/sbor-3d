/**
 * Bilingual RU / EN localization dictionary, 3D map label translator, and Cyrillic -> Latin address transliterator.
 */

export const UI_STRINGS = {
  ru: {
    pageTitle: 'Сосновый Бор — 3D-карта (OSM → WebGL)',
    cityTitle: 'Сосновый Бор',
    subtitleDefault: 'OSM + DEM → Three.js',
    loadingInitial: 'Загрузка геометрии Соснового Бора...',
    loadingBuild: 'Построение Соснового Бора, транспорта и атмосферы...',
    loadingErrorPrefix: 'Ошибка',
    loadingErrorHint: 'Запустите python3 fetch_osm.py',
    flyPrompt: 'Кликните по экрану для управления мышью • <strong>Esc</strong> — освободить курсор',
    menuBtn: 'Меню',
    openMenuAria: 'Открыть меню',
    collapseMenuTitle: 'Свернуть меню',
    closeAria: 'Закрыть',
    mapBtn: 'Карта',
    toggleMapAria: 'Показать или скрыть карту',
    minimapTitle: 'Кликните по карте для перелёта',
    minimapLabel: 'Карта • тап для перелёта',
    modeFly: 'Полёт',
    modeOrbit: 'Обзор',
    switchToOrbit: 'Режим: Обзор (Tab)',
    switchToFly: 'Режим: Полёт (Tab)',
    autoTour: 'Авто-тур',
    stopTour: 'Стоп тур',
    searchPlaceholder: 'Поиск: Героев 29, Солнечная 19...',
    searchEmpty: 'Ничего не найдено',
    altitudeLabel: 'Высота',
    unitMeter: 'м',
    timeAndSeason: 'Время и сезон',
    timeGroupAria: 'Время суток',
    seasonGroupAria: 'Сезон и погода',
    time: { day: 'День', sunset: 'Закат', night: 'Ночь' },
    season: { summer: 'Лето', winter: 'Зима', snow: 'Снег' },
    qualityLabel: 'Качество',
    qualityGroupAria: 'Качество графики',
    qualityAutoPrefix: 'Авто →',
    qualityTiers: { low: 'Низкое', medium: 'Среднее', high: 'Высокое' },
    qualityPills: { auto: 'Авто', high: 'Макс', medium: 'Сред', low: 'Мин' },
    toggles: { shadows: 'Тени', edges: 'Контуры', labels: 'Метки' },
    helpFly: `
      <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> — полёт, <kbd>Shift</kbd> — ×3</div>
      <div><kbd>Space</kbd>/<kbd>E</kbd> — вверх, <kbd>Ctrl</kbd>/<kbd>Q</kbd> — вниз</div>
      <div><kbd>Tab</kbd> — смена режима камеры</div>
    `,
    helpOrbitDesktop: `
      <div><kbd>ЛКМ</kbd> — вращение / клик по дому</div>
      <div><kbd>ПКМ</kbd> — панорама, <kbd>Колесо</kbd> — зум</div>
    `,
    helpOrbitTouch: `
      <div><strong>1 палец</strong> — вращение / тап по дому</div>
      <div><strong>2 пальца</strong> — зум и сдвиг над городом</div>
    `,
    helpFlyTouch: `
      <div><strong>Джойстик</strong> — полёт (до края — ×3)</div>
      <div><strong>Экран</strong> — взгляд, <strong>▲/▼</strong> — высота</div>
    `,
    helpBtnAria: 'Справка по управлению',
    helpModalTitle: 'Как управлять и летать',
      helpModalHtmlTouch: `
      <div class="help-block">
        <div class="help-block-title">1. Режим «Обзор» (жесты двумя пальцами)</div>
        <ul class="help-list">
          <li><strong>1 палец</strong> — крутить камеру вокруг точки</li>
          <li><strong>2 пальца (щипок)</strong> — приблизить или отдалить</li>
          <li><strong>2 пальца (двигать вместе)</strong> — перемещаться над городом в любую сторону</li>
          <li><strong>Короткий тап по зданию</strong> — адрес и высота дома</li>
        </ul>
      </div>
      <div class="help-block">
        <div class="help-block-title">2. Свободный «Полёт» (с джойстиком)</div>
        <ul class="help-list">
          <li><strong>Левый джойстик</strong> — лететь вперёд, назад и вбок (до упора — ускорение ×3)</li>
          <li><strong>Правый палец по экрану</strong> — поворачивать взгляд на 360°</li>
          <li><strong>Кнопки ▲ и ▼</strong> — подниматься вверх и спускаться ниже</li>
        </ul>
      </div>
      <div class="help-block">
        <div class="help-block-title">3. Быстрые перелёты</div>
        <ul class="help-list">
          <li><strong>«Карта»</strong> — тапните в любую точку миникарты для перелёта</li>
          <li><strong>«Меню»</strong> — поиск любого адреса и знаковые места</li>
          <li><strong>«Авто-тур»</strong> — автоматический кино-облёт города</li>
        </ul>
      </div>
    `,
    helpModalHtmlDesktop: `
      <div class="help-block">
        <div class="help-block-title">1. Свободный «Полёт» (клавиатура + мышь)</div>
        <ul class="help-list">
          <li><strong>Клик по экрану</strong> — захват мыши для обзора (<kbd>Esc</kbd> — освободить)</li>
          <li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> или стрелки — полёт, <kbd>Shift</kbd> — ускорение ×3</li>
          <li><kbd>Space</kbd> / <kbd>E</kbd> — вверх, <kbd>Ctrl</kbd> / <kbd>Q</kbd> — вниз</li>
        </ul>
      </div>
      <div class="help-block">
        <div class="help-block-title">2. Режим «Обзор» (<kbd>Tab</kbd>)</div>
        <ul class="help-list">
          <li><strong>Левая кнопка мыши</strong> — вращение / клик по дому (адрес и высота)</li>
          <li><strong>Правая кнопка мыши</strong> — перемещение над картой, <strong>колесо</strong> — зум</li>
        </ul>
      </div>
      <div class="help-block">
        <div class="help-block-title">3. Быстрые перелёты</div>
        <ul class="help-list">
          <li>Клик в любую точку <strong>миникарты</strong> справа внизу, поиск адреса или <strong>Авто-тур</strong></li>
        </ul>
      </div>
    `,
    helpStartFlyBtn: 'Включить свободный полёт (джойстик)',
    helpBackOrbitBtn: 'Вернуться в режим «Обзор»',
    helpCloseBtn: 'Понятно',
    touchExitFly: 'Обзор',
    touchUpAria: 'Вверх',
    touchDownAria: 'Вниз',
    presets: {
      center: 'Центр',
      geroev: 'Героев 29/74',
      mom_archie: 'Мама и Арчи ❤️',
      andersengrad: 'Андерсенград',
      kotlovan: 'Белые пески',
      cathedral: 'Собор',
      meria: 'Мэрия',
      skk: 'СКК Энергетик',
      civic: 'ДК Строитель',
      kalishche: 'Калище',
      bridge: 'Мост на пляж',
      lighthouse: 'Маяк',
      goi: 'Мыс ГОИ / Башня',
      mig_goi: 'МиГ на трассе ГОИ',
      lenta: 'Гипер Лента',
      laes: 'ЛАЭС',
    },
    statsFormat: (b, r, t) => `${b} зданий • ${r} дорог • ${t} сосен`,
    infoDefaultTitle: 'Здание',
    infoAddress: 'Адрес',
    infoType: 'Тип',
    infoHeight: (h, fl) => `Высота: ~${h} м (~${fl} эт.)`,
    infoDistance: (d) => `До камеры: ${d} м`,
    buildingTypes: {
      apartments: 'Многоквартирный дом',
      house: 'Частный дом',
      detached: 'Коттедж',
      retail: 'Торговое здание',
      commercial: 'Коммерческое здание',
      store: 'Гипермаркет / магазин',
      supermarket: 'Супермаркет',
      office: 'Офисное здание',
      public: 'Общественное здание',
      school: 'Школа',
      kindergarten: 'Детский сад',
      church: 'Храм',
      cathedral: 'Собор',
      industrial: 'Промышленный корпус',
      warehouse: 'Склад',
      garages: 'Гаражи',
      garage: 'Гараж',
      train_station: 'Ж/д вокзал',
      yes: 'Здание',
    },
  },
  en: {
    pageTitle: 'Sosnovy Bor — 3D City Map (OSM → WebGL)',
    cityTitle: 'Sosnovy Bor',
    subtitleDefault: 'OSM + DEM → Three.js',
    loadingInitial: 'Loading Sosnovy Bor 3D geometry...',
    loadingBuild: 'Building Sosnovy Bor, transit & atmosphere...',
    loadingErrorPrefix: 'Error',
    loadingErrorHint: 'Run python3 fetch_osm.py',
    flyPrompt: 'Click screen for mouse look • <strong>Esc</strong> — release cursor',
    menuBtn: 'Menu',
    openMenuAria: 'Open menu',
    collapseMenuTitle: 'Collapse menu',
    closeAria: 'Close',
    mapBtn: 'Map',
    toggleMapAria: 'Show or hide minimap',
    minimapTitle: 'Click map to fly there',
    minimapLabel: 'Map • tap to fly',
    modeFly: 'Fly',
    modeOrbit: 'Orbit',
    switchToOrbit: 'Mode: Orbit (Tab)',
    switchToFly: 'Mode: Fly (Tab)',
    autoTour: 'Auto-Tour',
    stopTour: 'Stop Tour',
    searchPlaceholder: 'Search: Geroev 29, Andersengrad...',
    searchEmpty: 'No results found',
    altitudeLabel: 'Altitude',
    unitMeter: 'm',
    timeAndSeason: 'Time & Season',
    timeGroupAria: 'Time of day',
    seasonGroupAria: 'Season & weather',
    time: { day: 'Day', sunset: 'Sunset', night: 'Night' },
    season: { summer: 'Summer', winter: 'Winter', snow: 'Snow' },
    qualityLabel: 'Quality',
    qualityGroupAria: 'Graphics quality',
    qualityAutoPrefix: 'Auto →',
    qualityTiers: { low: 'Low', medium: 'Medium', high: 'High' },
    qualityPills: { auto: 'Auto', high: 'High', medium: 'Med', low: 'Low' },
    toggles: { shadows: 'Shadows', edges: 'Edges', labels: 'Labels' },
    helpFly: `
      <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> — fly, <kbd>Shift</kbd> — ×3</div>
      <div><kbd>Space</kbd>/<kbd>E</kbd> — up, <kbd>Ctrl</kbd>/<kbd>Q</kbd> — down</div>
      <div><kbd>Tab</kbd> — switch camera mode</div>
    `,
    helpOrbitDesktop: `
      <div><kbd>LMB</kbd> — rotate / click building</div>
      <div><kbd>RMB</kbd> — pan, <kbd>Wheel</kbd> — zoom</div>
    `,
    helpOrbitTouch: `
      <div><strong>1 finger</strong> — rotate / tap building</div>
      <div><strong>2 fingers</strong> — zoom & pan across city</div>
    `,
    helpFlyTouch: `
      <div><strong>Joystick</strong> — fly (outer rim — ×3)</div>
      <div><strong>Drag screen</strong> — look, <strong>▲/▼</strong> — altitude</div>
    `,
    helpBtnAria: 'Controls & flight help',
    helpModalTitle: 'How to Navigate & Fly',
    helpModalHtmlTouch: `
      <div class="help-block">
        <div class="help-block-title">1. Orbit Mode (two-finger gestures)</div>
        <ul class="help-list">
          <li><strong>1 finger drag</strong> — orbit around current point</li>
          <li><strong>2 fingers pinch</strong> — zoom in or out</li>
          <li><strong>2 fingers drag together</strong> — pan / glide across the city</li>
          <li><strong>Quick tap on a building</strong> — view address & height</li>
        </ul>
      </div>
      <div class="help-block">
        <div class="help-block-title">2. Free Fly Mode (virtual joystick)</div>
        <ul class="help-list">
          <li><strong>Left joystick</strong> — fly forward, back & strafe (push to edge for ×3 boost)</li>
          <li><strong>Drag screen</strong> — look around 360° while flying</li>
          <li><strong>▲ and ▼ buttons</strong> — climb up or descend</li>
        </ul>
      </div>
      <div class="help-block">
        <div class="help-block-title">3. Instant Flights</div>
        <ul class="help-list">
          <li><strong>"Map"</strong> — tap anywhere on the minimap to fly right there</li>
          <li><strong>"Menu"</strong> — search any address or pick top landmarks</li>
          <li><strong>"Auto-Tour"</strong> — guided cinematic flight across Sosnovy Bor</li>
        </ul>
      </div>
    `,
    helpModalHtmlDesktop: `
      <div class="help-block">
        <div class="help-block-title">1. Free Fly Mode (keyboard + mouse)</div>
        <ul class="help-list">
          <li><strong>Click screen</strong> — lock mouse to look around (<kbd>Esc</kbd> to release)</li>
          <li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrows — fly, <kbd>Shift</kbd> — ×3 speed boost</li>
          <li><kbd>Space</kbd> / <kbd>E</kbd> — climb up, <kbd>Ctrl</kbd> / <kbd>Q</kbd> — descend</li>
        </ul>
      </div>
      <div class="help-block">
        <div class="help-block-title">2. Orbit Mode (<kbd>Tab</kbd>)</div>
        <ul class="help-list">
          <li><strong>Left mouse drag</strong> — rotate / click any building to inspect</li>
          <li><strong>Right mouse drag</strong> — pan across map, <strong>scroll wheel</strong> — zoom</li>
        </ul>
      </div>
      <div class="help-block">
        <div class="help-block-title">3. Instant Flights</div>
        <ul class="help-list">
          <li>Click anywhere on the bottom-right <strong>minimap</strong>, search an address, or start <strong>Auto-Tour</strong></li>
        </ul>
      </div>
    `,
    helpStartFlyBtn: 'Enable Free Fly (Joystick)',
    helpBackOrbitBtn: 'Switch back to Orbit Mode',
    helpCloseBtn: 'Got it',
    touchExitFly: 'Orbit',
    touchUpAria: 'Climb up',
    touchDownAria: 'Descend',
    presets: {
      center: 'Center',
      geroev: 'Geroev 29/74',
      mom_archie: 'Mom & Archie ❤️',
      andersengrad: 'Andersengrad',
      kotlovan: 'White Sands',
      cathedral: 'Cathedral',
      meria: 'City Hall',
      skk: 'SKK Energetik',
      civic: 'DK Stroitel',
      kalishche: 'Kalishche Stn',
      bridge: 'Beach Bridge',
      lighthouse: 'Lighthouse',
      goi: 'GOI Cape / Tower',
      mig_goi: 'MiG on GOI Track',
      lenta: 'Hyper Lenta',
      laes: 'LAES NPP',
    },
    statsFormat: (b, r, t) => `${b} buildings • ${r} roads • ${t} pines`,
    infoDefaultTitle: 'Building',
    infoAddress: 'Address',
    infoType: 'Type',
    infoHeight: (h, fl) => `Height: ~${h} m (~${fl} fl.)`,
    infoDistance: (d) => `Distance: ${d} m`,
    buildingTypes: {
      apartments: 'Apartment Building',
      house: 'Private House',
      detached: 'Detached House',
      retail: 'Retail Building',
      commercial: 'Commercial Building',
      store: 'Hypermarket / Store',
      supermarket: 'Supermarket',
      office: 'Office Building',
      public: 'Public Building',
      school: 'School',
      kindergarten: 'Kindergarten',
      church: 'Church',
      cathedral: 'Cathedral',
      industrial: 'Industrial Facility',
      warehouse: 'Warehouse',
      garages: 'Garages',
      garage: 'Garage',
      train_station: 'Railway Station',
      yes: 'Building',
    },
  },
};

const EXACT_LABEL_EN = {
  'Андерсенград': 'Andersengrad',
  'Белые пески (Котлован)': 'White Sands Park (Crater)',
  'Маяк на пирсе': 'Pier Lighthouse',
  'ЛАЭС': 'Leningrad NPP (LAES)',
  'Финский залив': 'Gulf of Finland',
  'р. Коваши': 'Kovashi River',
  'Устинский мыс (ГОИ)': 'Ustinsky Cape (GOI)',
  'Башня ГОИ «Вертикаль»': 'GOI "Vertikal" Tower',
  'стенд "Вертикаль"': 'BUS "Vertikal" Test Tower',
  'МиГ на оптической трассе': 'MiG on GOI Optical Track',
  'Гипер Лента': 'Lenta Hypermarket',
  'Подвесной мост (пляж)': 'Beach Suspension Bridge',
  'Мэрия': 'City Hall',
  'СКК «Энергетик»': 'Energetik Sports Complex',
  'ДК «Строитель»': 'Stroitel Palace of Culture',
  'ТРЦ «Галактика»': 'Galaktika Mall',
  'Фонтан у ДК «Строитель»': 'DK Stroitel Fountain',
  'ТК «Пирамида»': 'Piramida Shopping Center',
  'ст. Калище': 'Kalishche Station',
  'ст. 80 км': '80 km Halt',
  'Липово': 'Lipovo',
  'Собор иконы Божией Матери «Неопалимая Купина»': 'Burning Bush Cathedral',
  'Храм Великомученика Пантелеймона': 'St. Panteleimon Church',
  'Храм святого праведного Лазаря': 'St. Lazarus Church',
  'пр. Героев, 29': '29 Geroev Ave',
  'пр. Героев, 31': '31 Geroev Ave',
  'пр. Героев, 74': '74 Geroev Ave',
  'Мама и Арчи ❤️': 'Mom & Archie ❤️',
  'ЖК «Заречье»': 'Zarechye Residential Complex',
  'Городской суд и прокуратура': "City Court & Prosecutor's Office",
  'Советская улица': 'Sovetskaya St',
  'Ленинградская улица': 'Leningradskaya St',
  'Копорское шоссе': 'Koporskoye Hwy',
  'проспект Героев': 'Geroev Ave',
  'проспект Александра Невского': 'Alexander Nevsky Ave',
  'Загородная улица': 'Zagorodnaya St',
  'Солнечная улица': 'Solnechnaya St',
  'Молодёжная улица': 'Molodyozhnaya St',
  'Комсомольская улица': 'Komsomolskaya St',
  'Парковая улица': 'Parkovaya St',
  'улица Красных Фортов': 'Krasnykh Fortov St',
  'улица 50 лет Октября': '50 Let Oktyabrya St',
  'улица Космонавтов': 'Kosmonavtov St',
  'Пионерская улица': 'Pionerskaya St',
  'аллея Ветеранов': 'alleya Veteranov',
  'улица Академика Александрова': 'Akademika Aleksandrova St',
};

const CYR_MAP = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function transliterateRu(str) {
  if (!str) return '';
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const low = ch.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(CYR_MAP, low)) {
      const tr = CYR_MAP[low];
      if (!tr) continue;
      out += ch !== low ? tr[0].toUpperCase() + tr.slice(1) : tr;
    } else {
      out += ch;
    }
  }
  return out;
}

export function translateStreetEn(streetRu) {
  if (!streetRu) return '';
  if (EXACT_LABEL_EN[streetRu]) return EXACT_LABEL_EN[streetRu];

  let s = streetRu.trim();
  let suffix = '';
  const rules = [
    [/^улица\s+(.+)$/i, '$1', ' St'],
    [/^(.+?)\s+улица$/i, '$1', ' St'],
    [/^проспект\s+(.+)$/i, '$1', ' Ave'],
    [/^(.+?)\s+проспект$/i, '$1', ' Ave'],
    [/^шоссе\s+(.+)$/i, '$1', ' Hwy'],
    [/^(.+?)\s+шоссе$/i, '$1', ' Hwy'],
    [/^переулок\s+(.+)$/i, '$1', ' Ln'],
    [/^(.+?)\s+переулок$/i, '$1', ' Ln'],
    [/^аллея\s+(.+)$/i, '$1', ' Alley'],
    [/^(.+?)\s+аллея$/i, '$1', ' Alley'],
    [/^бульвар\s+(.+)$/i, '$1', ' Blvd'],
    [/^проезд\s+(.+)$/i, '$1', ' Dr'],
  ];
  for (const [re, rep, suf] of rules) {
    if (re.test(s)) {
      s = s.replace(re, rep);
      suffix = suf;
      break;
    }
  }
  return transliterateRu(s) + suffix;
}

export function translateLabelEn(textRu) {
  if (!textRu) return '';
  if (EXACT_LABEL_EN[textRu]) return EXACT_LABEL_EN[textRu];
  return translateStreetEn(textRu);
}

export function detectInitialLang() {
  try {
    const urlLang = new URLSearchParams(window.location.search).get('lang');
    if (urlLang === 'en' || urlLang === 'ru') return urlLang;
    const saved = window.localStorage.getItem('sbor_lang');
    if (saved === 'en' || saved === 'ru') return saved;
  } catch {
    // ignore storage errors
  }
  return 'ru';
}

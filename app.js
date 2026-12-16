/* Витрина Tea Expansion. Каталог, корзина, оформление заказа. */

const TYPE_MAP = {
  "Шу Пуэр": "Пуэр",
  "Шен Пуэр": "Пуэр",
  "Тегуаньинь": "Улун",
  "Да Хун Пао": "Улун",
  "Гуандунские улуны": "Улун",
  "Юньнаньские улуны": "Улун",
  "Тайваньские улуны": "Улун",
};

const ERROR_TEXT = {
  имя: "Как к вам обращаться? Минимум две буквы.",
  телефон: "Проверьте телефон: нужен российский номер, например +7 912 345-67-89.",
  телефон_пример: "Похоже, это номер для примера. Укажите настоящий телефон — по нему свяжемся по заказу.",
  адрес: "Напишите город и пункт выдачи — минимум 8 символов.",
  доставка: "Выберите способ доставки.",
  согласие: "Нужно согласие на обработку данных.",
  корзина: "Корзина пуста. Добавьте чай.",
};

const CART_KEY = "tea_cart_v1";
const LAST_ORDER_KEY = "tea_last_order_v1";
const UTM_KEY = "tea_utm_v1";
const START_IDS = ["s01", "s02", "s03", "s04", "s05", "s06"];
/* Наценки за навеску приходят из каталога — владелец правит их в панели. */
const DEFAULT_PRICING = {
  cake: [[25, 1.75], [50, 1.6], [100, 1.45], [200, 1.2]],
  loose: [[25, 1.45], [50, 1.25], [100, 1.0], [200, 0.95]],
};
let PRICING = DEFAULT_PRICING;
const customItems = {};
const el = (id) => document.getElementById(id);
const uniq = (list) => [...new Set(list)];

/* На GitHub Pages нет своих функций: заказы, оплату и отзывы принимает Worker. */
const API_BASE = location.hostname.endsWith(".github.io")
  ? "https://shop.tea-expansion.workers.dev"
  : "";
function apiUrl(path) {
  return API_BASE ? API_BASE + path : path;
}

/* --- навески: те же коэффициенты, что в боте --- */

function isCake(item) {
  return Number(item.weight_g) >= 300 && Boolean(item.price_rub);
}

/* Список [граммы, коэффициент] для «блина» или «россыпи». */
function stepRows(kind) {
  const source = (PRICING && PRICING[kind]) || DEFAULT_PRICING[kind] || [];
  const rows = [];
  for (const row of source) {
    const grams = Number(Array.isArray(row) ? row[0] : row && row.grams);
    const factor = Number(Array.isArray(row) ? row[1] : row && row.factor);
    if (grams > 0 && factor > 0) rows.push([grams, factor]);
  }
  return rows.sort((a, b) => a[0] - b[0]);
}

function stepFactor(kind, grams) {
  const row = stepRows(kind).find((pair) => pair[0] === grams);
  return row ? row[1] : 1;
}

/* price_unit = "г": цена записана за грамм, а не за пачку. */
function priceIsPerGram(item) {
  return Boolean(item) && item.price_unit === "г";
}

function basePrice(item) {
  const price = Number(item && item.price_rub) || 0;
  if (!price) return 0;
  if (!priceIsPerGram(item)) return price;
  const weight = Number(item.weight_g) || 0;
  return weight ? Math.round(price * weight) : price;
}

function priceText(item) {
  if (soldByGram(item)) {
    const hundred = Math.round((Number(item.price_rub) || 0) * 100);
    return `${money(hundred)} / 100 г`;
  }
  const total = basePrice(item);
  if (!total) return "цена не указана";
  return priceIsPerGram(item) ? `${money(total)} · ${money(item.price_rub)}/г` : money(total);
}

/* Россыпной чай: цена за грамм, веса пачки нет — продаём навесками. */
function soldByGram(item) {
  return priceIsPerGram(item) && !(Number(item && item.weight_g) > 0);
}

function perGram(item) {
  const weight = Number(item.weight_g) || 0;
  const price = Number(item.price_rub) || 0;
  if (!price) return 0;
  if (priceIsPerGram(item)) return price;
  if (!weight) return 0;
  return price / weight;
}

function gramPrice(price, grams, factor) {
  return Math.max(50, Math.round((price * grams * factor) / 10) * 10);
}

function shortName(name) {
  return String(name || "").replace(/[,·]\s*\d+\s*г\s*$/i, "").trim();
}

function portionItem(source, grams) {
  const weight = Number(source.weight_g) || 0;
  const full = grams === weight;
  if (full && !priceIsPerGram(source)) return source;
  const base = perGram(source);
  const factor = stepFactor(isCake(source) ? "cake" : "loose", grams);
  return {
    ...source,
    id: full ? source.id : `${source.id}@${grams}`,
    name: full ? shortName(source.name) : `${shortName(source.name)} · ${grams} г`,
    weight_g: grams,
    price_rub: full ? basePrice(source) : gramPrice(base, grams, factor),
    note: full ? source.note : `Фасовка ${grams} г.`,
  };
}

function weightOptions(item) {
  const weight = Number(item.weight_g) || 0;
  if (!item.price_rub) return [];
  // Дорогие блины, которые продаются только целиком: навески не предлагаем.
  if (item.whole_only) return [];
  if (soldByGram(item)) {
    // Россыпь: только шаги навески и только пока хватает остатка.
    const stock = Number(item.stock);
    const limit = Number.isFinite(stock) && stock > 0 ? stock : Infinity;
    const steps = stepRows("loose")
      .map((pair) => pair[0])
      .filter((grams) => grams <= limit);
    if (steps.length) return steps;
    return [Math.min(Number.isFinite(limit) ? limit : 25, 25) || 25];
  }
  if (weight < 25) return [];
  const kind = isCake(item) ? "cake" : "loose";
  const list = stepRows(kind)
    .map((pair) => pair[0])
    .filter((grams) => grams < weight);
  list.push(weight);
  return [...new Set(list)];
}

function restorePortions() {
  const map = byId();
  for (const id of Object.keys(cart)) {
    if (!id.includes("@")) continue;
    const [baseId, gramsText] = id.split("@");
    const base = map[baseId];
    const grams = Number(gramsText);
    if (base && grams && !base.whole_only) customItems[id] = portionItem(base, grams);
  }
}

/* Метрика: считаем только действия, без личных данных. */
function goal(name) {
  try {
    if (typeof window.ym === "function" && window.__teaCounter) {
      window.ym(window.__teaCounter, "reachGoal", name);
    }
  } catch (error) {
    /* счётчика нет — не мешаем работе */
  }
}

function utmValue() {
  try {
    const params = new URLSearchParams(location.search);
    const keys = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
    const found = keys
      .filter((key) => params.get(key))
      .map((key) => `${key}=${params.get(key)}`);
    if (found.length) sessionStorage.setItem(UTM_KEY, found.join("&"));
    return sessionStorage.getItem(UTM_KEY) || "";
  } catch (error) {
    return "";
  }
}

function lastOrder() {
  try {
    return JSON.parse(localStorage.getItem(LAST_ORDER_KEY)) || null;
  } catch (error) {
    return null;
  }
}

function tgApp() {
  return window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
}

function initTelegram() {
  const tg = tgApp();
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    if (tg.setHeaderColor) tg.setHeaderColor("#12100d");
    if (tg.setBackgroundColor) tg.setBackgroundColor("#12100d");
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
    if (tg.BackButton) {
      tg.BackButton.onClick(() => closeAllLayers());
    }
  } catch (error) {
    /* в обычном браузере Telegram API нет */
  }
}

function layersOpen() {
  return ["product", "modal", "drawer", "filters-sheet"].some((id) => {
    const node = document.getElementById(id);
    return node && node.classList.contains("open");
  });
}

function updateBackButton() {
  const tg = tgApp();
  if (!tg || !tg.BackButton) return;
  try {
    if (layersOpen()) tg.BackButton.show();
    else tg.BackButton.hide();
  } catch (error) {
    /* не критично */
  }
}

function closeAllLayers() {
  const product = document.getElementById("product");
  const modal = document.getElementById("modal");
  const drawer = document.getElementById("drawer");
  const filters = document.getElementById("filters-sheet");
  if (product) product.classList.remove("open");
  if (modal) modal.classList.remove("open");
  if (drawer) drawer.classList.remove("open");
  if (filters) filters.classList.remove("open");
  document.body.classList.remove("locked");
  updateBackButton();
}

let items = [];
let cart = {};
const state = { group: "", type: "", cat: "", q: "" };

const groupOf = (item) => item.group || "Чай под заказ";
const catOf = (item) => item.category || "Прочее";
const typeOf = (item) => item.type || TYPE_MAP[catOf(item)] || catOf(item);
const byId = () => Object.fromEntries(items.map((i) => [i.id, i]));

function loadCart() {
  try {
    cart = JSON.parse(localStorage.getItem(CART_KEY)) || {};
  } catch (e) {
    cart = {};
  }
}

function saveCart() {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  renderCartCount();
}

function money(value) {
  if (value === null || value === undefined || value === "") return "Цена по запросу";
  return Number(value).toLocaleString("ru-RU") + " ₽";
}

function plural(count, one, few, many) {
  const n = Math.abs(count) % 100;
  const n1 = n % 10;
  if (n > 10 && n < 20) return many;
  if (n1 === 1) return one;
  if (n1 >= 2 && n1 <= 4) return few;
  return many;
}

function stockLine(item) {
  if (item.group === "Чай под заказ" || item.order_only) return ["Под заказ", "unknown"];
  if (item.group === "Есть в наличии" && item.stock === null) return ["В наличии", "yes"];
  if (item.stock === 0) return ["Нет в наличии", "no"];
  if (item.stock === null || item.stock === undefined) return ["Наличие уточним", "unknown"];
  return ["В наличии", "yes"];
}

function botLink(item) {
  return "https://t.me/TeaExpansionBot?start=item_" + encodeURIComponent(item.id);
}

function photoPath(photo) {
  if (!photo) return "";
  if (photo.startsWith("file:")) {
    const marker = "content/photos/";
    const index = photo.indexOf(marker);
    if (index >= 0) return "/photos/" + photo.slice(index + marker.length);
    return "/photos/" + photo.split("/").pop();
  }
  if (/^https?:/.test(photo)) return photo;
  // Собранный каталог (deploy/catalog.json) отдаёт пути вида /photos/h005.jpg.
  if (photo.startsWith("/")) return photo;
  return "";
}

function photoSrc(item) {
  return photoPath(item.photo || "");
}

function photoPlaceholder(box, item, compact) {
  box.innerHTML = "";
  box.classList.add("photo-placeholder");
  if (compact) {
    box.classList.add("thumb-empty");
    const mono = document.createElement("span");
    mono.className = "mono";
    mono.textContent = (item.name || "?").trim().charAt(0).toUpperCase();
    box.appendChild(mono);
    return;
  }
  box.classList.remove("thumb-empty", "photo-empty");
  const name = document.createElement("span");
  name.className = "ph-name";
  name.textContent = shortName(item.name || "Чай");
  const note = document.createElement("span");
  note.className = "ph-note";
  note.textContent = "Фото скоро";
  box.append(name, note);
}

function thumbBox(item, className) {
  const box = document.createElement("div");
  box.className = className;
  const src = item.thumb || photoSrc(item);
  if (src) {
    const img = document.createElement("img");
    img.src = src;
    img.alt = item.name;
    img.loading = "lazy";
    img.decoding = "async";
    img.addEventListener("error", () => {
      photoPlaceholder(box, item, className === "thumb-sm");
    });
    box.appendChild(img);
  } else {
    photoPlaceholder(box, item, className === "thumb-sm");
  }
  return box;
}

function toast(text) {
  const box = el("toast");
  box.textContent = text;
  box.classList.add("show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => box.classList.remove("show"), 1800);
}

/* --- каталог --- */

function chip(text, active, onClick) {
  const b = document.createElement("button");
  b.className = "chip" + (active ? " active" : "");
  b.textContent = text;
  b.addEventListener("click", onClick);
  return b;
}

function byGroup() {
  if (!state.group) return items;
  return items.filter((i) => groupOf(i) === state.group);
}
function byType() {
  const list = byGroup();
  if (!state.type) return list;
  return list.filter((i) => typeOf(i) === state.type);
}
function byCat() {
  const list = byType();
  if (!state.cat) return list;
  return list.filter((i) => catOf(i) === state.cat);
}

function renderFilters() {
  const types = uniq(byGroup().map(typeOf));
  const tWrap = el("types");
  tWrap.innerHTML = "";
  if (types.length > 1) {
    tWrap.appendChild(
      chip("Все", !state.type, () => {
        state.type = "";
        state.cat = "";
        render();
      })
    );
    for (const t of types) {
      tWrap.appendChild(
        chip(t, state.type === t, () => {
          state.type = t;
          state.cat = "";
          render();
        })
      );
    }
  }

  const cats = uniq(byType().map(catOf));
  const cWrap = el("cats");
  cWrap.innerHTML = "";
  if (cats.length > 1) {
    cWrap.appendChild(
      chip("Все", !state.cat, () => {
        state.cat = "";
        render();
      })
    );
    for (const c of cats) {
      cWrap.appendChild(
        chip(c, state.cat === c, () => {
          state.cat = c;
          render();
        })
      );
    }
  }
}

function renderGrid() {
  let list;
  if (state.q) {
    const q = state.q.toLowerCase();
    list = items.filter((i) =>
      [i.name, i.full_name, i.category, i.type]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  } else {
    list = byCat();
  }

  // Сначала то, у чего есть фото: витрина не должна начинаться с заглушек.
  list = list
    .slice()
    .sort((a, b) => (b.photo ? 1 : 0) - (a.photo ? 1 : 0));

  const grid = el("grid");
  grid.innerHTML = "";

  if (!list.length) {
    grid.innerHTML =
      '<div class="empty"><span class="empty-title">Ничего не нашлось.</span><button class="link" id="reset-filters" type="button">Показать весь каталог</button></div>';
    const reset = el("reset-filters");
    if (reset) {
      reset.addEventListener("click", () => {
        state.q = "";
        state.group = "";
        state.type = "";
        state.cat = "";
        const search = el("q");
        if (search) search.value = "";
        render();
      });
    }
    return;
  }

  for (const item of list) {
    const card = document.createElement("article");
    card.className = "card";
    card.title = "Открыть карточку";
    card.addEventListener("click", () => {
      goal("view_item");
      openProduct(item);
    });

    const thumb = thumbBox(item, "thumb");

    const body = document.createElement("div");
    body.className = "body";

    const name = document.createElement("div");
    name.className = "name";
    name.textContent = item.name;
    name.title = item.full_name || item.name;

    const meta = document.createElement("div");
    meta.className = "meta";
    const nameHasWeight = /\d+\s*(г|гр|мл)\b/i.test(item.name || "");
    const weight =
      item.group === "Посуда" || nameHasWeight || !item.weight_g
        ? ""
        : item.weight_g + " г";
    meta.textContent = [catOf(item), weight, item.whole_only ? "только целиком" : ""]
      .filter(Boolean)
      .join(" · ");

    const price = document.createElement("div");
    price.className = "price";
    price.textContent = soldByGram(item) ? priceText(item) : money(basePrice(item));

    const [stockText, stockClass] = stockLine(item);
    const stock = document.createElement("div");
    stock.className = "stock " + stockClass;
    stock.textContent = stockText;

    // Рейтинг считается при сборке сайта из проверенных отзывов.
    let cardRating = null;
    if (Number(item.rating_count) > 0) {
      cardRating = document.createElement("div");
      cardRating.className = "card-rating";
      const star = document.createElement("span");
      star.className = "star";
      star.textContent = "★";
      cardRating.append(star, ` ${ratingText(item.rating)} · ${reviewWord(item.rating_count)}`);
    }

    const soldOut = item.stock === 0;
    const buy = document.createElement("button");
    buy.className = "buy";
    buy.disabled = soldOut;
    buy.textContent = !item.price_rub ? "Спросить в боте" : soldOut ? "Нет в наличии" : "В корзину";
    buy.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!item.price_rub) {
        window.open(botLink(item), "_blank", "noopener");
        return;
      }
      // Россыпь продаётся навесками: сначала выбор граммов в карточке.
      if (soldByGram(item)) {
        goal("view_item");
        openProduct(item);
        return;
      }
      addToCart(portionItem(item, Number(item.weight_g) || 0), 1);
      goal("add_to_cart");
    });

    body.append(...[name, meta, price, cardRating, stock, buy].filter(Boolean));
    card.append(thumb, body);
    grid.appendChild(card);
  }
}

function render() {
  renderFilters();
  renderGrid();
  updateFiltersLabel();
}

/* --- фильтры на телефоне: кнопка и нижний лист --- */

function filterRow(text, active, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "filter-option" + (active ? " active" : "");
  button.textContent = text;
  button.addEventListener("click", onClick);
  return button;
}

function renderSheet() {
  const typesBox = el("sheet-types");
  const catsBox = el("sheet-cats");
  if (!typesBox || !catsBox) return;

  typesBox.innerHTML = "";
  catsBox.innerHTML = "";

  const types = uniq(byGroup().map(typeOf));
  const cats = uniq(byType().map(catOf));

  typesBox.appendChild(
    filterRow("Все", !state.type, () => {
      state.type = "";
      state.cat = "";
      syncFilters();
    })
  );
  for (const type of types) {
    typesBox.appendChild(
      filterRow(type, state.type === type, () => {
        state.type = type;
        state.cat = "";
        syncFilters();
      })
    );
  }

  catsBox.appendChild(
    filterRow("Все", !state.cat, () => {
      state.cat = "";
      syncFilters();
    })
  );
  for (const cat of cats) {
    catsBox.appendChild(
      filterRow(cat, state.cat === cat, () => {
        state.cat = cat;
        syncFilters();
      })
    );
  }
}

function syncFilters() {
  render();
  renderSheet();
}

function updateFiltersLabel() {
  const label = el("filters-label");
  if (!label) return;
  const parts = [state.type, state.cat].filter(Boolean);
  label.textContent = parts.length ? parts.join(" · ") : "Фильтры";
}

function openFilters() {
  renderSheet();
  el("filters-sheet").classList.add("open");
  document.body.classList.add("locked");
  updateBackButton();
  if (location.hash !== "#filters") {
    history.pushState({ layer: "filters" }, "", "#filters");
  }
}

function closeFilters(silent) {
  el("filters-sheet").classList.remove("open");
  const drawerOpen = el("drawer").classList.contains("open");
  const modalOpen = el("modal").classList.contains("open");
  if (!drawerOpen && !modalOpen) {
    document.body.classList.remove("locked");
  }
  updateBackButton();
  if (!silent && location.hash === "#filters") history.back();
}

/* --- блок «С чего начать» --- */

function renderStart() {
  const box = el("start-grid");
  if (!box) return;
  if (!box) return;
  box.innerHTML = "";
  const map = byId();
  let shown = 0;
  for (const id of START_IDS) {
    const item = map[id];
    if (!item || !item.price_rub || item.stock === 0) continue;
    const card = document.createElement("button");
    card.type = "button";
    card.className = "start-card";

    const name = document.createElement("span");
    name.className = "start-name";
    name.textContent = item.name;

    const note = document.createElement("span");
    note.className = "start-note";
    note.textContent = item.note || item.character || "";

    const foot = document.createElement("span");
    foot.className = "start-foot";
    const price = document.createElement("b");
    price.textContent = money(item.price_rub);
    const plus = document.createElement("span");
    plus.className = "start-plus";
    plus.textContent = "В корзину";
    foot.append(price, plus);

    card.append(name, note, foot);
    card.addEventListener("click", () => {
      addToCart(portionItem(item, Number(item.weight_g) || 0), 1);
      goal("add_to_cart");
    });
    box.appendChild(card);
    shown += 1;
  }
  const section = el("start");
  if (section) section.hidden = shown === 0;
}

/* --- корзина --- */

function cartRows() {
  const map = { ...byId(), ...customItems };
  return Object.entries(cart)
    .filter(([id, qty]) => map[id] && qty > 0)
    .map(([id, qty]) => ({ item: map[id], qty }));
}

function cartTotal() {
  return cartRows().reduce((sum, row) => sum + Number(row.item.price_rub || 0) * row.qty, 0);
}

function renderCartCount() {
  const count = cartRows().reduce((a, row) => a + row.qty, 0);
  el("cart-count").textContent = count ? `(${count})` : "";
}

function addToCart(item, qty) {
  // Остаток не даём превысить: в корзине не должно быть больше, чем есть.
  const limit = Number(item.stock);
  let toAdd = qty;
  if (Number.isFinite(limit) && limit > 0) {
    const current = cart[item.id] || 0;
    toAdd = Math.min(qty, Math.max(0, limit - current));
    if (toAdd <= 0) {
      toast("Больше нет в наличии");
      return;
    }
  }
  cart[item.id] = (cart[item.id] || 0) + toAdd;
  saveCart();
  renderCart();
  toast(`${item.name} — в корзине`);
}

function renderCart() {
  const box = el("cart-lines");
  box.innerHTML = "";
  const rows = cartRows();

  el("drawer-count").textContent = rows.length ? "· " + rows.length : "";

  if (!rows.length) {
    box.innerHTML =
      '<div class="empty empty-cart"><span class="empty-title">Корзина пуста.</span><span>Добавьте чай из каталога.</span></div>';
    el("cart-total").textContent = money(0);
    el("checkout").disabled = true;
    renderCartCount();
    return;
  }

  for (const { item, qty } of rows) {
    const line = document.createElement("div");
    line.className = "line";

    line.appendChild(thumbBox(item, "thumb-sm"));

    const title = document.createElement("div");
    title.className = "t";
    const nameEl = document.createElement("b");
    nameEl.textContent = item.name;
    nameEl.title = item.full_name || item.name;
    const priceLine = document.createElement("small");
    priceLine.textContent = `${money(item.price_rub)} × ${qty}`;
    title.append(nameEl, priceLine);

    const minus = document.createElement("button");
    minus.textContent = "−";
    minus.title = "Убрать одну";
    minus.addEventListener("click", () => {
      cart[item.id] -= 1;
      if (cart[item.id] <= 0) delete cart[item.id];
      saveCart();
      renderCart();
    });

    const count = document.createElement("span");
    count.textContent = qty;

    const plus = document.createElement("button");
    plus.textContent = "+";
    plus.title = "Добавить одну";
    plus.addEventListener("click", () => {
      cart[item.id] += 1;
      saveCart();
      renderCart();
    });

    const qtyBox = document.createElement("div");
    qtyBox.className = "qty";
    qtyBox.append(minus, count, plus);

    const sum = document.createElement("div");
    sum.className = "sum";
    sum.textContent = money(Number(item.price_rub) * qty);

    const remove = document.createElement("button");
    remove.className = "rm";
    remove.textContent = "×";
    remove.title = "Убрать из корзины";
    remove.addEventListener("click", () => {
      delete cart[item.id];
      saveCart();
      renderCart();
    });

    line.append(title, qtyBox, sum, remove);
    box.appendChild(line);
  }

  el("cart-total").textContent = money(cartTotal());
  el("checkout").disabled = false;
  renderCartCount();
}

/* --- карточка товара --- */

let productItem = null;
let productQty = 1;

function renderWeights(item) {
  const box = el("p-weights");
  if (!box) return;
  box.innerHTML = "";
  const options = weightOptions(item);
  if (options.length < 2) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  for (const grams of options) {
    const portion = portionItem(item, grams);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "weight";
    button.dataset.grams = String(grams);
    if (grams === Number(item.weight_g)) {
      button.classList.add("active");
      button.classList.add("full");
    }

    const label = document.createElement("b");
    label.textContent = `${grams} г`;
    const price = document.createElement("span");
    price.textContent = money(portion.price_rub);

    button.append(label, price);
    button.addEventListener("click", () => selectWeight(item, grams));
    box.appendChild(button);
  }
}

/* Россыпь того же чая: своя цена за 100 г и свой остаток в граммах. */
function looseConfig(item) {
  const loose = item && item.loose;
  if (!loose) return null;
  const price = Number(loose.price_rub) || 0;
  const stock = Number(loose.stock_g);
  if (!price || !(stock > 0)) return null;
  return { price, stock, step: Number(loose.step_g) || 25 };
}

function loosePortion(item, grams) {
  const config = looseConfig(item);
  if (!config) return null;
  const price = Math.max(50, Math.round((config.price * grams) / 100 / 10) * 10);
  return {
    ...item,
    id: `${item.id}#loose-${grams}`,
    name: `${shortName(item.name)} · россыпь ${grams} г`,
    weight_g: grams,
    price_rub: price,
    price_unit: "шт",
    note: `Россыпь ${grams} г.`,
  };
}

function renderLoose(item) {
  const box = el("p-loose");
  if (!box) return;
  box.innerHTML = "";
  const config = looseConfig(item);
  if (!config) {
    box.hidden = true;
    return;
  }
  box.hidden = false;

  const title = document.createElement("div");
  title.className = "loose-title";
  const name = document.createElement("b");
  name.textContent = "Россыпь";
  const hint = document.createElement("small");
  hint.textContent = `${money(config.price)} / 100 г`;
  title.append(name, hint);

  const tiles = document.createElement("div");
  tiles.className = "weights";
  const gramsList = [25, 50, 100, 200].filter(
    (grams) => grams >= config.step && grams <= config.stock
  );
  if (!gramsList.length) gramsList.push(Math.min(config.stock, config.step));
  for (const grams of [...new Set(gramsList)]) {
    const portion = loosePortion(item, grams);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "weight";
    const label = document.createElement("b");
    label.textContent = `${grams} г`;
    const price = document.createElement("span");
    price.textContent = money(portion.price_rub);
    button.append(label, price);
    button.addEventListener("click", () => {
      addToCart(portion, 1);
      goal("add_to_cart");
      flashAdded(button);
    });
    tiles.appendChild(button);
  }

  const stock = document.createElement("div");
  stock.className = "loose-stock";
  stock.textContent = `В наличии россыпи: ${config.stock} г`;

  box.append(title, tiles, stock);
}

function flashAdded(button) {
  button.classList.add("added");
  setTimeout(() => button.classList.remove("added"), 900);
}

function selectWeight(item, grams) {
  const portion = portionItem(item, grams);
  productItem = portion;
  if (portion.id !== item.id) customItems[portion.id] = portion;
  el("p-price").textContent = money(portion.price_rub);
  // Покупатель должен видеть, что выбрал: меняем название и пояснение под ним.
  el("p-name").textContent =
    portion.id === item.id ? item.full_name || item.name : portion.name;
  el("p-note").textContent =
    portion.id === item.id ? item.note || "" : portion.note || "";
  // Навеска — это другой товар в корзине, счётчик пересчитываем.
  syncProductQty();
  for (const child of el("p-weights").children) {
    const active = Number(child.dataset.grams) === grams;
    child.classList.toggle("active", active);
    // Выбрал навеску — целый блин в этой карточке не продаётся: плитка гаснет
    // и в расчёт для покупателя не идёт.
    const full = child.classList.contains("full");
    child.classList.toggle("is-muted", full && !active);
  }
}

// Заваривание по категории. Это не свойства конкретного лота, а общий
// стандарт для типа чая — поэтому в карточке так и написано.
const BREW_BY_CAT = {
  "Шу пуэр": {
    vessel: "Гайвань или чайник",
    temp: "95–100 °C",
    dose: "5–6 г на 100 мл",
    pours: "6–8 проливов",
    note: "Первый пролив сливают: 5 секунд в горячей воде и слить — это промывка.",
  },
  "Шен пуэр": {
    vessel: "Гайвань",
    temp: "90–95 °C",
    dose: "5 г на 100 мл",
    pours: "6–10 проливов",
    note: "Молодой шен не любят крутой кипяток: вкус становится резким.",
  },
  "Уишаньские улуны": {
    vessel: "Гайвань",
    temp: "95–100 °C",
    dose: "5–6 г на 100 мл",
    pours: "6–8 проливов",
    note: "Плотный лист держит кипяток и раскрывается к третьему проливу.",
  },
  "Гуандунские улуны": {
    vessel: "Гайвань",
    temp: "95–100 °C",
    dose: "5–6 г на 100 мл",
    pours: "6–8 проливов",
    note: "Проливайте быстро: передержите — пойдёт горечь.",
  },
  "Тегуаньинь": {
    vessel: "Гайвань",
    temp: "90–95 °C",
    dose: "5 г на 100 мл",
    pours: "5–7 проливов",
    note: "Аромат уходит в крышку гайвани — нюхайте её между проливами.",
  },
  "Белые": {
    vessel: "Гайвань или чайник",
    temp: "85–90 °C",
    dose: "4–5 г на 100 мл",
    pours: "5–7 проливов",
    note: "Белый чай не любит кипяток: с ним появляется варёная нота.",
  },
  "Пробники": {
    vessel: "Кружка или гайвань",
    temp: "90–95 °C",
    dose: "1 пакетик на 200 мл",
    pours: "2–3 пролива",
    note: "Пакетик — на одну чашку. Второй пролив слабее, но покажет другой вкус.",
  },
};

const BREW_BY_TYPE = {
  "Пуэр": "Шу пуэр",
  "Улун": "Гуандунские улуны",
  "Белый чай": "Белые",
  "Пробники": "Пробники",
};

function brewFor(item) {
  const cat = String(item.category || "").trim();
  if (BREW_BY_CAT[cat]) return BREW_BY_CAT[cat];
  const type = String(item.type || "").trim();
  const byType = BREW_BY_TYPE[type];
  return byType ? BREW_BY_CAT[byType] : null;
}

// Место, фабрика и год — только из данных товара. Чего нет, того не пишем.
function originText(item) {
  const parts = [];
  const raw = item.origin || item.place || item.factory;
  if (typeof raw === "string" && raw.trim()) parts.push(raw.trim());
  if (item.farm && String(item.farm).trim()) parts.push(String(item.farm).trim());
  const year = item.year || (String(item.full_name || item.name || "").match(/(?:19|20)\d{2}(?=\s*(?:год|г\.?)?\s*$|,)/) || [])[0];
  if (year) parts.push(/^\d{4}$/.test(String(year)) ? `${year} год` : String(year));
  return parts.join(" · ");
}

// Рейтинг: 4.7 -> "4,7", отзывы — по-русски.
function ratingText(value) {
  const number = Number(value);
  if (!number) return "";
  return number.toFixed(1).replace(".", ",");
}

function reviewWord(count) {
  const n = Math.abs(Number(count));
  const tail = n % 100;
  if (tail >= 11 && tail <= 14) return n + " отзывов";
  const last = n % 10;
  if (last === 1) return n + " отзыв";
  if (last >= 2 && last <= 4) return n + " отзыва";
  return n + " отзывов";
}

function setReviewsOpen(open) {
  const toggle = el("p-reviews-toggle");
  const body = el("p-reviews-body");
  if (!toggle || !body) return;
  toggle.setAttribute("aria-expanded", open ? "true" : "false");
  body.hidden = !open;
  const label = el("p-reviews-trigger-text");
  if (label) {
    const hasReviews = el("p-reviews-list").children.length > 0;
    label.textContent = open ? "Свернуть" : hasReviews ? "Смотреть отзывы" : "Оставить отзыв";
  }
}

function noteTone(note) {
  const value = String(note || "").toLowerCase();
  if (/(земля|дерев|орех|какао|шоколад|каштан)/.test(value)) return "earth";
  if (/(мёд|мед|карамел|сухофрукт|слад|сливк|бархат)/.test(value)) return "sweet";
  if (/(цвет|сирен|орхид|роз|жасмин)/.test(value)) return "floral";
  if (/(свеж|сен[оа]|трав|зелен|зелён|минерал)/.test(value)) return "fresh";
  if (/(прожар|дым|тепл|тёпл|согрев|горч|гореч)/.test(value)) return "roast";
  return "neutral";
}

function openProduct(item) {
  const byGram = soldByGram(item);
  productItem = byGram ? null : portionItem(item, Number(item.weight_g) || 0);
  productQty = 1;

  const mainPhoto = el("p-photo");
  mainPhoto.innerHTML = "";
  mainPhoto.classList.remove("photo-empty", "photo-placeholder");
  const mainSrc = photoPath(item.photo);
  if (mainSrc) {
    const img = document.createElement("img");
    img.src = mainSrc;
    img.alt = item.name;
    mainPhoto.appendChild(img);
  } else {
    photoPlaceholder(mainPhoto, item, false);
  }

  const photos = (item.gallery && item.gallery.length ? item.gallery : [item.photo]).filter(Boolean);
  const gallery = el("p-gallery");
  gallery.innerHTML = "";
  photos.forEach((photo, index) => {
    const thumb = document.createElement("img");
    thumb.src = photoPath(photo);
    thumb.alt = item.name;
    thumb.loading = "lazy";
    if (index === 0) thumb.classList.add("active");
    thumb.addEventListener("click", () => {
      mainPhoto.innerHTML = "";
      const big = document.createElement("img");
      big.src = photoPath(photo);
      big.alt = item.name;
      mainPhoto.appendChild(big);
      for (const child of gallery.children) child.classList.remove("active");
      thumb.classList.add("active");
    });
    gallery.appendChild(thumb);
  });
  gallery.hidden = photos.length < 2;

  el("p-cat").textContent = [...new Set([item.type, catOf(item)].filter(Boolean))].join(" · ");
  el("p-name").textContent = item.full_name || item.name;
  el("p-price").textContent = priceText(item);
  renderWeights(item);
  renderLoose(item);
  // Россыпь: сразу показываем ближайшую навеску, чтобы цена в карточке была живой.
  if (byGram) {
    const options = weightOptions(item);
    const grams = options.includes(100) ? 100 : options[options.length - 1];
    if (grams) selectWeight(item, grams);
  }

  const [stockText, stockClass] = stockLine(item);
  el("p-stock").className = "stock " + stockClass;
  el("p-stock").textContent = stockText;

  el("p-note").textContent = item.note || "";

  const desc = el("p-desc");
  const description = (item.description || "").trim();
  if (desc) {
    desc.textContent = description;
    desc.hidden = !description;
  }

  const notes = Array.isArray(item.notes) ? item.notes.filter(Boolean) : [];
  const notesBox = el("p-notes");
  if (notesBox) {
    notesBox.innerHTML = "";
    for (const note of notes) {
      const tag = document.createElement("span");
      tag.className = "note note--" + noteTone(note);
      tag.textContent = note;
      notesBox.appendChild(tag);
    }
    notesBox.hidden = notes.length === 0;
  }

  // Вкус и аромат: только пилюли с нотами. Характер уже есть в описании,
  // поэтому отдельной строкой его не дублируем.
  const tasteBox = el("p-taste");
  tasteBox.hidden = notes.length === 0;

  // Заваривание: таблица для типа чая, у посуды и аксессуаров её нет.
  const brew = brewFor(item);
  const brewBox = el("p-brew");
  if (brew) {
    const grid = el("p-brew-grid");
    grid.innerHTML = "";
    const rows = [
      ["Посуда", brew.vessel],
      ["Вода", brew.temp],
      ["Заварка", brew.dose],
      ["Проливы", brew.pours],
    ];
    for (const [label, value] of rows) {
      const cell = document.createElement("div");
      cell.className = "brew-cell";
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      cell.append(dt, dd);
      grid.appendChild(cell);
    }
    el("p-brew-note").textContent = brew.note || "";
    el("p-brew-note").hidden = !brew.note;
    brewBox.hidden = false;
  } else {
    brewBox.hidden = true;
  }

  const origin = originText(item);
  const originBox = el("p-origin");
  el("p-origin-line").textContent = origin;
  originBox.hidden = !origin;

  // Отзывы: только проверенные, рейтинг пришёл из сборки.
  const reviews = Array.isArray(item.reviews) ? item.reviews.filter((review) => review && review.text) : [];
  const reviewsList = el("p-reviews-list");
  reviewsList.innerHTML = "";
  for (const review of reviews) {
    const box = document.createElement("div");
    box.className = "qa-item";
    const head = document.createElement("p");
    head.className = "qa-q";
    const stars = "★".repeat(Math.max(0, Math.min(5, Number(review.rating) || 0)));
    head.textContent = [stars, review.author, review.date].filter(Boolean).join(" · ");
    const text = document.createElement("p");
    text.className = "qa-a";
    text.textContent = review.text;
    box.append(head, text);
    reviewsList.appendChild(box);
  }
  el("p-reviews-empty").textContent = reviews.length ? "" : "Отзывов пока нет. Будьте первым — напишите, как заваривали и что получилось.";
  el("p-reviews-empty").hidden = reviews.length > 0;
  const badge = el("p-rating-badge");
  badge.textContent = Number(item.rating_count) > 0 ? `${ratingText(item.rating)} · ${reviewWord(item.rating_count)}` : "";
  el("review-item").value = item.id || "";
  resetReviewForm();
  el("p-reviews").hidden = false;
  setReviewsOpen(false);

  const vacuum = el("p-vacuum");
  const pressedPuer = item.type === "Пуэр" && Number(item.weight_g) >= 100;
  if (pressedPuer) {
    vacuum.hidden = false;
    el("p-vacuum-btn").classList.remove("open");
    const box = el("p-vacuum-text");
    box.hidden = true;
    box.textContent =
      "В вакуумной упаковке чай меньше контактирует с воздухом. Так он дольше сохраняет вкус.";
  } else {
    vacuum.hidden = true;
  }

  productQty = 0;
  // Одна точка правды: распроданное нельзя заказать, «по запросу» — только в бот.
  // Сравнение строгое: stock = null означает «остаток не ведём», а не «ноль».
  const addButton = el("p-add");
  const soldOut = item.stock === 0;
  addButton.textContent = soldOut
    ? "Нет в наличии"
    : item.price_rub
      ? "В корзину"
      : "Спросить в боте";
  addButton.disabled = soldOut;
  addButton.onclick = null;

  const botLinkEl = el("p-bot-link");
  if (botLinkEl) botLinkEl.href = botLink(item);

  syncProductQty();

  el("product").classList.add("open");
  document.body.classList.add("locked");
  updateBackButton();
  if (location.hash !== "#product") history.pushState({ layer: "product" }, "", "#product");
}

function closeProduct(silent) {
  el("product").classList.remove("open");
  productItem = null;
  document.body.classList.remove("locked");
  updateBackButton();
  if (!silent && location.hash === "#product") history.back();
}

function cartQtyOf(item) {
  return item ? Number(cart[item.id] || 0) : 0;
}

// Цифра в карточке — это сколько товара уже в корзине, а не «сколько положить».
function syncProductQty() {
  const qty = cartQtyOf(productItem);
  productQty = qty;
  const counter = el("p-qty");
  if (counter) counter.textContent = String(qty);

  const addButton = el("p-add");
  if (addButton && productItem && productItem.price_rub && productItem.stock !== 0) {
    addButton.textContent = qty > 0 ? "Добавить ещё" : "В корзину";
  }
}

function setProductQty(delta) {
  if (!productItem) return;
  if (productItem.stock === 0) {
    toast("Нет в наличии");
    return;
  }
  if (!productItem.price_rub) {
    window.open(botLink(productItem), "_blank", "noopener");
    return;
  }

  const current = cartQtyOf(productItem);
  const limit = Number(productItem.stock);
  const next = current + delta;

  if (delta > 0 && Number.isFinite(limit) && limit > 0 && next > limit) {
    toast("Больше нет в наличии");
    return;
  }
  if (next <= 0) {
    if (current > 0) {
      delete cart[productItem.id];
      saveCart();
      renderCart();
    }
    syncProductQty();
    return;
  }

  cart[productItem.id] = next;
  saveCart();
  renderCart();
  syncProductQty();
}

function openDrawer() {
  el("drawer").classList.add("open");
  document.body.classList.add("locked");
  updateBackButton();
  if (location.hash !== "#cart") history.pushState({ layer: "cart" }, "", "#cart");
}
function closeDrawer(silent) {
  el("drawer").classList.remove("open");
  document.body.classList.remove("locked");
  updateBackButton();
  if (!silent && location.hash === "#cart") history.back();
}

/* --- оформление --- */

function openCheckout() {
  if (!cartRows().length) return;
  el("order-error").textContent = "";
  goal("begin_checkout");

  const box = el("order-summary");
  const rows = cartRows();
  box.innerHTML = "";
  for (const { item, qty } of rows) {
    const line = document.createElement("div");
    line.className = "summary-line";
    const left = document.createElement("span");
    left.textContent = `${item.name} × ${qty}`;
    const right = document.createElement("b");
    right.textContent = money(Number(item.price_rub) * qty);
    line.append(left, right);
    box.appendChild(line);
  }
  const total = document.createElement("div");
  total.className = "summary-line summary-total";
  total.innerHTML = `<span>Товары</span><b>${money(cartTotal())}</b>`;
  box.appendChild(total);

  el("modal").classList.add("open");
  document.body.classList.add("locked");
  updateBackButton();
  if (location.hash !== "#checkout") history.pushState({ layer: "checkout" }, "", "#checkout");
  el("order-result").innerHTML = "";
  el("order-form").style.display = "block";
  setTimeout(() => el("f-name").focus(), 50);
}

function closeCheckout(silent) {
  el("modal").classList.remove("open");
  if (!el("drawer").classList.contains("open")) {
    document.body.classList.remove("locked");
  }
  updateBackButton();
  if (!silent && location.hash === "#checkout") history.back();
}

window.addEventListener("popstate", () => {
  el("product").classList.remove("open");
  el("modal").classList.remove("open");
  el("drawer").classList.remove("open");
  el("filters-sheet").classList.remove("open");
  document.body.classList.remove("locked");
  updateBackButton();
});

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function phoneDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

// Российский номер в привычном виде: +7 XXX XXX-XX-XX, 8XXXXXXXXXX или 10 цифр.
function normalizeRuPhone(value) {
  let digits = phoneDigits(value);
  if (digits.length === 11 && (digits[0] === "7" || digits[0] === "8")) {
    digits = digits.slice(1);
  }
  if (digits.length !== 10 || !/^[3489]/.test(digits)) return "";
  return digits;
}

function phoneLooksPlaceholder(national) {
  // Отсекаем заведомо тестовые наборы: 9999999999, 9000000000, 1234567890 и т.п.
  if (/(\d)\1{7,}/.test(national)) return true;
  if (/^(1234567890|0123456789|9876543210|0987654321)$/.test(national)) return true;
  return false;
}

function formatRuPhone(value) {
  const national = normalizeRuPhone(value);
  if (!national) return String(value || "").trim();
  return `+7 ${national.slice(0, 3)} ${national.slice(3, 6)}-${national.slice(6, 8)}-${national.slice(8, 10)}`;
}

function orderFields() {
  const delivery = el("f-delivery").value;
  const phoneRaw = el("f-phone").value.trim();
  const phone = normalizeRuPhone(phoneRaw) ? formatRuPhone(phoneRaw) : phoneRaw;
  return {
    name: el("f-name").value.trim(),
    phone,
    delivery,
    address: delivery === "СДЭК" ? el("f-address").value.trim() : "",
    comment: el("f-comment").value.trim(),
  };
}

function orderProblem(fields) {
  const letters = fields.name.replace(/[^A-Za-zА-Яа-яЁё]/g, "");
  if (letters.length < 2) return "имя";
  const national = normalizeRuPhone(fields.phone);
  if (!national) return "телефон";
  if (phoneLooksPlaceholder(national)) return "телефон_пример";
  if (fields.delivery === "СДЭК" && fields.address.length < 8) return "адрес";
  if (!el("f-consent").checked) return "согласие";
  return "";
}

function orderNumber() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  const stamp =
    String(now.getFullYear()).slice(2) +
    pad(now.getMonth() + 1) +
    pad(now.getDate()) +
    "-" +
    pad(now.getHours()) +
    pad(now.getMinutes()) +
    pad(now.getSeconds());
  const tail = Math.random().toString(36).slice(2, 4).toUpperCase();
  return `${stamp}-W${tail}`;
}

async function loadPayment() {
  for (const url of ["/api/payment", "/payment.json"]) {
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (response.ok) return await response.json();
    } catch (error) {
      /* пробуем следующий адрес */
    }
  }
  return {};
}

async function postForm(fields) {
  const body = new URLSearchParams(fields);
  // Локально витрина живёт по адресу /site/, на Netlify — в корне.
  const endpoint = location.pathname.startsWith("/site") ? location.pathname : "/";
  const response = await fetch(apiUrl(endpoint), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!response.ok) throw new Error("network");
}

function fallbackCopyText(text) {
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch (error) {
    return false;
  }
}

function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopyText(text));
  }
  return Promise.resolve(fallbackCopyText(text));
}

const COPY_ICON =
  '<svg class="copy-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
const COPY_OK_ICON =
  '<svg class="copy-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.5 12.5 5 5 10-11"></path></svg>';

function copyButtonHtml(value, ariaLabel, doneText) {
  return `<button class="copy-btn" type="button" data-copy="${escapeHtml(value)}" data-copied="${escapeHtml(doneText)}" aria-label="${escapeHtml(ariaLabel)}" title="${escapeHtml(ariaLabel)}">${COPY_ICON}</button>`;
}

async function showOrderResult(number, total) {
  const payment = await loadPayment();
  const lines = [];
  lines.push(`<h3>Заказ №${number}</h3>`);
  lines.push(`<p class="hint">Сумма: ${money(total)}. Заказ принят.</p>`);

  const payRow = (label, value, ariaLabel, doneText) => {
    if (!value) return "";
    return `<div class="pay"><span>${escapeHtml(label)}</span><div class="pay-value"><b>${escapeHtml(value)}</b>${copyButtonHtml(value, ariaLabel, doneText)}</div></div>`;
  };
  lines.push(payRow("СБП по номеру", payment.sbp, "Скопировать номер СБП", "Номер СБП скопирован"));
  lines.push(payRow("Перевод на карту", payment.card, "Скопировать номер карты", "Номер карты скопирован"));
  lines.push(payRow("Получатель", payment.name, "Скопировать имя получателя", "Имя получателя скопировано"));
  if (!payment.sbp && !payment.card) {
    lines.push('<div class="pay">Реквизиты пришлём после подтверждения.</div>');
  }

  lines.push(
    `<p class="hint">В комментарии к переводу укажите номер заказа: <span class="order-number"><code>${escapeHtml(number)}</code>${copyButtonHtml(number, "Скопировать номер заказа", "Номер заказа скопирован")}</span>.</p>`
  );
  lines.push('<div class="order-actions">');
  lines.push(
    `<button class="primary" id="paid-btn" type="button">Я оплатил</button>`
  );
  lines.push("</div>");
  lines.push(
    '<p class="hint" id="paid-note">Номер сохранён в этом браузере. Если что-то пойдёт не так, напишите в <a href="https://t.me/TeaExpansionBot" target="_blank" rel="noopener">@TeaExpansionBot</a>.</p>'
  );

  el("order-form").style.display = "none";
  el("order-result").innerHTML = lines.join("");
  const sheet = el("modal").querySelector(".sheet");
  if (sheet) sheet.scrollTop = 0;

  for (const copyButton of el("order-result").querySelectorAll(".copy-btn")) {
    copyButton.addEventListener("click", async () => {
      const value = copyButton.getAttribute("data-copy") || "";
      const ok = await copyText(value);
      if (!ok) {
        toast("Не удалось скопировать");
        return;
      }
      copyButton.classList.add("copied");
      copyButton.innerHTML = COPY_OK_ICON;
      copyButton.setAttribute("aria-label", "Скопировано");
      toast(copyButton.getAttribute("data-copied") || "Скопировано");
      clearTimeout(copyButton._copyTimer);
      copyButton._copyTimer = setTimeout(() => {
        copyButton.classList.remove("copied");
        copyButton.innerHTML = COPY_ICON;
        const label = copyButton.getAttribute("title") || "Скопировать";
        copyButton.setAttribute("aria-label", label);
      }, 1600);
    });
  }

  const paidButton = el("paid-btn");
  if (paidButton) {
    paidButton.addEventListener("click", async () => {
      paidButton.disabled = true;
      paidButton.textContent = "Отправляю…";
      try {
        await postForm({
          "form-name": "paid",
          number,
          total: String(total),
          contact: "",
          "bot-field": "",
        });
        goal("paid");
        paidButton.textContent = "Спасибо";
        el("paid-note").textContent =
          "Сообщили продавцу. Проверим перевод и напишем вам на телефон.";
      } catch (error) {
        paidButton.disabled = false;
        paidButton.textContent = "Я оплатил";
        el("paid-note").textContent =
          "Не удалось сообщить. Напишите номер заказа в @TeaExpansionBot.";
      }
    });
  }
}

/* --- отзывы: форма уходит в Netlify Forms, на сайт попадает после проверки --- */

let reviewRating = 0;

function resetReviewForm() {
  reviewRating = 0;
  const stars = el("review-stars");
  if (stars) for (const button of stars.querySelectorAll("button")) button.classList.remove("on");
  const ratingInput = el("review-rating");
  if (ratingInput) ratingInput.value = "0";
  const name = el("review-name");
  if (name) name.value = "";
  const text = el("review-text");
  if (text) text.value = "";
  const state = el("review-state");
  if (state) state.textContent = "";
  const note = el("review-note");
  if (note) note.hidden = false;
}

function setReviewRating(value) {
  reviewRating = value;
  el("review-rating").value = String(value);
  for (const button of el("review-stars").querySelectorAll("button")) {
    button.classList.toggle("on", Number(button.dataset.value) <= value);
  }
  el("review-state").textContent = "";
}

async function submitReview(event) {
  event.preventDefault();
  const state = el("review-state");
  const text = el("review-text").value.trim();
  const name = el("review-name").value.trim();
  if (!reviewRating) {
    state.textContent = "Поставьте оценку.";
    return;
  }
  if (text.length < 10) {
    state.textContent = "Напишите хотя бы пару слов.";
    return;
  }
  const trap = el("review-form").querySelector('[name="bot-field"]');
  if (trap && trap.value) return;

  const payload = new URLSearchParams({
    "form-name": "review",
    name: name || "Покупатель",
    item: el("review-item").value,
    rating: String(reviewRating),
    text,
  });

  const button = el("review-send");
  button.disabled = true;
  state.textContent = "Отправляю…";
  try {
    const response = await fetch(apiUrl("/"), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: payload.toString(),
    });
    if (!response.ok) throw new Error("bad status");
    resetReviewForm();
    // Подсказка под кнопкой дублирует то же самое — на время благодарности убираем.
    const note = el("review-note");
    if (note) note.hidden = true;
    state.textContent = "Спасибо! Отзыв ушёл на проверку.";
  } catch (error) {
    state.textContent = "Не ушло. Напишите нам в Telegram.";
  } finally {
    button.disabled = false;
  }
}

async function submitOrder(event) {
  event.preventDefault();
  const errorBox = el("order-error");
  errorBox.textContent = "";

  const rows = cartRows();
  if (!rows.length) {
    errorBox.textContent = ERROR_TEXT.корзина;
    return;
  }

  const fields = orderFields();
  const problem = orderProblem(fields);
  if (problem) {
    errorBox.textContent = ERROR_TEXT[problem];
    if (problem === "телефон" || problem === "телефон_пример") {
      el("f-phone").setAttribute("aria-invalid", "true");
      el("f-phone").focus();
    }
    return;
  }

  const trap = el("order-form").querySelector('[name="bot-field"]');
  if (trap && trap.value) {
    errorBox.textContent = "Не получилось оформить.";
    return;
  }

  const number = orderNumber();
  const total = cartTotal();
  const itemsText = rows
    .map(({ item, qty }) => `${item.name} × ${qty} — ${money(Number(item.price_rub) * qty)}`)
    .join("\n");
  const itemsJson = JSON.stringify(
    rows.map(({ item, qty }) => ({
      id: item.id,
      name: item.name,
      qty,
      price_rub: item.price_rub,
      weight_g: item.weight_g,
    }))
  );

  const numberInput = el("f-number");
  const itemsInput = el("f-items");
  const totalInput = el("f-total");
  const sourceInput = el("f-source");
  const utmInput = el("f-utm");
  const itemsJsonInput = el("f-items-json");
  if (numberInput) numberInput.value = number;
  if (itemsInput) itemsInput.value = itemsText;
  if (itemsJsonInput) itemsJsonInput.value = itemsJson;
  if (totalInput) totalInput.value = String(total);
  if (sourceInput) sourceInput.value = tgApp() ? "miniapp" : "site";
  if (utmInput) utmInput.value = utmValue();

  const button = el("submit-order");
  button.disabled = true;
  button.textContent = "Отправляю…";

  try {
    await postForm({
      "form-name": "order",
      number,
      name: fields.name,
      phone: fields.phone,
      delivery: fields.delivery,
      address: fields.address,
      comment: fields.comment,
      consent: "да",
      items: itemsText,
      items_json: itemsJson,
      total: String(total),
      source: sourceInput ? sourceInput.value : "site",
      utm: utmInput ? utmInput.value : "",
      "bot-field": "",
    });

    cart = {};
    saveCart();
    renderCart();
    closeDrawer();
    try {
      localStorage.setItem(
        LAST_ORDER_KEY,
        JSON.stringify({ number, total, at: new Date().toISOString() })
      );
    } catch (error) {
      /* приватный режим */
    }
    goal("order");
    await showOrderResult(number, total);
  } catch (error) {
    errorBox.textContent = "Заказ не ушёл. Проверьте связь и попробуйте ещё раз.";
  } finally {
    button.disabled = false;
    button.textContent = "Оформить заказ";
  }
}

/* --- запуск --- */

function toggleAddressField() {
  const courier = el("f-delivery").value === "СДЭК";
  el("address-field").style.display = courier ? "block" : "none";
}

const CATALOG_CACHE_KEY = "tea_catalog_v2";
const CATALOG_CACHE_TTL = 10 * 60 * 1000;

function readCatalogCache() {
  try {
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.items) || !data.at) return null;
    if (Date.now() - data.at > CATALOG_CACHE_TTL) return null;
    return data.items.length ? data.items : null;
  } catch (error) {
    return null;
  }
}

function saveCatalogCache(list) {
  try {
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({ at: Date.now(), items: list }));
  } catch (error) {
    /* приватный режим или переполнение */
  }
}

function applyItems(list) {
  items = list;
  state.group = "";
  restorePortions();
  render();
  renderStart();
  renderTiles();
  renderPicks();
  renderCart();
}

// Подборка на главной. Если у товаров есть метки (tags: new/hit/rec) —
// табы «Новинки / Хиты / Рекомендуем». Пока меток нет, показываем по типам,
// чтобы блок не висел пустым.
const PICK_TAGS = [
  ["new", "Новинки"],
  ["hit", "Хиты"],
  ["rec", "Рекомендуем"],
];
const PICK_TYPES = ["Пуэр", "Улун", "Посуда", "Пробники"];

function pickTabs() {
  const tagged = items.some((item) => Array.isArray(item.tags) && item.tags.length);
  if (tagged) {
    return PICK_TAGS.map(([key, label]) => ({
      label,
      list: items.filter((item) => (item.tags || []).includes(key)),
    })).filter((tab) => tab.list.length);
  }
  return PICK_TYPES.map((type) => ({
    label: type,
    list: items.filter((item) => typeOf(item) === type),
  })).filter((tab) => tab.list.length);
}

let pickIndex = 0;

function renderPicks() {
  const tabsBox = el("picks-tabs");
  const row = el("picks-row");
  const section = el("picks");
  if (!tabsBox || !row) return;

  const tabs = pickTabs();
  if (!tabs.length) {
    if (section) section.hidden = true;
    return;
  }
  if (section) section.hidden = false;
  if (pickIndex >= tabs.length) pickIndex = 0;

  tabsBox.innerHTML = "";
  tabs.forEach((tab, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "picks-tab" + (index === pickIndex ? " on" : "");
    button.textContent = tab.label;
    button.addEventListener("click", () => {
      pickIndex = index;
      goal("picks_tab");
      renderPicks();
    });
    tabsBox.appendChild(button);
  });

  row.innerHTML = "";
  for (const item of tabs[pickIndex].list.slice(0, 12)) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "pick";
    card.addEventListener("click", () => {
      goal("view_item");
      openProduct(item);
    });

    const thumb = document.createElement("span");
    thumb.className = "pick-photo";
    if (item.photo) {
      const img = document.createElement("img");
      img.src = photoPath(item.photo);
      img.alt = item.name;
      img.loading = "lazy";
      thumb.appendChild(img);
    } else {
      photoPlaceholder(thumb, item, false);
    }

    const name = document.createElement("b");
    name.className = "pick-name";
    name.textContent = item.name;

    const price = document.createElement("span");
    price.className = "pick-price";
    price.textContent = soldByGram(item) ? priceText(item) : money(basePrice(item));

    card.append(thumb, name, price);
    row.appendChild(card);
  }
}

// Плитки категорий: считаем из каталога, чтобы не держать второй список.
function categoryTiles() {
  const out = [];
  const seen = new Map();
  for (const item of items) {
    const name = catOf(item);
    if (!name) continue;
    let tile = seen.get(name);
    if (!tile) {
      tile = { name, type: typeOf(item), count: 0, photo: "" };
      seen.set(name, tile);
      out.push(tile);
    }
    tile.count += 1;
    if (!tile.photo) tile.photo = item.thumb || item.photo || "";
  }
  return out;
}

function renderTiles() {
  const box = el("tiles");
  const section = el("popular");
  // Блок категорий с главной убран: если разметки нет — молча выходим.
  if (!box || !section) return;
  box.innerHTML = "";

  // Плитка без фото выглядит как дыра, поэтому в сетку идут только категории,
  // у которых есть снимок. Остальные доступны фильтрами в каталоге.
  const tiles = categoryTiles().filter((tile) => tile.photo);
  if (section) section.hidden = tiles.length < 2;
  if (tiles.length < 2) return;
  for (const tile of tiles) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tile";
    button.dataset.category = tile.name;

    const img = document.createElement("img");
    img.src = photoPath(tile.photo);
    img.alt = tile.name;
    img.loading = "lazy";
    button.appendChild(img);

    const caption = document.createElement("span");
    caption.className = "tile-caption";
    const name = document.createElement("b");
    name.textContent = tile.name;
    const count = document.createElement("small");
    count.textContent = itemWord(tile.count);
    caption.append(name, count);
    button.appendChild(caption);

    button.addEventListener("click", () => {
      goal("category_tile");
      state.type = tile.type;
      state.cat = tile.name;
      state.q = "";
      const search = el("q");
      if (search) search.value = "";
      render();
      const catalog = el("catalog");
      if (catalog) catalog.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    box.appendChild(button);
  }

  const all = document.createElement("button");
  all.type = "button";
  all.className = "tile tile-all";
  const allCaption = document.createElement("span");
  allCaption.className = "tile-caption";
  const allName = document.createElement("b");
  allName.textContent = "Все категории";
  const allCount = document.createElement("small");
  allCount.textContent = itemWord(items.length);
  allCaption.append(allName, allCount);
  all.appendChild(allCaption);
  all.addEventListener("click", () => {
    goal("category_tile");
    state.type = "";
    state.cat = "";
    state.q = "";
    const search = el("q");
    if (search) search.value = "";
    render();
    const catalog = el("catalog");
    if (catalog) catalog.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  box.appendChild(all);
}

function itemWord(count) {
  const n = Math.abs(Number(count));
  const tail = n % 100;
  if (tail >= 11 && tail <= 14) return n + " позиций";
  const last = n % 10;
  if (last === 1) return n + " позиция";
  if (last >= 2 && last <= 4) return n + " позиции";
  return n + " позиций";
}

/* --- плашка про cookies --- */

function initCookies() {
  const box = el("cookies");
  const accept = el("cookies-accept");
  if (!box || !accept) return;
  let accepted = false;
  try {
    accepted = localStorage.getItem("tea_cookies_ok") === "1";
  } catch (error) {
    accepted = false;
  }
  box.hidden = accepted;
  accept.addEventListener("click", () => {
    box.hidden = true;
    try {
      localStorage.setItem("tea_cookies_ok", "1");
    } catch (error) {
      /* приватный режим — просто скрываем плашку */
    }
  });
}

async function load() {
  initTelegram();
  initCookies();
  loadCart();

  const cached = readCatalogCache();
  if (cached) {
    applyItems(cached);
    utmValue();
    goal("page_view");
  }

  try {
    // На GitHub Pages свой API не нужен: каталог лежит рядом статикой.
    // Не дёргаем заведомо несуществующий /api/catalog — меньше лишних 404
    // и быстрее первая отрисовка для тех, у кого ещё нет кэша каталога.
    let response = null;
    let lastError = null;
    const catalogUrls = API_BASE
      ? ["/catalog.json?v=" + Date.now(), "/catalog.json"]
      : [
          "/api/catalog?v=" + Date.now(),
          "/api/catalog",
          "/catalog.json?v=" + Date.now(),
          "/catalog.json",
        ];
    for (const url of catalogUrls) {
      try {
        const attempt = await fetch(url, { cache: "no-store" });
        if (attempt.ok) {
          response = attempt;
          break;
        }
        lastError = new Error("bad status");
      } catch (e) {
        lastError = e;
      }
    }
    if (!response) throw lastError || new Error("bad status");
    const data = await response.json();
    if (data && data.pricing) PRICING = data.pricing;
    const fresh = Array.isArray(data.items) ? data.items : [];
    if (!fresh.length) throw new Error("empty");

    saveCatalogCache(fresh);
    applyItems(fresh);
    utmValue();
    goal("page_view");
  } catch (e) {
    if (!cached) {
      el("status").innerHTML =
        '<div class="error">Каталог не загрузился. Обновите страницу.</div>';
    }
  }
}

el("q").addEventListener("input", (e) => {
  state.q = e.target.value.trim();
  renderGrid();
});
el("open-cart").addEventListener("click", () => {
  renderCart();
  openDrawer();
});
el("close-cart").addEventListener("click", () => closeDrawer());
el("close-modal").addEventListener("click", () => closeCheckout());
el("close-product").addEventListener("click", () => closeProduct());
el("checkout").addEventListener("click", openCheckout);
el("order-form").addEventListener("submit", submitOrder);

if (el("review-form")) {
  el("review-form").addEventListener("submit", submitReview);
  for (const button of el("review-stars").querySelectorAll("button")) {
    button.addEventListener("click", () => setReviewRating(Number(button.dataset.value)));
  }
  el("p-reviews-toggle").addEventListener("click", () => {
    const expanded = el("p-reviews-toggle").getAttribute("aria-expanded") === "true";
    setReviewsOpen(!expanded);
  });
}
el("f-delivery").addEventListener("change", toggleAddressField);
el("f-phone").addEventListener("blur", () => {
  const raw = el("f-phone").value.trim();
  if (!raw) return;
  const national = normalizeRuPhone(raw);
  if (national && !phoneLooksPlaceholder(national)) {
    el("f-phone").value = formatRuPhone(raw);
    el("f-phone").removeAttribute("aria-invalid");
  }
});
el("f-phone").addEventListener("input", () => {
  el("f-phone").removeAttribute("aria-invalid");
});
el("modal").addEventListener("click", (e) => {
  if (e.target === el("modal")) closeCheckout();
});

el("product").addEventListener("click", (e) => {
  if (e.target === el("product")) closeProduct();
});
el("p-minus").addEventListener("click", () => setProductQty(-1));
el("p-plus").addEventListener("click", () => setProductQty(1));
el("p-vacuum-btn").addEventListener("click", () => {
  const text = el("p-vacuum-text");
  text.hidden = !text.hidden;
  el("p-vacuum-btn").classList.toggle("open", !text.hidden);
});
el("p-add").addEventListener("click", () => {
  if (!productItem) return;
  if (productItem.stock === 0) return;
  if (!productItem.price_rub) {
    window.open(botLink(productItem), "_blank", "noopener");
    return;
  }
  addToCart(productItem, 1);
  closeProduct();
  openDrawer();
});
// Пробники больше не отдельным блоком: кнопка на первом экране ведёт
// в каталог с уже выбранным разделом «Пробники».
const heroSamples = el("hero-samples");
if (heroSamples) {
  heroSamples.addEventListener("click", (event) => {
    event.preventDefault();
    goal("hero_samples");
    state.type = "Пробники";
    state.cat = "";
    state.q = "";
    const search = el("q");
    if (search) search.value = "";
    render();
    const catalog = el("catalog");
    if (catalog) catalog.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}
el("clear-cart").addEventListener("click", () => {
  if (!cartRows().length) return;
  cart = {};
  saveCart();
  renderCart();
});
el("filters-toggle").addEventListener("click", openFilters);
el("close-filters").addEventListener("click", () => closeFilters());
el("filters-done").addEventListener("click", () => closeFilters());
el("filters-reset").addEventListener("click", () => {
  state.type = "";
  state.cat = "";
  syncFilters();
});
el("filters-sheet").addEventListener("click", (event) => {
  if (event.target === el("filters-sheet")) closeFilters();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeProduct();
    closeCheckout();
    closeDrawer();
    closeFilters();
  }
});

load();

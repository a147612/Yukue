// ゆくえ 桌面小工具，用免費的 Scriptable App 執行。
// 這段程式裡有你專屬的連結，不要分享給別人。連結只能記一筆、看這個月的數字和常記的幾筆，
// 在ゆくえ的「設定 › Claude 和捷徑」刪掉它，這個小工具就看不到資料了。
const LINK = '__LINK__';
// 中的和大的有常記的按鈕，點哪個就帶著它打開「記一筆」捷徑，看過再送出。其他地方點了就記新的一筆。
// 中的想看每天的圓點，長按小工具選「編輯」，在 Parameter 填「月曆」。
const TAP = 'shortcuts://run-shortcut?name=' + encodeURIComponent('記一筆');
const tapWith = (text) => `${TAP}&input=text&text=${encodeURIComponent(text)}`;

const ink = Color.dynamic(new Color('#17191B'), new Color('#F2F4F5'));
const soft = Color.dynamic(new Color('#5E666C'), new Color('#9AA3A9'));
const ground = Color.dynamic(new Color('#FBFCFC'), new Color('#1B1E21'));
const field = Color.dynamic(new Color('#EDF0F1'), new Color('#2A2E32'));
const warn = Color.dynamic(new Color('#C4321C'), new Color('#FF8A70'));
const money = (n) => String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+$)/g, ',');

// 要顯示的字和數字都由ゆくえ給，以後改說法不用重貼這段程式。
// 沒網路的時候，顯示上一次拿到的。
async function load() {
  const files = FileManager.local(), path = files.joinPath(files.documentsDirectory(), 'yukue-widget-2.json');
  try {
    const r = new Request(LINK);
    r.timeoutInterval = 12;
    const t = await r.loadJSON();
    if (t.error) return { error: t.error };
    files.writeString(path, JSON.stringify(t));
    return t;
  } catch {
    return files.fileExists(path) ? { ...JSON.parse(files.readString(path)), old: true } : { error: '連不上網路' };
  }
}

function put(to, text, font, color = ink) {
  const t = to.addText(text);
  t.font = font;
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.5;
  return t;
}

function numbers(to, t, small) {
  // 超支的時候，字和數字都換成紅色。
  put(to, t.title, t.over ? Font.semiboldSystemFont(13) : Font.systemFont(13), t.over ? warn : soft);
  put(to, money(t.amount), t.over ? Font.regularRoundedSystemFont(40) : Font.lightRoundedSystemFont(40), t.over ? warn : ink);
  if (small) to.addSpacer(); else to.addSpacer(16);
  if (t.now) put(to, t.now, Font.mediumSystemFont(14));
  // 小的放不下兩件事，先說比較要緊的。
  const more = [t.old && '沒網路，這是上次的', t.waiting && `${t.waiting} 筆等你確認`, `離月底 ${t.daysLeft} 天`].filter(Boolean);
  put(to, more.slice(0, small || t.old ? 1 : 2).join('，'), Font.systemFont(12), soft);
}

// 這個月每一天花了多少：圓越大花越多，空心是沒花錢。
function calendar(to, t) {
  const size = 18, count = new Date(new Date().getFullYear(), t.month, 0).getDate(), first = (t.weekday - (t.day - 1) % 7 + 7) % 7;
  const top = Math.max(1, ...[...t.days].sort((a, b) => a - b).slice(0, Math.ceil(t.days.length * 0.9)));
  for (let week = 0; week * 7 - first < count; week++) {
    const row = to.addStack();
    for (let i = 0; i < 7; i++) {
      const day = week * 7 + i - first + 1, cell = row.addStack();
      cell.size = new Size(size + 3, size + 1);
      cell.centerAlignContent();
      if (day < 1 || day > count) continue;
      const spent = t.days[day - 1], later = day > t.day;
      const image = cell.addImage(SFSymbol.named(spent ? 'circle.fill' : 'circle').image);
      const side = later ? 3 : spent ? 5 + Math.min(1, Math.sqrt(spent / top)) * (size - 6) : 6;
      image.imageSize = new Size(side, side);
      image.tintColor = later ? soft : ink;
    }
  }
}

function button(to, width, height, back, url) {
  const s = to.addStack();
  s.size = new Size(width, height);
  s.cornerRadius = height / 2;
  s.backgroundColor = back;
  s.centerAlignContent();
  s.setPadding(0, 12, 0, 12);
  s.url = url;
  return s;
}

function addNew(to, width, height) {
  const s = button(to, width, height, ink, TAP);
  put(s, '＋ 記一筆', Font.mediumSystemFont(13), ground);
}

function addKnown(to, q, width, height) {
  const s = button(to, width, height, field, tapWith(`${q.name} ${q.amount}`));
  put(s, q.name.length > 9 ? q.name.slice(0, 8) + '…' : q.name, Font.systemFont(13));
  s.addSpacer();
  put(s, money(q.amount), Font.mediumRoundedSystemFont(13));
}

// 中的右邊：常記的三個，和記新的一筆。
function buttons(to, t) {
  to.spacing = 5;
  for (const q of t.quick.slice(0, 3)) addKnown(to, q, 142, 27);
  addNew(to, 142, 27);
}

// 大的下面：常記的四個，兩個一排。
function grid(to, t) {
  for (let i = 0; i < t.quick.length; i += 2) {
    const row = to.addStack();
    row.spacing = 8;
    for (const q of t.quick.slice(i, i + 2)) addKnown(row, q, 150, 38);
    to.addSpacer(8);
  }
  addNew(to, 308, 40);
}

function build(t, family) {
  const w = new ListWidget();
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  w.url = TAP;
  if (t.error) {
    put(w, 'ゆくえ', Font.mediumSystemFont(14));
    const m = w.addText(t.error);
    m.font = Font.systemFont(12);
    m.minimumScaleFactor = 0.6;
    return w;
  }
  const white = Color.white(), short = t.title.replace('這個月', '');
  if (family === 'accessoryInline') { put(w, `${short} ${money(t.amount)}`, Font.systemFont(14), white); return w; }
  if (family === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true;
    const a = put(w, t.now ? '今天' : short, Font.systemFont(10), white), b = put(w, t.now ? (t.today < 0 ? '−' : '') + money(t.today) : money(t.amount), Font.semiboldRoundedSystemFont(17), white);
    a.centerAlignText();
    b.centerAlignText();
    return w;
  }
  if (family === 'accessoryRectangular') {
    put(w, t.title, Font.systemFont(12), white);
    put(w, money(t.amount), Font.semiboldRoundedSystemFont(24), white);
    put(w, t.now || `離月底 ${t.daysLeft} 天`, Font.systemFont(12), white);
    return w;
  }
  w.backgroundColor = ground;
  w.setPadding(16, 16, 14, 14);
  if (family === 'small') { numbers(w, t, true); return w; }
  const dots = family === 'large' || (args.widgetParameter ?? '').trim() === '月曆' || !t.quick?.length;
  const row = w.addStack(), left = row.addStack();
  left.layoutVertically();
  numbers(left, t);
  row.addSpacer();
  const right = row.addStack();
  right.layoutVertically();
  if (dots) calendar(right, t); else buttons(right, t);
  if (family === 'large') { w.addSpacer(); grid(w, t); }
  return w;
}

const widget = build(await load(), config.widgetFamily || 'medium');
if (config.runsInWidget || config.runsInAccessoryWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();

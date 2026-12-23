// ゆくえ 桌面小工具，用免費的 Scriptable App 執行。
// 這段程式裡有你專屬的連結，不要分享給別人。連結只能記一筆和看今天的數字，
// 在ゆくえ的「設定 › Claude 和捷徑」刪掉它，這個小工具就看不到資料了。
const LINK = '__LINK__';
// 點小工具要打開什麼。預設是「記一筆」捷徑。
const TAP = 'shortcuts://run-shortcut?name=' + encodeURIComponent('記一筆');

const ink = Color.dynamic(new Color('#17191B'), new Color('#F2F4F5'));
const soft = Color.dynamic(new Color('#5E666C'), new Color('#9AA3A9'));
const ground = Color.dynamic(new Color('#FBFCFC'), new Color('#1B1E21'));
const money = (n) => String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+$)/g, ',');
const signed = (n) => (n < 0 ? '−' : '') + money(n);

// 沒網路的時候，顯示上一次拿到的數字。
async function load() {
  const files = FileManager.local(), path = files.joinPath(files.documentsDirectory(), 'yukue-widget.json');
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
  put(to, t.planned ? '這個月還能花' : '這個月花了', Font.systemFont(13), soft);
  put(to, signed(t.left), Font.lightRoundedSystemFont(40));
  if (small) to.addSpacer(); else to.addSpacer(16);
  if (t.planned) put(to, t.today < 0 ? `今天多花了 ${money(t.today)}` : `今天還能花 ${money(t.today)}`, Font.mediumSystemFont(14));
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
  const white = Color.white();
  if (family === 'accessoryInline') { put(w, `${t.planned ? '還能花' : '花了'} ${signed(t.left)}`, Font.systemFont(14), white); return w; }
  if (family === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true;
    const a = put(w, t.planned ? '今天' : '花了', Font.systemFont(10), white), b = put(w, signed(t.planned ? t.today : t.left), Font.semiboldRoundedSystemFont(17), white);
    a.centerAlignText();
    b.centerAlignText();
    return w;
  }
  if (family === 'accessoryRectangular') {
    put(w, t.planned ? '這個月還能花' : '這個月花了', Font.systemFont(12), white);
    put(w, signed(t.left), Font.semiboldRoundedSystemFont(24), white);
    if (t.planned) put(w, `今天 ${signed(t.today)}`, Font.systemFont(12), white);
    return w;
  }
  w.backgroundColor = ground;
  w.setPadding(16, 16, 14, 14);
  if (family === 'small') { numbers(w, t, true); return w; }
  const row = w.addStack(), left = row.addStack();
  left.layoutVertically();
  numbers(left, t);
  row.addSpacer();
  const right = row.addStack();
  right.layoutVertically();
  calendar(right, t);
  return w;
}

const widget = build(await load(), config.widgetFamily || 'medium');
if (config.runsInWidget || config.runsInAccessoryWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();

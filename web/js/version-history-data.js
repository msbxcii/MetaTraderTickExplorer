// v134: Version History data, newest first. Format: version -> updates.
// Each update: t/b = English title + bullet lines, fa = the same update in Persian (t + b).
// The Persian bullet list may be shorter than the English one (some lines are merged).
window.VERSION_HISTORY = [
  {
    v: "6.3.1",
    updates: [
      { t: "Fix incomplete database compaction", b: [
        "Compaction of some databases, such as EURUSD, stopped partway and the remaining data was never compressed",
        "Tiny floating-point errors in prices no longer prevent candles from being compressed",
        "A compaction pass now continues from where it stopped, and the backlog is processed much faster",
        "A warning is logged if any data has to remain uncompressed",
      ], fa: { t: "رفع مشکل ناقص ماندن فشرده‌سازی دیتابیس", b: [
        "فشرده‌سازی برخی دیتابیس‌ها مانند EURUSD نیمه‌کاره می‌ماند و بقیه داده‌ها هرگز فشرده نمی‌شدند",
        "خطاهای اعشاری بسیار ریز در قیمت دیگر مانع فشرده شدن کندل‌ها نمی‌شوند",
        "فشرده‌سازی اکنون از همان جایی که متوقف شده ادامه می‌یابد و با سرعت بسیار بیشتری انجام می‌شود",
        "اگر بخشی از داده‌ها فشرده‌نشده باقی بماند ، هشدار آن در لاگ ثبت می‌شود",
      ] } },
      { t: "Reduce the database file size on disk", b: [
        "The database file now actually shrinks on disk after compaction",
        "An older database file that cannot release free space gradually is rebuilt once, when enough of it is empty",
        "The compaction log now also shows the real file size on disk",
      ], fa: { t: "کاهش واقعی حجم فایل دیتابیس", b: [
        "پس از فشرده‌سازی ، حجم فایل دیتابیس روی دیسک نیز واقعاً کم می‌شود",
        "فایل‌های قدیمی که امکان آزادسازی تدریجی فضا را ندارند ، در صورت داشتن فضای خالی کافی یک بار بازسازی می‌شوند",
        "در لاگ فشرده‌سازی ، اندازه واقعی فایل روی دیسک نیز نمایش داده می‌شود",
      ] } },
      { t: "Fixes", b: [
        "Database Upgrade no longer fails because of tiny floating-point errors in prices",
      ], fa: { t: "رفع اشکال", b: [
        "پنجره Database Upgrade دیگر به دلیل خطاهای اعشاری بسیار ریز در قیمت با شکست مواجه نمی‌شود",
      ] } },
      { t: "Note for EURUSD users", b: [
        "Just keep the app on EURUSD for 3 to 5 minutes; its database shrinks automatically",
        "The result appears in the log; (continuing) means it is still running",
        "Log example: Compaction: 1,419 block(s), file 443.6 MB -> 252.1 MB (on disk 252.1 MB), 8.94s of work",
      ], fa: { t: "نکته برای کاربران EURUSD", b: [
        "کافی است برنامه ۳ الی ۵ دقیقه روی نماد EURUSD بماند تا حجم دیتابیس آن خودکار کم شود",
        "نتیجه در لاگ دیده می‌شود ؛ عبارت continuing یعنی کار هنوز ادامه دارد",
        "نمونه لاگ : Compaction: 1,419 block(s), file 443.6 MB -> 252.1 MB (on disk 252.1 MB), 8.94s of work",
      ] } },
    ],
  },
  {
    v: "6.3.0",
    updates: [
      { t: "Add saved accounts to Replay Trading", b: [
        "Several practice accounts can now be created in Replay, and each one can be selected, renamed, archived or deleted",
        "The settings and closed trade results of every account are saved to disk, separately for each broker server",
        "Open positions and pending orders are not saved",
        "The Reset button no longer erases anything; the current account is archived and a new one with the same settings is created",
        "An archived account cannot be traded until it is restored",
        "The start balance of an account cannot be changed after its first result is recorded",
      ], fa: { t: "افزودن حساب‌های ماندگار در Replay Trading", b: [
        "اکنون میتوان در Replay چند حساب تمرینی ساخت و آن‌ها را انتخاب ، تغییر نام ، آرشیو یا حذف کرد",
        "تنظیمات و نتایج معاملات بسته شده هر حساب روی دیسک ذخیره می‌شود و برای هر سرور بروکر جداگانه است",
        "پوزیشن‌های باز و سفارش‌های Pending ذخیره نمی‌شوند",
        "دکمه Reset اکنون چیزی را پاک نمی‌کند ؛ حساب فعلی آرشیو شده و حساب جدیدی با همان تنظیمات ساخته می‌شود",
        "حساب آرشیو شده تا زمان Restore قابل معامله نیست",
        "پس از ثبت اولین نتیجه ، موجودی اولیه حساب قابل تغییر نیست",
      ] } },
      { t: "Improve the Replay trade History", b: [
        "In Replay, the filters Current session, Last week, Last month, Last 3 months and All were added, with an Except current session option",
        "Outside Replay, the History tab can switch between Real and Replay trades and show the results of each account",
        "Every partial close is recorded immediately",
        "In Replay, the Daily DrawDown limit is now Session DrawDown and counts only the loss of the current session",
      ], fa: { t: "بهبود History معاملات Replay", b: [
        "در حالت Replay فیلترهای Current session ، Last week ، Last month ، Last 3 months و All اضافه شد ، همراه با گزینه Except current session",
        "خارج از Replay نیز میتوان در تب History بین معاملات Real و Replay جابجا شد و نتایج هر حساب را دید",
        "هر بستن بخشی از حجم (Partial Close) بلافاصله ثبت می‌شود",
        "در Replay ، محدودیت Daily DrawDown به Session DrawDown تغییر کرد و فقط ضرر همان سشن را حساب می‌کند",
      ] } },
      { t: "Fill the Trade Template automatically in the Journal", b: [
        "A Click Here tag was added to the Trade Template; click it and then an Entry Point to link the trade to the template",
        "After the trade is closed, the empty Direction, Result and Reward fields are filled automatically",
        "The TP Point and SL Point tags were removed, and only Entry Point remains",
      ], fa: { t: "تکمیل خودکار Trade Template در ژورنال", b: [
        "در Trade Template یک تگ Click Here اضافه شد ؛ با کلیک روی آن و سپس روی Entry Point ، معامله به Trade Template متصل می‌شود",
        "پس از بسته شدن معامله ، مقادیر خالی «جهت» ، «نتیجه» و «ریوارد» به صورت خودکار پر می‌شوند",
        "تگ‌های TP Point و SL Point حذف شدند و فقط Entry Point باقی مانده است",
      ] } },
      { t: "Improve the Journal lines and the writing hints", b: [
        "Alt+J hides or shows the Journal lines in the writing view",
        "A Journal line is moved only in the writing view, by dragging the circle at its top; dragging the body of the line pans the chart",
        "An empty journal shows a short guide for @, / and right click",
      ], fa: { t: "بهبود خطوط ژورنال و راهنمای نوشتن", b: [
        "با Alt+J میتوان خطوط ژورنال را در نمای نوشتن مخفی یا آشکار کرد",
        "جابجایی خط ژورنال فقط در نمای نوشتن و با کشیدن دایره بالای آن انجام می‌شود ؛ کشیدن بدنه خط ، چارت را جابجا می‌کند",
        "در ژورنال خالی ، راهنمای کوتاهی برای @ ، / و کلیک راست نمایش داده می‌شود",
      ] } },
      { t: "Fixes", b: [
        "When the symbol is changed in Replay, the profit and loss of open trades are now calculated with the specifications of their own symbol",
        "In Replay on the Range timeframe, sessions that have not been reached yet are no longer drawn",
      ], fa: { t: "رفع اشکال", b: [
        "با تغییر نماد در Replay ، سود و ضرر معاملات باز اکنون با مشخصات نماد خودشان محاسبه می‌شود",
        "در Replay روی تایم‌فریم Range ، سشن‌هایی که هنوز به آن‌ها نرسیده‌اید دیگر رسم نمی‌شوند",
      ] } },
    ],
  },
  {
    v: "6.2.1",
    updates: [
      { t: "Add an average mode to the Range candle size", b: [
        "The Range candle size can now be chosen based on the average candle size of the previous day",
        "In markets without a daily break, such as Bitcoin, the reference is the previous week",
        "In this mode, the timeframe button is shown as R~5m",
      ], fa: { t: "افزودن حالت میانگین در اندازه کندل رنج", b: [
        "اندازه کندل رنج اکنون میتواند براساس میانگین اندازه کندل های روز قبل انتخاب شود",
        "در بازارهای بدون وقفه روزانه مانند بیت کوین  ، مبنا هفته قبل است",
        "دکمه تایم‌فریم در این حالت به شکل R~5m نمایش داده می‌شود",
      ] } },
      { t: "Show the initial Stop Loss and the reward in R on a trade", b: [
        "From now on, when a closed trade is shown on the chart, its initial Stop Loss is drawn as a red dashed line with its price label",
        "Older trades, whose history only has the Entry Point and the Close Point, are shown as before",
        "A winning trade also shows its reward in R, above the box for a Long trade and below it for a Short trade",
      ], fa: { t: "نمایش حدضرر اولیه و سود برحسب R برای معامله", b: [
        "ازین به بعد هنگام نمایش یک معامله بسته شده روی چارت ، Stop Loss اولیه آن به صورت خط‌چین قرمز همراه برچسب قیمت رسم می‌شود",
        "معاملات قدیمی که تاریخچه آن فقط شامل Entry point - Close Point است به صورت قدیمی نشان داده میشوند",
        "معامله سودده ، مقدار سود بر حسب R را هم نشان می‌دهد ؛ برای معامله Long بالای باکس و برای Short زیر آن",
      ] } },
      { t: "Copy text and tags in the Journal with Alt+drag", b: [
        "Holding Alt while dragging a selected text or a tag copies it",
      ], fa: { t: "کپی متن و تگ در ژورنال با Alt+drag", b: [
        "با نگه داشتن Alt هنگام کشیدن متن انتخاب شده یا تگ ، کپی انجام می‌شود",
      ] } },
      { t: "Use the symbol price precision", b: [
        "The price scale of the main chart and of Multi-Chart panels now uses the number of decimals of the symbol",
      ], fa: { t: "استفاده از دقت قیمت نماد", b: [
        "محور قیمت چارت اصلی و پنل‌های Multi-Chart اکنون از تعداد اعشار همان نماد استفاده می‌کند",
      ] } },
      { t: "Improve the Ruler", b: [
        "The start point of the Ruler now snaps to the nearest candle, like the crosshair",
        "The vertical line of the start point leaves a gap above the High and below the Low of its candle",
        "When the Fibonacci levels are too crowded for their labels, only the 50% line is drawn",
      ], fa: { t: "بهبود Ruler", b: [
        "نقطه شروع Ruler اکنون مانند کراس‌هیر به نزدیک‌ترین کندل می‌چسبد",
        "خط عمودی نقطه شروع ، بالای High و زیر Low کندل خود فاصله می‌گذارد",
        "وقتی سطوح فیبوناچی برای نمایش برچسب‌ها بیش از حد فشرده باشند ، فقط خط ۵۰٪ رسم می‌شود",
      ] } },
      { t: "Fixes", b: [
        "On a Range panel, the Entry Point of a trade opened from another panel no longer appears ahead of the forming candle in the empty part of the chart",
      ], fa: { t: "رفع اشکال", b: [
        "در پنل Range ، نقطه Entry Point معامله‌ای که از پنل دیگری باز شده ، دیگر جلوتر از کندل در حال شکل‌گیری و در فضای خالی چارت قرار نمی‌گیرد",
      ] } },
    ],
  },
  {
    v: "6.2.0",
    updates: [
      { t: "Add Fixed Range candles (Range timeframe)", b: [
        "A new Range timeframe was added, shown with an R icon in the timeframe row; every candle has the same size in points from High to Low (an up candle closes at its High, a down candle closes at its Low) and the next candle opens where the previous one closed",
        "A range candle has no fixed duration, and the time axis shows the start time of the candle",
        "Range candles take no disk space: they are built on demand from the stored 1s candles, so the database is not changed and no upgrade is needed",
        "A new series starts at the beginning of each market session (after a gap of 30 minutes or more in the data) and every Saturday for 24/7 markets",
        "Range works on the main chart and on Multi-Chart panels, with Replay, Jump to Time, Ruler, Journal Points and the crosshair that is synced between panels",
        "Market Profile is not drawn on a Range candle, and the candle countdown shows only the price because a range candle has no close time",
      ], fa: { t: "افزودن کندل‌های Fixed Range (تایم‌فریم Range)", b: [
        "تایم‌فریم جدید Range با آیکن R در ردیف تایم‌فریم‌ها اضافه شد ؛ همه کندل‌ها از High تا Low اندازه یکسانی بر حسب پوینت دارند (کندل صعودی روی High و کندل نزولی روی Low بسته می‌شود) و کندل بعدی از جایی باز می‌شود که کندل قبلی بسته شده است",
        "کندل Range مدت ثابتی ندارد و محور زمان ، زمان شروع کندل را نشان میدهد",
        "کندل‌های Range فضای دیسک نمی‌گیرند : هنگام نیاز از کندل‌های ذخیره شده 1s ساخته می‌شوند ، بنابراین دیتابیس تغییر نمی‌کند و نیازی به ارتقاء نیست",
        "در ابتدای هر سشن بازار (پس از هر وقفه ۳۰ دقیقه یا بیشتر در داده) و برای بازارهای ۲۴ ساعته در هر شنبه ، یک رشته جدید از کندل‌ها شروع می‌شود",
        "Range روی چارت اصلی و پنل‌های Multi-Chart کار می‌کند ، همراه با Replay ، Jump to Time ، Ruler ، نقطه‌های ژورنال و کراس‌هیر همگام بین پنل‌ها",
        "Market Profile روی کندل Range رسم نمی‌شود و شمارش معکوس کندل فقط قیمت را نشان می‌دهد ، چون کندل Range زمان بسته شدن ندارد",
      ] } },
      { t: "Change the Range size", b: [
        "In the timeframe settings panel (gear button) a new Range group has an input box for the size in points; type a whole number from 1 to 100000 and press Enter to apply it",
        "The default size is 250 points and your size is saved on your system",
        "When the size changes, every panel that shows the old Range moves to the new one at once, and the memory of the old size is freed",
        "A wrong value is refused and the previous size is restored",
        "The Range timeframe is shown in the main row by default; it can be hidden like every other timeframe",
        "In the Timeframes tab of an object, one Range row controls the visibility for every Range size",
      ], fa: { t: "تغییر اندازه Range", b: [
        "در پنل تنظیمات تایم‌فریم (دکمه چرخ‌دنده) گروه جدید Range یک کادر ورودی برای اندازه بر حسب پوینت دارد ؛ یک عدد صحیح از ۱ تا 100000 بنویسید و Enter بزنید تا اعمال شود",
        "اندازه پیش‌فرض ۲۵۰ پوینت است و اندازه انتخابی شما روی سیستم ذخیره می‌شود",
        "با تغییر اندازه ، همه پنل‌هایی که Range قبلی را نشان می‌دادند بلافاصله به Range جدید می‌روند و حافظه اندازه قبلی آزاد می‌شود",
        "مقدار نادرست پذیرفته نمی‌شود و اندازه قبلی برمی‌گردد",
        "تایم‌فریم Range به صورت پیش‌فرض در ردیف اصلی نمایش داده می‌شود و مانند بقیه تایم‌فریم‌ها قابل مخفی شدن است",
        "در تب Timeframes هر آبجکت ، یک ردیف Range نمایش آبجکت را برای همه اندازه‌های Range کنترل می‌کند",
      ] } },
      { t: "Add the Speed window for Range candles", b: [
        "When a panel shows the Range timeframe, a new icon appears at the bottom, left of the Sync lock; clicking it shows small columns at the bottom of that panel",
        "Each column belongs to one Range candle and its height is the number of seconds that candle took to form; the forming candle is counted from its open time until now",
        "A pause as long as a market closure is not counted as a speed, so no column is drawn for it",
        "The columns use the Canvas Text color and are drawn together with the candles, so they never move or jitter when a candle closes in Live or in fast Replay",
        "Nothing is created while the icon is off or the panel is not on Range, so it uses no system resources",
      ], fa: { t: "افزودن پنجره Speed برای کندل‌های Range", b: [
        "وقتی پنلی تایم‌فریم Range را نشان می‌دهد ، یک آیکن جدید در پایین سمت چپ قفل Sync ظاهر می‌شود ؛ با کلیک روی آن ، ستون‌های کوچکی در پایین همان پنل نمایش داده می‌شود",
        "هر ستون مربوط به یک کندل Range است و ارتفاع آن تعداد ثانیه‌هایی است که ساخته شدن آن کندل طول کشیده است ؛ برای کندل در حال شکل‌گیری ، از زمان باز شدن تا اکنون شمرده می‌شود",
        "وقفه‌ای به اندازه تعطیلی بازار به عنوان سرعت حساب نمی‌شود و برای آن ستونی رسم نمی‌شود",
        "رنگ ستون‌ها از Canvas Text گرفته می‌شود و همراه کندل‌ها رسم می‌شوند ، بنابراین هنگام بسته شدن کندل در Live یا Replay سریع ، جابجا نمی‌شوند و نمی‌لرزند",
        "تا وقتی آیکن خاموش است یا پنل روی Range نیست ، چیزی ساخته نمی‌شود و منابع سیستمی مصرف نمی‌شود",
      ] } },
      { t: "Add a Range box to Sessions", b: [
        "The Sessions table has a new Range column with a tick box for each session",
        "A ticked session is drawn as a box from the highest high to the lowest low of the candles inside the session, instead of a full-height band; it is recalculated every time in Live and in Replay",
        "The Range tick is kept in the app while it runs and is not saved in a Sessions preset; loading a preset keeps the ticks by session name",
        "A new built-in Asia session (17:00 to 01:00 New York time) was added",
      ], fa: { t: "افزودن Range box به سشن‌ها", b: [
        "جدول Sessions ستون جدید Range دارد که برای هر سشن یک کادر تیک دارد",
        "سشن تیک خورده به جای نوار تمام‌قد ، به صورت یک باکس از بالاترین High تا پایین‌ترین Low کندل‌های داخل سشن رسم می‌شود ؛ این باکس در Live و Replay هر بار دوباره محاسبه می‌شود",
        "تیک Range تا زمان اجرای برنامه در برنامه نگه داشته می‌شود و در پریست Sessions ذخیره نمی‌شود ؛ با بارگذاری پریست ، تیک‌ها بر اساس نام سشن حفظ می‌شوند",
        "سشن داخلی جدید Asia (از ۱۷:۰۰ تا ۰۱:۰۰ به وقت نیویورک) اضافه شد",
      ] } },
      { t: "Show the Live Balance and Equity in the Trade panel", b: [
        "Balance and Equity are now shown under the risk box of the Trade panel in Live mode",
        "The Hide button replaces both numbers with $$$ and the same button (Show) brings them back",
        "The hidden state is kept only in memory, so the numbers are shown again at the next start",
        "Equity is green when it is above the balance and red when it is below",
      ], fa: { t: "نمایش Balance و Equity زنده در پنل Trade", b: [
        "در حالت Live اکنون  Balance و Equity زیر کادر تعیین ریسک نمایش داده می‌شود",
        "دکمه Hide هر دو عدد را با $$$ جایگزین می‌کند و همان دکمه (Show) آن‌ها را برمی‌گرداند",
        "حالت مخفی فقط در حافظه نگه داشته می‌شود ، بنابراین در استارت بعدی اعداد دوباره نمایش داده می‌شوند",
        "Equity وقتی بالاتر از Balance باشد سبز و وقتی پایین‌تر باشد قرمز است",
      ] } },
      { t: "Improve the crosshair labels of synced panels", b: [
        "On the panels that are not under the mouse, the price label of the synced crosshair is filled with the chart background, so the main panel is easy to tell apart",
        "The panel under the mouse keeps its old labels",
      ], fa: { t: "بهبود برچسب‌های کراس‌هیر پنل‌های همگام", b: [
        "در پنل‌هایی که ماوس روی آن‌ها نیست ، برچسب قیمت کراس‌هیر با رنگ پس‌زمینه چارت پر می‌شود تا پنل اصلی مشخص شود",
        "پنلی که ماوس روی آن است برچسب‌های قدیمی خود را حفظ می‌کند",
      ] } },
      { t: "Improve Auto Fit and Replay objects", b: [
        "Auto Fit is now turned on again when you return to the present, with the End button or when you leave Replay, after the move has ended",
        "An object of Replay that is ahead of the playhead is temporarily not listed in the Object Tree, so it cannot be clicked or used with Jump",
      ], fa: { t: "بهبود Auto Fit و آبجکت‌های Replay", b: [
        "Auto Fit اکنون هنگام بازگشت به زمان حال با دکمه End یا خروج از Replay ، پس از پایان حرکت ، دوباره روشن می‌شود",
        "آبجکت Replay که جلوتر از نشانگر است ، موقتا در Object Tree نمایش داده نمی‌شود ، بنابراین کلیک یا Jump روی آن ممکن نیست",
      ] } },
      { t: "Minor changes", b: [
        "A Range timeframe that no panel shows is freed from memory at once",
      ], fa: { t: "تغییرات جزئی", b: [
        "تایم‌فریم Range که هیچ پنلی آن را نشان نمی‌دهد بلافاصله از حافظه آزاد می‌شود",
      ] } },
    ],
  },
  {
    v: "6.1.0",
    updates: [
      { t: "Much smaller candle database (compressed storage)", b: [
        "The 1s, 5s and 15s candles are now stored in compressed blocks, so a symbol database becomes about 90% smaller",
        "Nothing is lost: a comparison is made before the new file replaces the old one",
        "Candles of the last 2 days stay in the normal tables, so live recording is not slowed down; older candles are packed in the background",
        "An old database is converted only after you agree, then the old file is kept as a backup and is deleted only with the delete button in Setting / Configuration",
        "If the conversion fails or the disk space is not enough, the old database keeps working unchanged",
        "New versions of the app read the old database, but older versions of the app do not recognise the new database",
      ], fa: { t: "کاهش چشمگیر حجم دیتابیس کندل ها (ذخیره سازی فشرده)", b: [
        "کندل های 1s و 5s و 15s اکنون در بلوک های فشرده ذخیره می شوند و حجم دیتابیس هر نماد حدود ۹۰ درصد کمتر می شود",
        "هیچ چیزی از دست نمی رود: پیش از جایگزین شدن فایل جدید با فایل قدیمی مقایسه انجام میشود",
        "کندل های ۲ روز اخیر در جدول های معمولی می مانند تا ثبت زنده کند نشود و کندل های قدیمی تر در پس زمینه فشرده می شوند",
        "دیتابیس قدیمی فقط پس از موافقت شما تبدیل می شود سپس فایل قدیمی به عنوان پشتیبان می ماند و فقط با دکمه حذف در Setting / Configuration پاک می شود",
        "اگر تبدیل شکست بخورد یا فضای دیسک کافی نباشد ، دیتابیس قدیمی بدون تغییر به کار خود ادامه می دهد",
        "نسخه های جدید ، دیتابیس قدیمی را میخوانند اما نسخه های قدیمی دیتابیس جدید را نمیشناسند",
      ] } },
      { t: "Add a Database Upgrade window", b: [
        "A new window opens before the app starts when an old-format database is found; it has 3 steps: Why upgrade, Your databases and Finish",
        "Each database is shown with its symbol, size, date range and a tag (Old Format or Upgraded); you can upgrade one database, or tick several and they are converted one after another",
        "The progress of the running conversion is shown, and the window cannot be closed until the conversion ends",
        "Set later keeps working with the old format; Don't ask again stops the window for a database you want to leave as it is",
        "After the conversion, the old database file is moved to output/data/old and is deleted only when you ask and confirm",
        "In Setting / Configuration, the Delete old database backup button removes the backups",
        "If you stopped the upgrade with Don't ask again, you can go to Setting / Configuration and use Show database upgrade at next start to see the Database Upgrade window again at the next start",
      ], fa: { t: "افزودن پنجره ارتقاء دیتابیس (Database Upgrade)", b: [
        "اگر دیتابیس با فرمت قدیمی پیدا شود ، پیش از اجرای برنامه یک پنجره جدید با ۳ مرحله (Why upgrade ، Your databases ، Finish) باز می‌شود",
        "هر دیتابیس با نماد ، حجم ، بازه تاریخ و برچسب (Old Format یا Upgraded) نمایش داده می‌شود ؛ می‌توانید یک دیتابیس را ارتقاء دهید یا چند دیتابیس را تیک بزنید تا به ترتیب تبدیل شوند",
        "پیشرفت تبدیل در حال اجرا نمایش داده می‌شود و تا پایان تبدیل امکان بستن پنجره وجود ندارد",
        "گزینه Set later با فرمت قدیمی به کار ادامه می‌دهد ؛ گزینه Don't ask again برای دیتابیسی که می‌خواهید همان‌طور بماند پنجره را دیگر نمایش نمی‌دهد",
        "پس از تبدیل ، فایل دیتابیس قدیمی به پوشه output/data/old منتقل می‌شود و فقط با درخواست و تایید شما پاک می‌شود",
        "در Setting / Configuration دکمه Delete old database backup پشتیبان‌ها را پاک می‌کند",
        "در صورتیکه با گزینه Don't ask again ارتقاء را متوقف کرده باشید ، با رفتن به Setting / Configuration با گزینه  Show database upgrade at next start میتوانید پنجره ارتقاء دیتابیس را مجدد در استارت بعدی مشاهده کنید",
      ] } },
      { t: "Add virtual timeframes and a timeframe visibility panel", b: [
        "New timeframes 3m, 10m, 30m, 2h, 3h, 6h, 8h, 12h, 1w and 1M were added; they take no extra disk space and are built on demand from the stored timeframes",
        "A gear button at the end of the timeframe row opens a panel grouped by Seconds, Minutes, Hours and Days+, where every timeframe (stored or virtual) can be shown in or hidden from the main row",
        "The live candle of a virtual timeframe is built only while a panel is showing it, so unused timeframes use no system resources",
        "Moving the Replay playhead on 1w, 1M and the hour timeframes is now much lighter and still exact to the second",
      ], fa: { t: "افزودن تایم‌فریم‌های مجازی و پنل نمایش تایم‌فریم‌ها", b: [
        "تایم‌فریم‌های جدید 3m ، 10m ، 30m ، 2h ، 3h ، 6h ، 8h ، 12h ، 1w و 1M اضافه شد ؛ این تایم‌فریم‌ها فضای دیسک اضافه نمی‌گیرند و هنگام نیاز از تایم‌فریم‌های ذخیره شده ساخته می‌شوند",
        "یک دکمه چرخ‌دنده در انتهای ردیف تایم‌فریم ، پنلی با دسته‌بندی Seconds ، Minutes ، Hours و Days+ باز می‌کند که در آن هر تایم‌فریم (ذخیره شده یا مجازی) را می‌توان در ردیف اصلی نمایش داد یا مخفی کرد",
        "کندل زنده تایم‌فریم مجازی فقط وقتی ساخته می‌شود که پنلی آن را نمایش دهد ، بنابراین تایم‌فریم‌های استفاده نشده مصرف منابع سیستمی ندارند",
        "جابجایی نشانگر Replay روی 1w ، 1M و تایم‌فریم‌های ساعتی بسیار سبک‌تر شد و همچنان با دقت ثانیه کار می‌کند",
      ] } },
      { t: "Faster Jump to Time and chart loading", b: [
        "The history around the target time is now sent in a compact lossless form, so jumping is faster and uses less memory",
        "Recently loaded windows are kept in a small cache for 10 minutes; the cache is cleared when the data may have changed",
        "If the target time is already loaded on the chart or panel, the view only moves and nothing is loaded again",
      ], fa: { t: "سریع‌تر شدن Jump to Time و بارگذاری چارت", b: [
        "تاریخچه اطراف زمان مقصد اکنون به شکل فشرده و بدون هیچ کاهش دقتی ارسال می‌شود ، بنابراین پرش سریع‌تر است و حافظه کمتری مصرف می‌کند",
        "پنجره‌های اخیراً بارگذاری شده تا ۱۰ دقیقه در یک حافظه کوچک نگه داشته می‌شوند ؛ با احتمال تغییر داده‌ها این حافظه پاک می‌شود",
        "اگر زمان مقصد از قبل روی چارت یا پنل بارگذاری شده باشد ، فقط نما جابجا می‌شود و دوباره بارگذاری انجام نمی‌شود",
      ] } },
      { t: "Handle a broker change in MetaTrader 5", b: [
        "If MT5 switches to a different broker while the app is running, the app stops and shows \"Broker changed. Please restart the application\", so the data of one broker is never saved into another broker's database",
        "The broker is checked about once per second and again before every save",
        "If MT5 shows a different broker that is not logged in yet, nothing is saved or switched and the app keeps waiting",
      ], fa: { t: "مدیریت تغییر بروکر در متاتریدر ۵", b: [
        "اگر هنگام اجرای برنامه ، MT5 به بروکر دیگری تغییر کند ، برنامه متوقف می‌شود و پیام \"Broker changed. Please restart the application\" را نشان می‌دهد ، بنابراین داده‌های یک بروکر هرگز در دیتابیس بروکر دیگر ذخیره نمی‌شود",
        "بروکر تقریباً هر ثانیه یک بار و پیش از هر ذخیره‌سازی بررسی می‌شود",
        "اگر MT5 بروکر دیگری را نشان دهد که هنوز لاگین نشده است ، چیزی ذخیره یا عوض نمی‌شود و برنامه منتظر می‌ماند",
      ] } },
      { t: "Start the app without a selected symbol", b: [
        "When no symbol is selected (for example a new broker), the app opens with an empty chart and the message \"Select a symbol from the symbol list to show its chart\"",
        "No database file is created until you pick a symbol, and live recording starts after the pick",
        "With no candles loaded, the mouse pointer on the chart is the plain pointer",
        "Fixed the bug of a symbol saved as \"None\" in the last session",
      ], fa: { t: "شروع برنامه بدون نماد انتخاب شده", b: [
        "وقتی هیچ نمادی انتخاب نشده باشد (مثلا برای بروکر جدید) ، برنامه با چارت خالی و پیام \"Select a symbol from the symbol list to show its chart\" باز می‌شود",
        "تا وقتی نمادی انتخاب نکنید فایل دیتابیس ساخته نمی‌شود و ثبت زنده پس از انتخاب نماد آغاز می‌شود",
        "وقتی کندلی بارگذاری نشده باشد ، نشانگر ماوس روی چارت به شکل ساده است",
        "رفع باگ ذخیره شدن نماد به صورت \"None\" در آخرین نشست",
      ] } },
      { t: "Hide line and rectangle text when it does not fit", b: [
        "The text of a trend line or rectangle, and the \"+ Add text\" button of a selected line or rectangle, are now shown only when they fit inside the drawn line or rectangle",
        "When you zoom out or switch to a higher timeframe and the start and end of the object come close together, the text is hidden for the moment and shown again as soon as there is room",
        "The text is never deleted; it is only not drawn, and the line is drawn without a gap while its text is hidden",
      ], fa: { t: "مخفی شدن متن خط و مستطیل در صورت نبودن جا", b: [
        "متن خط ترند یا مستطیل و همچنین دکمه \"+ Add text\" خط یا مستطیل انتخاب شده ، اکنون فقط وقتی نمایش داده می‌شوند که داخل خط یا مستطیل ترسیم شده جا شوند",
        "وقتی نمودار را کوچک‌نمایی می‌کنید یا به تایم‌فریم بالاتر می‌روید و ابتدا و انتهای آبجکت به هم نزدیک می‌شود ، متن موقتا دیده نمی‌شود و به محض فراهم شدن جا دوباره نمایش داده می‌شود",
        "متن هرگز حذف نمی‌شود و فقط رسم نمی‌شود ؛ تا وقتی متن مخفی است خط بدون فاصله کشیده می‌شود",
      ] } },
      { t: "Hide overlapping Fibonacci descriptions", b: [
        "When the Fib Retracement or Fib Expansion lines come close together vertically (after a scale change or a higher timeframe), the descriptions of all levels are hidden together for the moment",
        "They are shown again as soon as the lines have enough space",
      ], fa: { t: "مخفی شدن توضیحات روی‌هم‌افتاده فیبوناچی", b: [
        "وقتی خطوط Fib Retracement یا Fib Expansion از نظر عمودی به هم نزدیک می‌شوند (با تغییر Scale یا تایم‌فریم بالاتر) ، توضیحات همه سطوح با هم موقتا دیده نمی‌شوند",
        "به محض اینکه فاصله خطوط کافی شود ، توضیحات دوباره نمایش داده می‌شوند",
      ] } },
      { t: "Improve the Object Tree", b: [
        "An object that you hover in the Object Tree now blinks on every timeframe, even a timeframe where the object is set to hidden",
        "A right click on an object row opens the Style panel of that object at the mouse position",
      ], fa: { t: "بهبود Object Tree", b: [
        "آبجکتی که روی نام آن در Object Tree هاور می‌کنید ، اکنون در همه تایم‌فریم‌ها چشمک می‌زند ، حتی تایم‌فریمی که آبجکت در آن مخفی تنظیم شده است",
        "کلیک راست روی ردیف یک آبجکت ، پنل Style همان آبجکت را در موقعیت ماوس باز می‌کند",
      ] } },
      { t: "Free the Journal memory when Journal Mode is closed", b: [
        "When you close Journal Mode, the journals, the imported journals, the trade history, the editor text and its undo history are removed from memory, so nothing of it stays in RAM",
        "Everything is saved to disk first, so text typed just before closing is never lost; the imported list, the authors and the read marks are saved at once instead of after a short delay",
        "Answers that arrive after the mode was closed are ignored, and opening Journal Mode again right away waits for the running save and then reads the saved data",
      ], fa: { t: "آزاد شدن حافظه ژورنال هنگام بستن Journal Mode", b: [
        "با بستن Journal Mode ، ژورنال‌ها ، ژورنال‌های Import شده ، تاریخچه معاملات ، متن ادیتور و تاریخچه Undo آن از حافظه پاک می‌شوند ، بنابراین چیزی از آن در RAM باقی نمی‌ماند",
        "پیش از پاک شدن همه‌چیز روی دیسک ذخیره می‌شود ، بنابراین متنی که درست پیش از بستن تایپ شده هرگز از دست نمی‌رود ؛ فهرست Import شده ، نویسنده‌ها و علامت‌های خوانده شده بدون تاخیر و بلافاصله ذخیره می‌شوند",
        "پاسخ‌هایی که پس از بسته شدن حالت برسند نادیده گرفته می‌شوند و اگر بلافاصله دوباره Journal Mode را باز کنید ، برنامه تا پایان ذخیره‌سازی در حال اجرا صبر می‌کند و بعد داده ذخیره شده را می‌خواند",
      ] } },
      { t: "Add a Checklist to the Journal", b: [
        "The \"/\" structure menu has a new Checklist item; hovering the mouse over it shows + New (an empty checklist) and the list of your saved presets",
        "Each checklist line has a tick box: click the box to tick or untick the line; a ticked line is dimmed and struck through",
        "The tick state is saved with the journal and kept in a shared journal; it is also written as [ ] and [x] when the text is copied",
        "Save as preset: a Bookmark button appears at the end of the first line when the mouse is over a checklist; click it, type a name and press Save or Enter to keep the checklist text as a preset (unticked)",
        "The Bookmark is an outline when the checklist is not saved, gold when it is a saved preset and blue when its text was changed after saving; clicking a gold or blue Bookmark renames the preset or updates it with the new text",
        "Choosing a preset from the Checklist submenu writes all its lines unticked; the trash icon beside a preset deletes it, and the checklists already written in journals stay as they are",
        "A checklist that has a tag cannot be saved as a preset, an empty checklist cannot be saved, and up to 100 presets can be kept",
        "Presets are saved on your system in a separate file and are not included in a shared journal or in Export / Import",
        "Pressing Enter on an empty checklist line (or Backspace at its start) turns it back into a normal line",
      ], fa: { t: "افزودن چک‌لیست (Checklist) به ژورنال", b: [
        "منوی ساختار بندی \"/\" یک گزینه جدید Checklist دارد ؛ با رفتن ماوس روی آن ، گزینه + New (چک‌لیست خالی) و فهرست پریست‌های ذخیره شده شما نمایش داده می‌شود",
        "هر خط چک‌لیست یک مربع تیک دارد : با کلیک روی مربع ، تیک آن زده یا برداشته می‌شود",
        "وضعیت تیک‌ها همراه ژورنال ذخیره می‌شود و در ژورنال اشتراکی نیز حفظ می‌شود",
        "ذخیره به عنوان پریست : وقتی ماوس روی یک چک‌لیست است ، یک دکمه Bookmark در انتهای خط اول ظاهر می‌شود ؛ روی آن کلیک کنید ، یک نام بنویسید و Save یا Enter را بزنید تا متن چک‌لیست به عنوان پریست ذخیره شود",
        "دکمه Bookmark وقتی چک‌لیست ذخیره نشده باشد توخالی ، وقتی پریست ذخیره شده باشد طلایی و وقتی متن آن پس از ذخیره تغییر کرده باشد آبی است ؛ کلیک روی Bookmark طلایی یا آبی ، نام پریست را تغییر می‌دهد یا آن را با متن جدید به‌روز می‌کند",
        "انتخاب یک پریست از زیرمنوی Checklist همه خطوط آن را بدون تیک می‌نویسد ؛ آیکن سطل زباله کنار هر پریست آن را حذف می‌کند و چک‌لیست‌هایی که پیش‌تر در ژورنال‌ها نوشته شده‌اند بدون تغییر می‌مانند",
        "چک‌لیستی که تگ دارد را نمی‌توان به عنوان پریست ذخیره کرد ، چک‌لیست خالی هم ذخیره نمی‌شود و تا ۱۰۰ پریست قابل نگهداری است",
        "پریست‌ها روی سیستم شما در یک فایل جداگانه ذخیره می‌شوند و در ژورنال اشتراکی و Export / Import قرار نمی‌گیرند",
        "زدن Enter روی یک خط خالی چک‌لیست (یا Backspace در ابتدای آن) آن را به خط معمولی برمی‌گرداند",
      ] } },
      { t: "Minor changes", b: [
        "The hidden -wal / -shm files of the databases are tidied at startup, and leftover files of converted databases are removed",
        "A failure while building a virtual timeframe live candle no longer stops the live data of the stored timeframes",
        "Closing a Multi-Chart companion panel now frees its timeframe row from memory",
      ], fa: { t: "تغییرات جزئی", b: [
        "فایل‌های مخفی -wal / -shm دیتابیس‌ها هنگام شروع مرتب می‌شوند و فایل‌های باقی‌مانده دیتابیس‌های تبدیل شده پاک می‌شوند",
        "خطا در ساخت کندل زنده تایم‌فریم مجازی دیگر داده زنده تایم‌فریم‌های ذخیره شده را متوقف نمی‌کند",
        "بستن پنل همراه (Companion) در Multi-Chart اکنون ردیف تایم‌فریم آن را از حافظه آزاد می‌کند",
      ] } },
    ],
  },
  {
    v: "6.0.2",
    updates: [
      { t: "Upgrade the broker clock rule detection in Sessions and Timezone", b: [
        "The Price Correlation and News Spike tests were added to the broker clock rule section in Setting / Sessions and timezone.",
        "The broker clock rule tests now have an Export for AI button, so besides the app's own detection, the user can also compare the result with an AI analysis. To do this, send the text file exported by the app to an AI assistant; all the needed explanations and the statistical result of the test are written inside the text file.",
        "Finding the broker clock rule is the most important part of the app for using the economic news, the trading sessions and journal sharing. Until the Local Time Zone option is enabled, these features cannot be used.",
        "The Price Correlation test is the app's recommended test (high certainty), and the other two tests can be used only for extra confirmation.",
        "Price Correlation: compares the gold price moves of your broker with the app's own reference data to find the broker clock rule",
        "News Spike: finds the broker clock from the one-minute price spike when US data is released at 08:30 New York",
        "Both tests only report; the saved clock rule can be changed only by the user",
        "When the data is not enough or not clear, the test reports that the clock was not determined and does not guess",
      ], fa: { t: "ارتقاء تشخیص قاعده ساعت بروکر در Sessions and Timezone", b: [
        "تست های Price Correlation و News Spike به بخش یافتن قاعده ساعت بروکر در Setting / Sessions and timezone اضافه شد.",
        "تست های تشخیص قاعده بروکر حالا مجهز به دکمه Export For Ai شده است بدین ترتیب کاربر علاوه بر تشخیص نرم افزار میتواند نتیجه را با تحلیل هوش مصنوعی نیز مقایسه کند. برای این منظور فایل متنی خروجی نرم افزار را برای هوش مصنوعی ارسال کنید ، تمام توضیحات لازم و نتیجه آماری تست داخل فایل متنی ثبت شده است.",
        "پیدا کردن قاعده ساعت بروکر مهمترین بخش نرم افزار برای استفاده از قابلیت های اخبار اقتصادی ، سشن های معاملاتی و به اشتراک گذاری ژورنال هاست. تا وقتی گزینه تایم فریم محلی (Local Time Zone ) فعال نشده باشد امکان استفاده از قابلیت های ذکر شده وجود ندارد.",
        "تست Price Correlation پیشنهادی نرم افزار است (قطعیت بالا) و دو تست دیگر فقط برای اطمینان بیشتر میتواند استفاده شود.",
        "تست Price Correlation : حرکات قیمت طلای بروکر شما را با داده مرجع خودش مقایسه می‌کند تا قانون ساعت بروکر را پیدا کند",
        "تست News Spike : ساعت بروکر را از اسپایک یک دقیقه‌ای قیمت هنگام انتشار داده‌های آمریکا در ساعت 08:30 نیویورک پیدا می‌کند",
        "هر دو تست فقط گزارش می‌دهند و قانون ساعت ذخیره‌شده را فقط باید کاربر تغیر دهد",
        "اگر داده کافی یا نتیجه واضح نباشد ، تست اعلام می‌کند که ساعت مشخص نشد و چیزی را حدس نمی‌زند",
      ] } },
      { t: "Improve journal saving and sharing", b: [
        "Journals are now saved in the same text format used by Export / Import; a one-time backup of the previous file is kept",
        "Importing several files at once shows a summary of the imported, updated, skipped and rejected files",
        "An unanswered question about an older version no longer blocks the next import",
        "The version number of a journal now increases only after a successful export",
        "Journal files made by newer versions of the app can be imported; unknown parts are skipped",
        "Symbol names with any characters are now accepted in journal files",
        "A damaged imported journals file is kept as a copy, and a message is shown if saving the imported journals fails",
        "Up to 5000 imported journals are supported (previously 3000), and large imported lists are handled faster",
        "Author names, the hidden state and the symbol mapping of imported authors are saved apart from the imported journal list, so changing them is fast and safe",
      ], fa: { t: "بهبود ذخیره‌سازی و اشتراک‌گذاری ژورنال", b: [
        "ژورنال‌ها اکنون با همان قالب متنی مورد استفاده در Export / Import ذخیره می‌شوند و یک نسخه پشتیبان از فایل قبلی نگه داشته می‌شود",
        "هنگام Import همزمان چند فایل ، خلاصه‌ای از فایل‌های وارد شده ، به‌روز شده ، رد شده و نامعتبر نمایش داده می‌شود",
        "بی‌پاسخ ماندن سوال مربوط به نسخه قدیمی‌تر ، دیگر مانع Import بعدی نمی‌شود",
        "شماره نسخه ژورنال اکنون فقط پس از Export موفق افزایش می‌یابد",
        "فایل ژورنال ساخته شده با نسخه‌های جدیدتر برنامه قابل Import است و بخش‌های ناشناخته آن نادیده گرفته می‌شوند",
        "نام نمادها با هر نوع کاراکتری در فایل ژورنال پذیرفته می‌شود",
        "از فایل آسیب‌دیده ژورنال‌های وارد شده یک کپی نگه داشته می‌شود و اگر ذخیره آنها ناموفق باشد پیام نمایش داده می‌شود",
        "تا ۵۰۰۰ ژورنال وارد شده پشتیبانی می‌شود (قبلا ۳۰۰۰) و فهرست‌های بزرگ سریع‌تر پردازش می‌شوند",
        "نام نویسندگان ، وضعیت مخفی بودن و نگاشت نماد ژورنال‌های وارد شده جدا از فهرست ژورنال‌ها ذخیره می‌شود تا تغیر آنها سریع و ایمن باشد",
      ] } },
      { t: "Add a Trade Template to the structure menu", b: [
        "The \"/\" structure menu now starts with Trade Template; hovering the mouse over it shows two choices, Persian and English",
        "The template is written from the start of a line (on the same line if it is empty, otherwise on the next line): Trade, Direction, Result, Reward, Entry Reason and Stop Reason in Bold, with a quote block under each of the two reasons",
        "The trade number continues automatically after the highest one already written in the journal (Trade 1, Trade 2, ...)",
        "With the keyboard: Enter or the Right arrow opens the Persian / English choices, the Up and Down arrows move between them and Enter selects",
      ], fa: { t: "افزودن قالب ثبت معامله (Trade Template) به منوی ساختار بندی", b: [
        "منوی ساختار بندی \"/\" اکنون با گزینه Trade Template شروع می‌شود ؛ با رفتن ماوس روی آن دو گزینه Persian و English نمایش داده می‌شود",
        "قالب از ابتدای یک خط نوشته می‌شود (اگر خط خالی باشد روی همان خط ، در غیر این صورت از خط بعدی) و شامل عنوان‌های معامله ، جهت ، نتیجه ، ریوارد ، علت ورود و علت استاپ با حروف Bold است و زیر هر یک از دو علت یک بلوک نقل قول قرار دارد",
        "شماره معامله به صورت خودکار از بیشترین شماره‌ای که در ژورنال نوشته شده ادامه پیدا می‌کند (معامله 1 ، معامله 2 ، ...)",
        "با کیبورد : کلید Enter یا جهت راست گزینه‌های Persian و English را باز می‌کند ، کلیدهای جهت بالا و پایین بین آنها حرکت می‌کنند و Enter گزینه را انتخاب می‌کند",
      ] } },
      { t: "Improve the Journal text editor", b: [
        "Moving text by dragging: select a text, hold the left mouse button on it and drag; the text goes to the start of the word under the mouse, the drop place is shown by a thin line and the spaces around it are fixed automatically",
        "Moving a tag by dragging: tags can be moved the same way, and a floating copy of the tag follows the mouse",
        "Dragging near the top or bottom edge of the panel scrolls the text; Esc or a right click cancels the move",
        "Clicking a tag no longer opens the tag picker",
        "Reading marker: any click on a text row puts a red square for that row in the gap at the right edge of the text, so after looking at the chart you can find the last place you were reading faster",
        "The tag under the mouse uses a highlight different from the other tags",
      ], fa: { t: "بهبود ویرایشگر متن ژورنال", b: [
        "جابجایی متن با درگ : متن را سلکت کنید ، کلیک چپ را روی آن نگه دارید و بکشید ؛ متن به ابتدای کلمه زیر ماوس منتقل می‌شود ، محل رها شدن با یک خط نازک نمایش داده می‌شود و فاصله‌های اطراف آن خودکار اصلاح می‌شود",
        "جابجایی تگ با درگ : تگ‌ها نیز به همین روش قابل جابجایی هستند و یک کپی شناور از تگ همراه ماوس حرکت می‌کند",
        "با نزدیک شدن به لبه بالا یا پایین پنل ، متن در حین درگ اسکرول می‌شود ؛ کلید Esc یا کلیک راست جابجایی را لغو می‌کند",
        "کلیک روی تگ دیگر پنجره انتخاب تگ را باز نمی‌کند",
        "نشانگر خواندن : با هر کلیک روی یک سطر از متن ، یک مربع قرمز رنگ برای آن سطر در فاصله لبه سمت راست متن قرار می‌گیرد تا پس از نگاه کردن به چارت ، آخرین محل مطالعه خود را سریع تر دوباره پیدا کنید",
        "تگ ای که موس روی آن است از هایلایت متفاوت با بقیه استفاده میکند",
      ] } },
      { t: "Improve the trade tag logic in the Journal", b: [
        "A trade tag (entry or close point) is not removed by Backspace, Delete or by deleting a selected text; only its X icon deletes it, and deleting the text around it keeps the tag",
        "In Journal Mode, the open trades of the symbol are always shown on the chart (blue dot) and are updated live, even when Trade History or Replay Trade History is off",
        "Closed trades (even the tagged ones) are drawn on the chart only while Trade History or Replay Trade History is on",
      ], fa: { t: "بهبود منطق تگ معاملات در ژورنال", b: [
        "تگ معامله (نقطه ورود یا خروج) با Backspace و Delete و یا پاک کردن متن سلکت شده حذف نمی‌شود ؛ فقط با آیکون X آن حذف می‌شود و با پاک کردن متن اطرافش ، تگ باقی می‌ماند",
        "در حالت Journal Mode ، معاملات باز نماد همیشه روی چارت (با نقطه آبی) نمایش داده می‌شوند و به صورت زنده به‌روز می‌شوند ، حتی وقتی Trade History و یا Replay Trade History خاموش باشد",
        "معاملات بسته (حتی معاملات تگ شده) فقط زمانی روی چارت رسم می‌شوند که Trade History یا Replay Trade History روشن باشد",
      ] } },
      { t: "Add a Lock button to the Multi-Chart panels", b: [
        "Each panel in Multi-Chart has a Lock button, to the left of the AutoFit (A) button",
        "A locked panel is not moved by Sync Panels To Crosshair (S); it can still start the sync itself",
        "The L key locks or unlocks the panel under the mouse; this key can be changed in Keyboard Shortcuts",
        "In Single chart the Lock button is hidden",
      ], fa: { t: "افزودن دکمه قفل (Lock) به پنل‌های Multi-Chart", b: [
        "هر پنل در Multi-Chart یک دکمه Lock در سمت چپ دکمه AutoFit (A) دارد",
        "پنل قفل شده با Sync Panels To Crosshair (کلید S) جابجا نمی‌شود ، ولی خودش همچنان می‌تواند همگام‌سازی را آغاز کند",
        "کلید L ، پنل زیر ماوس را قفل یا باز می‌کند ؛ این کلید در تنظیمات Keyboard Shortcuts قابل تغیر است",
        "در حالت Single chart دکمه Lock نمایش داده نمی‌شود",
      ] } },
      { t: "Minor changes", b: [
        "Fixed the bug of objects not blinking in imported journals that have rectangles with the AutoFit option",
        "An automatic AutoFit update is no longer treated as a user edit of the drawing",
        "Showing the objects again after Replay mode ends is no longer treated as an edit of an imported journal",
        "Fixed the symbol mapping of imported journals for symbol names that contain the \"|\" character",
      ], fa: { t: "تغییرات جزئی", b: [
        "رفع باگ چشمک نزدن اشیاء در ژورنال های Import شده با مستطیل های با قابلیت Autofit",
        "به‌روزرسانی خودکار AutoFit دیگر به عنوان ویرایش کاربر در نظر گرفته نمی‌شود",
        "نمایش دوباره اشیاء پس از بسته شدن حالت Replay دیگر به عنوان ویرایش ژورنال وارد شده در نظر گرفته نمی‌شود",
        "رفع باگ نگاشت نماد در ژورنال‌های وارد شده برای نمادهایی که کاراکتر \"|\" دارند",
      ] } },
    ],
  },
  {
    v: "6.0.1",
    updates: [
      { t: "Add a rich text editor (Rich Text) to the Journal", b: [
        "Changing text size: Ctrl + mouse wheel changes the size of the whole text; this size is personal, saved on your system and not included in a shared journal",
        "Creating a main heading (H1): type the \"#\" character, put a space after it and then type your text; or select the text, right-click it and choose H1 in the style menu.",
        "Creating a topic category (H2): type the \"##\" characters, put a space after them and then type your text; or select the text, right-click it and choose H2 in the style menu.",
        "Topic categories can be collapsed and expanded, so you can hide or show the content inside each section",
        "Creating a bullet list (Bullet List): type the \".\" character, put a space after it and then type your text; or select the text, right-click it and choose Bullet list in the style menu.",
        "Creating a numbered list (Number List): type the \"1\" character, put a space after it and then type your text; or select the text, right-click it and choose Numbered list in the style menu.",
        "Creating a quote (Quote): type the \"<\" character, put a space after it and then type your text; or select the text, right-click it and choose Quote in the style menu.",
        "Creating a divider line (Divider): type the \"---\" characters",
        "Structure menu \"/\": type the \"/\" character and put a space after it to open the structure menu, which lets you create a Heading, Bullet List, Number List, Divider or Quote.",
        "Text formatting: select the text and right-click it; in the style menu you can apply Bold, Underline, StrikeThrough, Highlight and Text Color",
        "Clearing text formatting: select the text, right-click it and click Clear Formatting in the style menu",
        "Clearing text structure: select the text, right-click it and click Normal Text in the style menu",
      ], fa: { t: "افزودن ویرایشگر متن غنی (Rich Text) به ژورنال", b: [
        "تغیر اندازه متن : کلید Ctrl + چرخ ماوس اندازه کل متن را تغیر میدهد ؛ این اندازه شخصی است ، روی سیستم ذخیره می‌شود و در ژورنال اشتراکی قرار نمی‌گیرد",
        "ایجاد عنوان اصلی (H1) :  بعد از کاراکتر \"#\" یک فاصله بگذارید و سپس تایپ کنید و یا با سلکت کردن متن و کلیک راست روی آن ، در منوی استایل گزینه H1 را انتخاب کنید.",
        "ایجاد دسته بندی موضوعی (H2) : بعد از کاراکتر \"##\" یک فاصله بگذارید و سپس تایپ کنید و یا با سلکت کردن متن و کلیک راست روی آن ، در منوی استایل گزینه H2 را انتخاب کنید.",
        "دسته بندی موضوعی قابلیت باز و بسته شدن دارند و می‌توانید محتوای داخل هر بخش را مخفی یا نمایش دهید",
        "ایجاد فهرست نقطه ای (Bullet List) : بعد از کاراکتر \".\" یک فاصله بگذارید و سپس تایپ کنید و یا با سلکت کردن متن و کلیک راست روی آن ، در منوی استایل گزینه Bullet list را انتخاب کنید.",
        "ایجاد فهرست شماره گذاری شده (Number List ) : بعد از کاراکتر \"1\" یک فاصله بگذارید و سپس تایپ کنید و یا با سلکت کردن متن و کلیک راست روی آن ، در منوی استایل گزینه Bullet list را انتخاب کنید.",
        "ایجاد نقل قول (Quote) : بعد از کاراکتر \"<\" یک فاصله بگذارید و سپس تایپ کنید و یا با سلکت کردن متن و کلیک راست روی آن ، در منوی استایل گزینه Quote را انتخاب کنید.",
        "ایجاد خط جداکننده (Divider) : تایپ کنید \"---\"",
        "منوی ساختار بندی \"/\" : بعد از کاراکتر \"/\" یک فاصله بگذارید تا منوی ساختار بندی باز شود و توسط این منو میتواند Heading , Bullet List , Number List , Divider , Quote ایجاد کنید.",
        "قالب بندی متن : با سلکت کردن متن و کلیک راست روی آن ، در منوی استایل میتوانید قالب بندی Bold , Underline , StrikeThrough , Highlight , Text Color ایجاد کنید",
        "پاکسازی قالب بندی متن : با سلکت کردن متن و کلیک راست روی آن ، در منوی استایل با کلیک روی گزینه Clear Formatting انجام میشود",
        "پاکسازی ساختاربندی متن : با سلکت کردن متن و کلیک راست روی آن ، در منوی استایل با کلیک کردن روی گزینه Normal Text انجام میشود",
      ] } },
      { t: "Redesign the Journal panel as list view and text view", b: [
        "The Journal panel is now a single section that switches between two modes, the journal list view and the journal text view, which increases the writing space of the journal",
        "The text view header includes the symbol, date, time and day of the week",
        "In Replay mode, the Replay Trade History option shows only the trades opened or closed in that replay and does not include the symbol's real trades. This trade history is temporary and, unless tagged in the journal text, will be lost when Replay mode is closed.",
        "In normal mode (without Replay), the Trade History option shows the real opened or closed trades on that symbol.",
        "Fixed the issue of the trade history staying hidden in Replay mode",
      ], fa: { t: "بازطراحی پنل ژورنال به صورت نمای فهرست و نمای متن", b: [
        "پنل ژورنال اکنون یک بخش واحد است که در دو حالت نمای فهرست ژورنال‌ها یا  نمای متن ژورنال قرار میگیرد بدین ترتیب فضای نوشتاری ژورنال افزایش یافته است",
        "هدر نمای متن شامل نماد ، تاریخ ، ساعت و روز هفته است",
        "در حالت Replay گزینه Replay Trade History فقط معاملات باز یا بسته شده در آن بازپخش را نمایش میدهد و شامل معاملات واقعی نماد نمیباشد. سابقه این معاملات موقتی است و در صورتیکه در متن ژورنال تگ نشود با بسته شدن حالت Replay از بین خواهد رفت.",
        "در حالت عادی و بدون Replay ، گزینه Trade History معاملات باز و یا بسته شده واقعی روی آن نماد را نمایش میدهد.",
        "رفع مشکل مخفی ماندن تاریخچه معاملات در حالت Replay",
      ] } },
      { t: "Add text to rectangles", b: [
        "A rectangle can now have text, which can be edited in the style window or directly on the chart",
      ], fa: { t: "افزودن متن به مستطیل", b: [
        "مستطیل اکنون می‌تواند متن داشته باشد و در پنجره استایل یا مستقیم روی چارت قابل ویرایش است",
      ] } },
      { t: "Add a red update notification dot", b: [
        "As long as a newer version has been released, a red dot is shown on the Setting icon, on the About tab and on the Check for Updates button",
        "The app automatically checks GitHub at most once every 24 hours, after startup and while idle; a manual Check for Updates also updates the dot",
      ], fa: { t: "افزودن نقطه قرمز اطلاع‌رسانی آپدیت", b: [
        "تا زمانی که نسخه جدیدتری منتشر شده باشد ، یک نقطه قرمز روی آیکون Setting ، تب About و دکمه Check for Updates نمایش داده می‌شود",
        "برنامه حداکثر هر ۲۴ ساعت یک بار و پس از راه‌اندازی در زمان بیکاری GitHub را به صورت خودکار بررسی می‌کند ؛ بررسی دستی Check for Updates هم نقطه را به‌روز می‌کند",
      ] } },
      { t: "Changes to the Point tool", b: [
        "The Point style settings menu now includes a TimeFrames tab",
        "Hovering the mouse over a Point object makes it blink, even on hidden timeframes",
      ], fa: { t: "تغییر در ابزار Point", b: [
        "منوی تنظیمات استایل Point حالا شامل تب TimeFrames شده است",
        "رفتن نشانگر ماوس روی شیء Point ، آنرا حتی در تایم فریم های مخفی نیز به صورت چشمک زن نشان خواهد داد",
      ] } },
      { t: "Improve Multi-Chart view and data loading", b: [
        "Panning and rescaling the chart in Maximized mode (double-click on a panel) no longer moves that panel in Minimized mode",
        "Fixed the bug of the chart jumping forward when scrolling to the left (older data)",
      ], fa: { t: "بهبود نمای Multi-Chart و بارگذاری داده", b: [
        "جابجایی و تغییر مقیاس چارت در حالت Maximized (دابل کلیک روی هر پنل ) ، باعث جابجایی آن پنل در حالت Minimized نمیشود",
        "رفع باگ پرش چارت به جلو در جابجایی به سمت چپ ( داده های قدیمی تر)",
      ] } },
      { t: "Minor changes", b: [
        "The crosshair is hidden while the mouse is over the Journal panel",
        "The mouse cursor over a Stop Loss / Take Profit line is now a pointer",
        "Fixed the initial font loading bug in journals",
        "In Journal Mode, hovering the mouse over an object's tag makes it blink, even on its hidden timeframes",
      ], fa: { t: "تغییرات جزئی", b: [
        "هنگامی که ماوس روی پنل ژورنال است ، کراس‌هیر مخفی می‌شود",
        "نشانگر ماوس روی خط Stop Loss / Take Profit اکنون به شکل اشاره‌گر است",
        "رفع باگ بارگذاری اولیه فونت در ژورنال ها",
        "در حالت Journal Mode ، رفتن نشانگر ماوس روی تگ اشیاء  باعث چشمک زدن آنها حتی در تایم فریم های مخفی شان میشود",
      ] } },
    ],
  },
  {
    v: "6.0.0",
    updates: [
      { t: "Add Journal Mode", b: [
        "New Journal button in the toolbar turns Journal Mode on and opens the Journal panel, which contains the list of journals and a text editor",
        "Each journal is a note with a date and time; it is drawn on the chart as a journal line and is created by clicking the + button and selecting a point on the chart",
        "The journal text supports object tags: typing @ lets you draw a new object and tag it",
        "The journal text supports trade tags: the Trade history checkbox shows the symbol's closed and open trades on the chart (entry and exit points), and a trade can be tagged in the text so it is saved with the journal",
        "Hovering the mouse over a tag in the text editor makes that object blink on the chart",
        "In Journal Mode, objects that were already drawn on the chart stay hidden",
        "Objects drawn in a journal are visible only inside that journal",
        "To draw objects in a journal you can use the toolbar (draw only) or type @ in the text and pick the tool you want (draw and auto-tag)",
        "Typing @ in the text editor lists the objects drawn in that journal, and selecting one tags it",
        "Typing @ in the text editor and then clicking an object on the chart tags that object in the text",
        "Journals are saved per symbol in output/journals",
        "In the journal list, journals of other symbols are shown dimmed",
        "Clicking a journal in the list, or clicking its journal line on the chart, activates that journal and draws its own objects",
      ], fa: { t: "افزودن حالت ژورنال نویسی (Journal Mode)", b: [
        "دکمه جدید Journal در نوار ابزار ، حالت ژورنال را روشن می‌کند و پنل ژورنال ، شامل فهرست ژورنال‌ها و ویرایشگر متن را باز می‌کند",
        "هر ژورنال یک یادداشت با تاریخ و ساعت است که روی چارت به شکل یک خط ژورنال ترسیم می‌شود و با زدن دکمه + و انتخاب یک نقطه روی چارت ایجاد میشود",
        "متن ژورنال از تگ‌ اشیاء پشتیبانی می‌کند: با تایپ @ می‌توان شیء جدید ترسیم و آنرا تگ کرد",
        "متن ژورنال از تگ معاملات پشتیبانی میکند : تیک Trade history معاملات بسته و باز نماد را روی چارت نمایش می‌دهد (نقطه ورود و خروج) و هر معامله را می‌توان در متن تگ کرد تا همراه ژورنال ذخیره شود",
        "با رفتن ماوس روی یک تگ در ویرایشگر متن ، همان شیء روی چارت به صورت چشمک زن نمایش داده میشود",
        "در حالت ژورنال نویسی ، اشیائی که از قبل روی نمودار ترسیم شده اند مخفی میمانند",
        "اشیائی که در هر ژورنال ترسیم می‌شوند فقط داخل همان ژورنال دیده میشوند",
        "برای ترسیم اشیاء در ژورنال، میتوان از نوار ابزار استفاده کرد ( فقط ترسیم ) و یا با نوشتن @ در متن، ابزار مورد نظر را انتخاب کرد ( ترسیم و تگ خودکار )",
        "با نوشتن @ در ویرایشگر متن ، اشیاء ترسیم شده در آن ژورنال نمایش داده میشود که با انتخاب هر شیء تگ میشود",
        "با نوشتن @ در ویرایشگر متن و کلیک روی یک شیء بر روی چارت ، آن شیء در متن تگ میشود",
        "ژورنال‌ها به تفکیک نماد در مسیر output/journals ذخیره می‌شوند",
        "در فهرست ژورنال ها ، ژورنال‌ نمادهای دیگر به صورت کم‌رنگ نمایش داده می‌شوند",
        "با کلیک روی هر ژورنال در فهرست ژورنال ها و یا کلیک روی خط ژورنال در داخل چارت ، آن ژورنال فعال میشود و اشیاء منحصر به آن ترسیم میشوند",
      ] } },
      { t: "Add journal sharing (Export / Import)", b: [
        "Each journal can be exported as a plain-text JSON file and shared with others",
        "To export a journal, go to its row in the journal list and select the Share button",
        "Journal files from others are added with the Import button or by dropping the file onto the journal list panel",
        "Imported journals are read-only and cannot be changed, unless you add them to your own journal list with the Save as mine option",
        "Every user has a journaling ID, which the app uses to group journal authors (Imported authors)",
        "Your own journals are grouped under Mine, and journals of other authors are grouped under Imported Authors",
        "When you import an author's journals, you can give that author a custom name (instead of the journaling ID)",
        "Each journal is saved with a version number, so identical journals with new changes are only updated and are not saved as new journals",
        "If the author's broker uses a different name for a symbol than your broker, you can double-click the symbol name to map it to your broker's symbol",
        "Users who have not enabled Enable Local Timezone in Settings / Sessions & Timezone cannot use journal Import / Export, because broker clocks may have an offset",
        "Journals you have not viewed yet are marked with a small dot on their title row in the journal list",
        "Journal file security: malware on a system cannot infect plain-text (non-executable) files. Journal files are text files and are never executed. The journal is rebuilt by the app itself, and a file that breaks the format is rejected",
      ], fa: { t: "افزودن اشتراک‌گذاری ژورنال (Export / Import)", b: [
        "هر ژورنال را می‌توان به صورت یک فایل متنی JSON خروجی گرفت و آنرا به دیگران به اشتراک گذاشت",
        "برای خروجی گرفتن از هر ژورنال ، روی ردیف آن ژورنال در فهرست ژورنال ها بروید و دکمه Share را انتخاب کنید",
        "فایل ژورنال دیگران با دکمه Import و یا انداختن فایل روی پنل فهرست ژورنال ها ، اضافه میشود",
        "ژورنال های Import شده فقط خواندنی هستند و قابلیت تغیر ندارند مگر آنکه از طریق گزینه Save as mine ، آنرا به لیست ژورنال های خودتان اضافه کنید",
        "هر کاربر یک شناسه ژورنال نویسی دارد که برنامه از طریق آن نویسندگان ژورنال ها را دسته بندی میکند (Imported authors)",
        "ژورنال های شخصی در گروه Mine و ژورنال های سایر نویسندگان در گروه Imported Authors دسته بندی میشوند",
        "با Import ژورنال یک نویسنده میتوانید برای آن نویسنده از یک نام دلخواه استفاده کنید (به جای شناسه ژورنال نویسی)",
        "هر ژورنال با شماره نسخه ذخیره میشود بدین ترتیب ژورنال های یکسان با تغیرات جدید فقط بروز رسانی میشوند و به عنوان ژورنال جدید ذخیره نمیشوند",
        "در صورتیکه بروکر ژورنال نویسنده برای نماد مشخصی ، از نامی متفاوت با بروکر شما استفاده کرده باشد ، با دابل کلیک روی نام نماد میتوانید آنرا به نماد بروکر خودتان نگاشت کنید",
        "کاربرانی که گزینه Enable Local Timezone را در تنظیمات Setting / sessions & timezone فعال نکرده باشند ، نمیتوانند از قابلیت Import /Export ژورنال استفاده کنند چون ساعت بروکر ها ممکن است Offset داشته باشند.",
        "ژورنال هایی که هنوز مشاهده نکردید با یک نقطه کوچک در ردیف تایتل آن ، در فهرست ژورنال ها نمایش داده میشود",
        "امنیت فایل ژورنال : سیستم های حاوی بدافزار نمیتوانند فایل های متنی (غیر اجرایی ) را آلوده کنند . فایل های ژورنال از نوع متنی هستند و هرگز اجرا نمیشوند . ژورنال توسط خود برنامه بازسازی می‌شود و فایلی که قالب را بشکند رد می‌شود",
      ] } },
      { t: "Add Quick Action menu", b: [
        "Holding the Quick Action key over the chart (default Q, changeable in the Keyboard Shortcuts tab) opens a radial menu of drawing tools around the mouse",
        "Moving the mouse toward a tool highlights it, and releasing the shortcut or clicking selects it",
        "The crosshair stays hidden while the menu is open",
      ], fa: { t: "افزودن منوی Quick Action", b: [
        "با نگه داشتن کلید Quick Action روی چارت (پیش‌فرض Q ، قابل تغییر در تب Keyboard Shortcuts) ، یک منوی دایره‌ای از ابزارهای ترسیم دور ماوس باز می‌شود",
        "با حرکت ماوس به سمت یک ابزار ، آن ابزار هایلایت می‌شود و با رها کردن شورتکات و یا کلیک موس انتخاب می‌شود",
        "تا زمانی که منو باز است کراس‌هیر مخفی می‌ماند",
      ] } },
      { t: "Add Point tool", b: [
        "New Point tool: a point that can sit anywhere between the Low and High of a candle and is always drawn on the chart",
        "When a Point is placed on the High/Low of a candle in a higher timeframe, it takes the exact second of that High/Low from the 1-second candles in that range, so it sits at the exact time of the highest peak or lowest valley on every timeframe; this makes the tool ideal for marking highs and lows to be displayed in Multichart mode",
        "A Point has no handles, and its selected state blinks",
      ], fa: { t: "افزودن ابزار Point", b: [
        "ابزار جدید Point : نقطه ای است که در هر کندل میتواند در حد فاصل بین Low تا High قرار گیرد و همواره روی نمودار ترسیم میشود",
        "در صورت قرار گرفتن Point بر روی راس Low/High یک کندل در تایم فریم بالاتر ، ثانیه دقیق Low/High را از کندل‌های ۱ ثانیه‌ای در آن بازه می‌گیرد ، بنابراین در همه تایم‌فریم‌ها در زمان دقیق ثبت بالاترین قله یا پایین ترین دره قرار میگیرد به همین منظور این ابزار برای نشانگذاری سقف و کف ها برای نمایش در حالت مولتی چارت ایده آل است",
        "Point دستگیره ندارد  و حالت سلکت شده در آن به صورت چشمک زن است",
      ] } },
      { t: "Add startup splash screen and always open maximized", b: [
        "A splash screen is shown while the app starts and fades away once the chart window is ready",
        "The chart window now always opens maximized",
      ], fa: { t: "افزودن صفحه Splash هنگام اجرا و باز شدن همیشه Maximize", b: [
        "هنگام اجرای برنامه یک صفحه Splash نمایش داده می‌شود و پس از آماده شدن پنجره چارت محو می‌شود",
        "پنجره چارت اکنون همیشه به صورت Maximize باز می‌شود",
      ] } },
      { t: "Redesign the Get Started Wizard window", b: [
        "The Get Started Wizard uses a new design matching the purple theme",
        "The Get Started window opens centered with the same apparent size on every monitor and DPI scale, and uses the Splash screen color scheme",
      ], fa: { t: "باز طراحی پنجره GetStarted Wizard", b: [
        "پنجره GetStarted Wizard از طراحی جدید منطبق با تم بنفش استفاده میکند",
        "پنجره Get Started در مرکز صفحه و با اندازه ظاهری یکسان در همه مانیتورها و مقیاس‌های DPI باز می‌شود و از رنگ‌بندی صفحه Splash استفاده می‌کند",
      ] } },
      { t: "Redesign toolbar icons", b: [
        "New icons were created for the Horizontal Line, Vertical Line, Trend Line, Rectangle, Fib Retracement, Fib Expansion, Point, Market Profile and Log buttons, consistent with each other in thickness and design",
      ], fa: { t: "بازطراحی آیکون های نوار ابزار", b: [
        "آیکون‌های جدید برای دکمه‌های خط افقی ، خط عمودی ، Trend Line ، مستطیل ، Fib Retracement ، Fib Expansion ، Point ، Market Profile و Log ایجاد شده است که از لحاظ ضخامت و طراحی مشابه یکدیگر هستند",
      ] } },
      { t: "Redesign the object settings panel", b: [
        "The object settings panel has been redesigned",
        "Settings now consist of three tabs: Style, Position and Timeframes",
        "The Hide button was removed from the panel",
        "The Timeframes tab has All and Only current quick buttons, and the timeframe of the current chart cannot be switched off",
      ], fa: { t: "بازطراحی پنل تنظیمات اشیاء", b: [
        "پنل تنظیمات اشیاء بازطراحی شده است",
        "تنظیمات شامل سه تب Style ، Position , Timeframe شده است",
        "دکمه Hide از پنل حذف شد",
        "تب Timeframes دکمه‌های سریع All و Only current دارد و تایم‌فریم فعلی چارت را نمی‌توان خاموش کرد",
      ] } },
      { t: "Add new Multichart layouts and remember panel timeframes", b: [
        "Layout 4: panel 1 on the top half and panel 2 on the bottom half",
        "Layout 5: panel 1 on the right half and panels 2 and 3 stacked on the left half",
        "Layout 6: panel 1 on the top half and panels 2 and 3 side by side on the bottom half",
        "Each Multichart layout remembers the timeframes of its panels, and they are restored after the app is restarted",
        "The timeframe picker of each panel is placed in the top-left corner of that panel",
        "The default timeframe when the app starts or a new symbol is selected in Single Chart mode changed to 15 minutes (previously 1 second)",
      ], fa: { t: "افزودن چیدمان‌های جدید Multichart و حافظه تایم‌فریم پنل‌ها", b: [
        "چیدمان ۴ : پنل 1 نیمه بالا و پنل 2 نیمه پایین",
        "چیدمان ۵ : پنل 1 نیمه راست و پنل‌های ۲ و ۳ روی هم در نیمه چپ",
        "چیدمان ۶ : پنل 1 نیمه بالا و پنل‌های ۲ و ۳ کنار هم در نیمه پایین",
        "هر چیدمان مولتی چارت ، تایم‌فریم پنل‌های خود را به خاطر می‌سپارد و بعد از راه‌اندازی مجدد برنامه نیز بازیابی می‌شود",
        "انتخابگر تایم‌فریم برای هر پنل ، درگوشه بالا سمت چپ آن پنل قرار گرفته است",
        "تایم‌فریم‌ پیشفرض اجرای نرم افزار یا انتخاب نماد جدید در حالت Single Chart به 15 دقیقه تغیر پیدا کرده است ( قدیم 1 ثانیه )",
      ] } },
      { t: "Add 28 built-in themes and a Light / Dark Mode toggle", b: [
        "28 new ready-made themes (14 dark and 14 light) were added to the default themes",
        "New sun / moon button in the title bar switches between the LightMode and DarkMode themes",
        "Any built-in theme or personal preset can be set as the LightMode or DarkMode theme from the Preset list in the Canvas menu",
        "Mouse wheel over the closed preset row switches presets one by one, and the preset list opens upward with more room",
      ], fa: { t: "افزودن ۲۸ تم پیشفرض و دکمه حالت Light/Dark Mode", b: [
        "۲۸ تم آماده جدید (۱۴ تیره و ۱۴ روشن ) به تم های پیشفرض اضافه شد",
        "دکمه خورشید / ماه جدید در نوار عنوان ، بین تم LightMode و DarkMode جابه‌جا می‌شود",
        "هر تم آماده یا پریست شخصی را می‌توان از لیست Preset در منوی Canvas به عنوان تم LightMode یا DarkMode تعیین کرد",
        "چرخ ماوس روی ردیف بسته پریست‌ها ، پریست‌ها را یکی‌یکی عوض می‌کند و لیست پریست‌ها با فضای بیشتر به سمت بالا باز می‌شود",
      ] } },
      { t: "Add Full Screen mode", b: [
        "Full screen mode also covers the Windows taskbar",
        "Full screen is turned on with F11 or its button in the title bar and is exited with Esc",
        "In full screen mode the title bar is hidden and reappears when the mouse moves to the top edge",
      ], fa: { t: "افزودن حالت تمام‌صفحه (Full Screen)", b: [
        "حالت تمام صفحه، فضای Taskbar ویندوز را نیز میپوشاند",
        "حالت تمام‌صفحه با F11 یا دکمه آن در نوار عنوان روشن می‌شود و با Esc خارج می‌شود",
        "در حالت تمام صفحه ، نوار عنوان مخفی می‌شود و با رفتن ماوس به لبه بالا دوباره ظاهر می‌شود",
      ] } },
      { t: "Add News and Sessions On/Off switches to the title bar", b: [
        "The News switch shows or hides the news lines on the chart without changing the filters",
        "The Sessions switch shows or hides the session bands without changing the session settings",
        "While a switch is off, the News or Sessions list is dimmed and blurred and a hint is shown",
        "The state of both switches is kept after the app is restarted",
        "News now has its own panel and button, to the right of the Trade panel",
      ], fa: { t: "افزودن کلید روشن / خاموش News و Sessions به نوار عنوان", b: [
        "کلید News خطوط خبر روی چارت را بدون تغییر فیلترها نمایش میدهد یا مخفی می‌کند",
        "کلید Sessions باندهای سشن را بدون تغییر تنظیمات سشن ها نمایش می‌دهد یا مخفی می‌کند",
        "تا زمانی که کلید خاموش است ، لیست News یا Sessions کم‌رنگ و بلور می‌شود و یک راهنما نمایش داده می‌شود",
        "وضعیت هر دو کلید پس از راه‌اندازی مجدد برنامه حفظ می‌شود",
        "News اکنون پنل و دکمه مخصوص خود را در سمت راست پنل Trade دارد",
      ] } },
      { t: "Blink an object when hovering its row in the Object Tree", b: [
        "Hovering over any Object Tree row makes the same object blink on the chart",
        "Double-clicking an object row in the Object Tree panel only renames it and does not trigger the time jump",
      ], fa: { t: "چشمک زدن شیء با رفتن ماوس روی ردیف آن در Object Tree", b: [
        "با رفتن ماوس روی هر ردیف Object Tree ، همان شیء روی چارت چشمک می‌زند",
        "دابل کلیک روی ردیف های اشیاء در پنل Object Tree ، فقط باعث تغیر نام میشود و پرش زمانی را فعال نمیکند",
      ] } },
      { t: "Keep the downloaded update's versioned file name", b: [
        "The downloaded update file keeps the release's original name together with the version number",
        "EXEs of older versions in the Update folder are no longer deleted when a new version is downloaded",
        "After running the downloaded version, the About tab returns to Check for Updates instead of Open Update Folder",
      ], fa: { t: "حفظ نام نسخه‌دار فایل آپدیت دانلودشده", b: [
        "فایل آپدیت دانلود شده ، نام اصلی Release را همراه با شماره نسخه ثبت میکند",
        "EXE نسخه‌های قدیمی داخل پوشه Update هنگام دانلود نسخه جدید دیگر حذف نمی‌شوند",
        "پس از اجرای نسخه دانلود شده ، تب About به جای Open Update Folder دوباره به Check for Updates برمی‌گردد",
      ] } },
      { t: "Improve the crosshair", b: [
        "The crosshair always moves from candle to candle (time snaps to the nearest candle) and the price stays free",
        "The crosshair is hidden while dragging the price or time axis",
        "Pressing the Alt key no longer locks the crosshair",
      ], fa: { t: "بهبود کراس‌هیر", b: [
        "کراس‌هیر همیشه از کندل به کندل حرکت می‌کند (زمان به نزدیک‌ترین کندل می‌چسبد) و قیمت آزاد می‌ماند",
        "هنگام درگ محور قیمت یا زمان ، کراس‌هیر مخفی می‌شود",
        "فشردن کلید Alt کراسهیر را قفل نمی‌کند",
      ] } },
      { t: "Minor changes", b: [
        "Trade entry and exit points sit on the candle containing them on every timeframe, and an open trade shows only its entry point",
        "The keyboard focus ring was removed from the whole app",
      ], fa: { t: "تغییرات جزئی", b: [
        "نقاط ورود و خروج معاملات در همه تایم‌فریم‌ها روی کندل شامل آن‌ها قرار می‌گیرند و معامله باز فقط نقطه ورود را نمایش می‌دهد",
        "حلقه فوکوس کیبورد از کل برنامه حذف شد",
      ] } },
    ],
  },
  {
    v: "5.1.0",
    updates: [
      { t: "Add AutoFit to rectangles", b: [
        "New AF button in the rectangle's style window header, highlighted while it is On",
        "With AutoFit on, the rectangle's top is the Highest High and its bottom is the Lowest Low of its time range",
        "The values are calculated in the backend from the 1-second candle data, so the result is the same on every timeframe",
        "A rectangle that reaches the last candle follows live data (refreshed at most every 0.5 seconds)",
        "During Replay, the range is cut at the current Replay point",
        "Moving the left or right middle handle keeps AutoFit on; any other handle turns it off",
        "The AutoFit state is saved with the drawing and copied with it",
      ], fa: { t: "افزودن AutoFit به مستطیل", b: [
        "دکمه جدید AF در سربرگ پنجره تنظیمات مستطیل قرار گرفت و تا زمانی که روشن است هایلایت می‌ماند",
        "با روشن بودن AutoFit، سقف مستطیل برابر بالاترین High و کف آن برابر پایین‌ترین Low بازه زمانی مستطیل می‌شود",
        "مقادیر در BackEnd و از روی کندل‌های ۱ ثانیه‌ای محاسبه می‌شوند، بنابراین نتیجه در همه تایم‌فریم‌ها یکسان است",
        "مستطیلی که شامل آخرین کندل Live و یا بازپخش Replay باشد ، داده زنده را برای پیدا کردن بالاترین سقف و پایین ترین کف ، تا اتمام بازه زمانی مستطیل دنبال می‌کند (حداکثر هر ۰٫۵ ثانیه یک‌بار به‌روز می‌شود)",
        "جابه‌جایی نقاط وسط عرض مستطیل ، AutoFit را روشن نگه می‌دارد و جابجایی سایر نقاط سازنده مستطیل AutoFit را خاموش میکند",
        "جابجایی مستطیل توسط کلیک + درگ مرز مستطیل حالت AutoFit را روشن نگه میدارد",
        "وضعیت AutoFit همراه شیء ذخیره و کپی می‌شود",
        "وضعیت AutoFit برای هر مستطیلی که به تازگی رسم میشود به صورت پیش فرض خاموش است",
      ] } },
      { t: "Remove the Auto button from the Timeframes panel", b: [
        "The Auto button and its per-object-type memory were removed from the Timeframes panel of the style window",
        "The timeframe pills are now always edited by hand",
      ], fa: { t: "حذف دکمه Auto از پنل TimeFrames تنظیمات اشیاء", b: [
        "دکمه Auto و حافظه آن برای هر نوع شیء ، از پنل Timeframes تنظیمات اشیاء حذف شد",
        "انتخاب تایم‌فریم‌ نمایش اشیاء اکنون همیشه دستی است",
        "در هر تایم فریم ، امکان ترسیم و یا نمایش شیء در بازه میان دو کندل متوالی وجود ندارد (ترسیمات فقط از راس کندل ها صورت میگیرند)",
      ] } },
      { t: "Snap drawing points to candles horizontally", b: [
        "Trend Line, Rectangle, Vertical Line, Fib Retracement and Fib Expansion points now sit exactly on candles in the horizontal direction, while the price stays free",
        "While placing or dragging, a point snaps to the nearest candle (it moves only after passing the candle's mid-point)",
        "Each panel displays a stored time on the candle that contains it, so objects stay aligned on every timeframe",
        "A Trend Line or Rectangle whose two ends fall on a single candle of a timeframe is not drawn on that timeframe",
        "The Vertical Line time label shows the time of the candle it is drawn on",
      ], fa: { t: "چسبیدن نقاط ترسیم اشیاء به راس کندل ها", b: [
        "نقاط ترسیم اشیاء حالا فقط در راس کندل ها قرار میگیرند(امکان ترسیم در فضای میان دو کندل متوالی حذف شده است )",
        "هنگام رسم یا کلیک+درگ نقاط سازنده شیء ، نقطه به نزدیک‌ترین کندل می‌چسبد",
        "هر پنل ، موقعیت زمانی نقاط سازنده اشیاء را روی کندلی نمایش می‌دهد که آن زمان را در بر دارد",
        "Trend Line یا Rectangle ای که در فضای بین دو کندل متوالی ترسیم شده باشد ، در آن تایم‌فریم دیده نمیشود ( در تایم فریم های پایین تر دیده خواهد شد)",
      ] } },
      { t: "Widen the gap in vertical lines", b: [
        "Vertical lines (Vertical Line object, Daily Break and news lines) now leave a 15px empty gap above the High and below the Low of the candle under them, the same as the crosshair",
        "The crosshair gap was also raised from 10px to 15px",
      ], fa: { t: "فاصله خالی در ترسیم خطوط عمودی ، DailyBreak و News Events", b: [
        "خطوط عمودی ، Daily Break و خطوط خبری بالای High و پایین Low کندل زیر خود ۱۵ پیکسل فاصله خالی می‌گذارند( مانند منطق کراس‌هیر در سابق ) تا مرز پایانی سایه های کندل به خوبی قابل مشاهده بماند",
      ] } },
      { t: "Add Sync Panels To Crosshair shortcut", b: [
        "New \"Sync Panels To Crosshair\" action on the S key in Multichart mode",
        "Every panel except the hovered one jumps to the time of the hovered candle, centered, with Auto Scale on and a fixed zoom",
        "The shortcut can be changed in the Keyboard Shortcuts tab",
      ], fa: { t: "افزودن میانبر Sync Panels To Crosshair در حالت مولتی چارت", b: [
        "شورتکات جدید «Sync Panels To Crosshair» روی کلید S در حالت Multichart اضافه شده است",
        "همه پنل‌ها به‌جز پنلی که موس در آن قرار دارد به زمان کندل زیر ماوس هماهنگ میشوند",
        "این میانبر در تب Keyboard Shortcuts قابل تغییر است",
      ] } },
      { t: "Add default shortcuts for Rectangle and Trend Line", b: [
        "Ctrl + R now selects the Rectangle tool and Ctrl + T selects the Trend Line tool",
        "They are applied once to existing settings, and only if the keys are free and nothing was assigned to those tools",
      ], fa: { t: "افزودن میانبرهای پیش‌فرض برای Rectangle و Trend Line", b: [
        "Ctrl + R ابزار Rectangle و Ctrl + T ابزار Trend Line را انتخاب می‌کند",
      ] } },
      { t: "Keep Jump Time inside the Replay point", b: [
        "While Replay is active, Jump Time never shows candles after the current Replay point, in the single chart and in every Multichart panel",
        "A target time after the Replay point is moved back to it, and a window that reaches it ends exactly at the Replay point",
      ], fa: { t: "محدود کردن Jump Time به نقطه Replay", b: [
        "تا زمانی که Replay فعال است، Jump Time هرگز کندل‌های بعد از نقطه فعلی بازپخش را نشان نمی‌دهد",
        "زمان مقصد بعد از نقطه Replay به همان نقطه برگردانده می‌شود و پنجره‌ای که به آن برسد دقیقاً در نقطه Replay تمام می‌شود",
      ] } },
      { t: "Add Version History tab and new app icon", b: [
        "New Version History tab in Setting, placed above About, with its own icon",
        "Versions, updates and details open as a tree, with an English / Persian switch",
        "The Persian text uses the Vazirmatn font",
        "New app icon in the title bar, still following the theme color",
      ], fa: { t: "افزودن تب Version History و آیکون جدید برنامه", b: [
        "تب جدید Version History در Setting، بالاتر از About و با آیکون مخصوص خودش قرار گرفت",
        "نسخه‌ها، به‌روزرسانی‌ها و جزئیات به‌صورت درختی باز می‌شوند و کلید انتخاب زبان انگلیسی / فارسی دارند",
        "متن فارسی با فونت Vazirmatn نمایش داده می‌شود",
        "آیکون جدید برنامه در نوار عنوان قرار گرفت",
      ] } },
      { t: "Use a native Windows window", b: [
        "The window is now a normal native window: Snap Layouts, edge snapping, Win + Arrow keys, FancyZones and the taskbar all work",
        "Maximize now respects the taskbar, and the window is no longer always on top",
        "Moving and resizing use Windows' own loops; double-clicking the title bar maximizes or restores",
        "The maximize icon follows changes made by Snap or Win + Up",
        "Fixed the native styles not being applied (they now run on the window's own thread) and a drag that could stick to the cursor",
      ], fa: { t: "استفاده از پنجره بومی ویندوز", b: [
        "پنجره حالا یک پنجره بومی عادی است؛ Snap Layouts، چسبیدن به لبه‌ها، کلیدهای Win + جهت‌نما و TaskBar درست کار می‌کنند",
        "حالت Maximize برنامه را نهایتا تا TaskBar بزرگ میکند و پنجره دیگر همیشه روی بقیه نیست",
        "جابه‌جایی و تغییر اندازه با سازوکار خود ویندوز انجام می‌شود و دابل‌کلیک روی نوار ، پنجره را بزرگ یا کوچک می‌کند",
        "آیکون Maximize تغییراتی را که با Snap یا Win + Up ایجاد شود دنبال می‌کند",
        "مشکل اعمال نشدن استایل‌های بومی (حالا روی ترد خود پنجره اجرا می‌شوند) و گیر کردن درگ به نشانگر ماوس رفع شد",
      ] } },
    ],
  },
  {
    v: "5.0.3",
    updates: [
      { t: "Add Market Profile (TPO) overlay", b: [
        "New Market Profile toolbar button in the header turns the profile on and off",
        "Hovering a candle splits its Low–High range into price rows and draws a horizontal bar for each row, showing how much time price spent there",
        "The most-traded row (POC) is highlighted, and the rows holding 70% of the time around it (Value Area) are tinted",
        "Counts are calculated in the backend directly from the 1-second candle data, with the live candle updated about twice a second and finished candles cached",
        "The profile is not drawn on 1s, 5s and 15s charts",
        "During Replay, the profile never reads data past the current Replay point",
      ], fa: { t: "افزودن لایه Market Profile", b: [
        "دکمه جدید Market Profile در نوار بالا، پروفایل را روشن و خاموش می‌کند",
        "با رفتن روی یک کندل، بازه Low تا High آن به ردیف‌های قیمتی تقسیم می‌شود و برای هر ردیف یک میله افقی رسم می‌شود که نشان می‌دهد قیمت چقدر در آنجا مانده است",
        "پرتکرارترین ردیف (POC) پررنگ می‌شود و ردیف‌های اطراف آن که ۷۰٪ زمان را در بر دارند (Value Area) رنگ‌آمیزی می‌شوند",
        "شمارش‌ها در بک‌اند و مستقیماً از کندل‌های ۱ ثانیه‌ای محاسبه می‌شوند؛ کندل زنده حدود دو بار در ثانیه به‌روز می‌شود و کندل‌های تمام‌شده در حافظه نگهداری (Cache) می‌شوند",
        "پروفایل تک کندلی در تایم فریم های ۱، ۵ و ۱۵ ثانیه‌ای رسم نمی‌شود",
        "در حالت Replay، پروفایل هرگز داده‌ای بعد از نقطه پخش Replay نمی‌خواند",
      ] } },
      { t: "Sync Market Profile in Multichart mode", b: [
        "The hovered candle's Low/High travels with the synced crosshair, so the profile also appears on other panels",
        "A panel with the same timeframe shows the profile next to the matching candle",
        "A panel with a lower timeframe shows the profile over the range of the hovered higher-timeframe candle",
        "Nothing is drawn on a panel when the hovered chart has a lower timeframe than that panel",
      ], fa: { t: "همگام‌سازی Market Profile در حالت Multichart", b: [
        "در حالت مولتی چارت پروفایل روی پنل‌های دیگر نیز نمایش داده می‌شود",
        "پروفایل کندل زیر نشانگر موس در پنل تایم فریم بالاتر ، در بازه این کندل در پنل تایم فریم پایین تر نیز ترسیم میشود",
        "اگر پروفایل کندل زیر نشانگر موس ، تایم‌فریم پایین‌تری از پنل مقصد داشته باشد، روی پنل مقصد چیزی رسم نمی‌شود",
      ] } },
      { t: "Add a Market Profile row count setting", b: [
        "New \"Market Profile Rows\" option in the Configuration tab, default 12",
        "Values above 100 are cut to 100 immediately, and values below 2 are raised to 2 when leaving the field",
        "The change applies immediately, without restarting",
      ], fa: { t: "افزودن تنظیم تعداد ردیف‌های Market Profile", b: [
        "گزینه جدید «Market Profile Rows» در تب Configuration با مقدار پیش‌فرض ۱۲ قرار داده شده است",
        "مقادیر بالای ۱۰۰ بلافاصله به ۱۰۰ تبدیل می‌شوند و مقادیر کمتر از ۲ هنگام خروج از فیلد به ۲ افزایش می‌یابند",
        "تغییر بلافاصله و بدون نیاز به راه‌اندازی مجدد اعمال می‌شود",
      ] } },
      { t: "Add a Market Profile range profile to the Ruler", b: [
        "While Market Profile is on, the Ruler draws a profile for its own time range, using the range's own Low and High",
        "The same range is mirrored on every Multichart panel",
        "The normal hover profile is hidden while the Ruler is active",
        "The profile is also drawn on 1s, 5s and 15s charts",
      ], fa: { t: "افزودن Market Profile به Ruler", b: [
        "وقتی Market Profile روشن است، Ruler برای بازه زمانی خودش پروفایل رسم می‌کند و از Low و High همان بازه استفاده می‌کند",
        "این بازه روی تمام پنل‌های Multichart هم نمایش داده می‌شود",
        "تا زمانی که Ruler فعال است، نمایش پروفایل تک کندلی مخفی می‌ماند",
        "این نوع پروفایل چند کندلی روی نمودارهای ۱، ۵ و ۱۵ ثانیه‌ای نیز رسم می‌شود",
      ] } },
      { t: "Add dynamic Fibonacci levels to the Ruler", b: [
        "While Market Profile is off, the Ruler draws retracement levels from 10% to 100% in 10% steps",
        "0% is the current mouse point and 100% is the Ruler's start point",
        "Percentages are written to the left of the range, at the same size as the Ruler label (the Canvas text size), with no prices",
        "The 50% level is drawn as a thicker solid gold line, and the others are thin dashed lines",
        "The levels are mirrored on every Multichart panel",
      ], fa: { t: "افزودن سطوح فیبوناچی پویا به Ruler", b: [
        "وقتی Market Profile خاموش است، Ruler سطوح اصلاحی را از ۱۰٪ تا ۱۰۰٪ با گام‌های ۱۰٪ رسم می‌کند",
        "۰٪ نقطه فعلی ماوس و ۱۰۰٪ نقطه شروع Ruler است",
        "درصدها در سمت چپ بازه و هم‌اندازه با برچسب Ruler (اندازه متن در تنظیمات Canvas) نوشته می‌شوند",
        "سطح ۵۰٪ با خط ضخیم‌تر، ممتد و طلایی و بقیه با خطوط نازک و خط‌چین رسم می‌شوند",
        "سطوح روی تمام پنل‌های Multichart هم نمایش داده می‌شوند",
      ] } },
      { t: "Fix Ruler zoom and pan behavior", b: [
        "The Ruler's start point now follows its time when you zoom or pan, instead of staying at a fixed screen position",
        "The Ruler is repainted on zoom and pan on every panel",
      ], fa: { t: "رفع مشکل زوم و پن در Ruler", b: [
        "نقطه شروع Ruler حالا هنگام زوم یا پن همراه زمان خودش حرکت می‌کند و روی یک موقعیت ثابت صفحه نمی‌ماند",
        "Ruler هنگام زوم و پن روی تمام پنل‌ها دوباره رسم می‌شود",
      ] } },
      { t: "Add keyboard shortcuts for Replay and Market Profile", b: [
        "New Replay shortcuts: Play / Pause (→), Slower Speed (↑) and Faster Speed (↓)",
        "Speed changes apply live while playing and stop at the first and last speed options",
        "Replay shortcuts do nothing, and leave the key alone, when Replay is not active",
        "New \"Market Profile: On / Off\" shortcut on the P key, working with any letter case and with a Persian keyboard layout",
        "Holding a shortcut key no longer repeats the action for these shortcuts",
        "The new actions are placed in the table after Fib Expansion",
      ], fa: { t: "افزودن کلیدهای میانبر برای Replay و Market Profile", b: [
        "میانبرهای جدید Replay: پخش / توقف (→)، سرعت کمتر (↑) و سرعت بیشتر (↓)",
        "تغییر سرعت هنگام پخش به‌صورت زنده اعمال می‌شود",
        "وقتی Replay فعال نیست، میانبرهای Replay هیچ کاری نمی‌کنند و کلید را آزاد می‌گذارند",
        "میانبر جدید «Market Profile: On / Off» روی کلید P",
        "نگه داشتن کلید میانبر عمل را برای این میانبرها تکرار نمی‌کند",
      ] } },
      { t: "Fix the Keyboard Shortcuts table layout", b: [
        "The header row (Action / Shortcut) is now fixed, and the scrollbar runs beside the rows only",
        "Removed the white strip above the scrollbar that broke the header background",
        "The header and the rows share the same column widths and scrollbar gutter",
      ], fa: { t: "رفع مشکل چیدمان جدول Keyboard Shortcuts", b: [
        "ردیف سربرگ (Action / Shortcut) حالا ثابت است و اسکرول‌بار فقط کنار ردیف‌ها قرار دارد",
        "نوار سفید بالای اسکرول‌بار که پس‌زمینه سربرگ را خراب می‌کرد حذف شد",
        "سربرگ و ردیف‌ها عرض ستون‌ها و فضای اسکرول‌بار یکسانی دارند",
      ] } },
      { t: "Fix Replay not turning off when Select Date is dismissed", b: [
        "Closing the Select Date window with X, Cancel, Esc or a click outside, before a start point is chosen, now turns Replay off completely",
        "The bottom bar closes, the header icon returns to unselected, and the chart goes back to live data",
        "If Replay is already running and you only reopen the window and cancel, Replay continues unchanged",
      ], fa: { t: "رفع مشکل خاموش نشدن Replay هنگام بستن Select Date", b: [
        "بستن پنجره انتخاب زمان با X، Cancel، Esc یا کلیک بیرون از آن، پیش از انتخاب نقطه شروع، حالا Replay را کاملاً خاموش می‌کند یعنی نوار پایین بسته می‌شود، آیکون نوار بالا به حالت انتخاب‌نشده برمی‌گردد و نمودار به داده زنده برمی‌گردد",
        "اگر Replay از قبل در حال اجرا باشد و فقط پنجره انتخاب زمان را باز و بسته کنید، Replay بدون تغییر ادامه می‌یابد",
      ] } },
      { t: "Add a Ruler button to the toolbar", b: [
        "New Ruler button with a ruler icon, placed right after Fib Expansion",
        "Click the button, then click on a chart to start the Ruler and click again to end it; same as Shift+Left Click",
        "The button is released after the start click, and also by Esc or by picking any other tool",
        "New fixed \"Object: Ruler\" row in the Keyboard Shortcuts tab, after Vertical Line, showing Shift + Left Click; it cannot be changed or cleared",
      ], fa: { t: "افزودن دکمه Ruler به نوار ابزار", b: [
        "دکمه جدید Ruler با آیکون خط‌کش در نوار ابزار قرار گرفت",
        "روی دکمه و سپس روی نمودار کلیک کنید تا Ruler شروع شود و با کلیک دوباره پایان یابد یا از طریق شورتکات Shift + کلیک چپ اقدام کنید",
        "ردیف ثابت جدید «Object: Ruler» در تب Keyboard Shortcuts، قابل تغییر یا پاک کردن نیست",
      ] } },
      { t: "Show shortcuts in toolbar tooltips", b: [
        "Hovering a toolbar button now shows the tool name followed by its shortcut in brackets, for example Horizontal Line (Ctrl + H) and Ruler (Shift + Left Click)",
        "Tools without a shortcut show only their name",
        "Shortcuts assigned, changed or cleared in the Keyboard Shortcuts tab are reflected in the tooltips immediately",
      ], fa: { t: "نمایش میانبرها در راهنمای ابزارها", b: [
        "با رفتن روی دکمه‌های نوار ابزار، نام ابزار و سپس میانبر آن داخل پرانتز نمایش داده می‌شود؛ مثلاً Horizontal Line (Ctrl + H) و Ruler (Shift + Left Click)",
        "ابزارهای بدون میانبر فقط نامشان نمایش داده می‌شود",
        "میانبرهایی که در تب Keyboard Shortcuts تنظیم، تغییر یا پاک شوند بلافاصله در راهنما اعمال می‌شوند",
      ] } },
      { t: "Update the Fib Retracement icon", b: [
        "The Fib Retracement toolbar icon now shows three lines of equal length, so it no longer looks like the Market Profile icon",
      ], fa: { t: "به‌روزرسانی آیکون Fib Retracement", b: [
        "آیکون Fib Retracement در نوار ابزار حالا سه خط هم‌طول نشان می‌دهد تا دیگر شبیه آیکون Market Profile نباشد",
      ] } },
    ],
  },
  {
    v: "5.0.2",
    updates: [
      { t: "Improve crosshair behavior and multichart sync", b: [
        "The vertical crosshair line now has a 15px empty gap above the High and below the Low of the nearest candle, so the wicks stay visible",
        "In Multichart mode, the synced crosshair time is rounded down to each panel's own timeframe",
        "In Multichart mode, hovering a candle on a higher-timeframe chart now shows that candle's range on lower-timeframe charts",
        "The default mouse pointer is hidden over the chart plot area so it doesn't overlap the crosshair (drawing and ruler cursors are unchanged)",
      ], fa: { t: "بهبود رفتار کراس‌هیر و همگام‌سازی Multichart", b: [
        "خط عمودی کراس‌هیر حالا بالای High و پایین Low کندل ، ۱۵ پیکسل فاصله خالی دارد تا مرز پایان سایه‌ها دیده شوند",
        "در حالت Multichart، زمان کراس‌هیر همگام به پایین و بر اساس تایم‌فریم هر پنل گرد می‌شود",
        "در حالت Multichart، رفتن روی یک کندل در پنل تایم‌فریم بالاتر، بازه آن کندل را روی پنل های تایم‌فریم پایین‌تر نشان می‌دهد",
        "نشانگر پیش‌فرض ماوس روی نمودار مخفی می‌شود تا با نمایش کراس هیر تداخل نکند (نشانگرهای رسم و Ruler بدون تغییر مانده است)",
      ] } },
    ],
  },
  {
    v: "5.0.1",
    updates: [
      { t: "Synced Crosshair", b: [
        "Synced Crosshair Across Multi-Chart Panels: hovering any panel now shows the same time and price crosshair on all panels",
      ], fa: { t: "کراس‌هیر همگام در حالت مولتی چارت", b: [
        "رفتن روی هر پنل حالا همان زمان و قیمت را روی تمام پنل‌ها نشان می‌دهد",
      ] } },
    ],
  },
  {
    v: "5.0.0",
    updates: [
      { t: "Economic News", b: [
        "Economic News added: news lines and impact dots are drawn on the chart (color by impact level)",
        "Hovering a dot shows the news details",
        "News is also shown on all charts in Multi-Chart",
        "New \"News\" tab in the Trade panel, with a day-by-day list",
        "News tab: Impact and Currency filters (shared with the chart), date jump with a calendar, a Today button, and a Refresh button",
        "News filters are saved and restored after restart",
        "Hovering a news item in the list highlights its dot on the chart",
        "Clicking a dot scrolls the list, and clicking a list item jumps the chart to it",
        "New \"Economic News\" section in Market Data Overview, with a Price Data / Economic News switch",
        "Weekly download status view, with a Chart / Log toggle",
        "BackFill for missing weeks and Extend back to a chosen date",
        "Proxy options for the news download (Auto / Manual, Socks5 / HTTP, port)",
        "Min/Max wait time between downloaded weeks is now adjustable in settings",
        "Missed news weeks are now synced automatically once a week",
        "New required packages added: curl_cffi and beautifulsoup4",
      ], fa: { t: "اخبار اقتصادی", b: [
        "اخبار اقتصادی اضافه شد: خطوط عمودی خبر و نقطه‌های شدت تاثیر روی نمودار رسم می‌شوند (رنگ بر اساس میزان تاثیر خبر است : قرمز : زیاد - زرد : معمولی - خاکستری : بی اثر)",
        "رفتن روی یک نقطه، جزئیات خبر را نشان می‌دهد",
        "اخبار روی تمام پنل های Multi-Chart نیز نمایش داده می‌شوند",
        "تب جدید «News» در پنل Trade، با فهرست روزبه‌روز",
        "تب News: فیلترهای Impact و Currency ، پرش به تاریخ با تقویم، دکمه Today و دکمه Refresh",
        "فیلترهای اخبار ذخیره می‌شوند و بعد از راه‌اندازی مجدد بازیابی می‌شوند",
        "رفتن روی یک خبر در فهرست، نقطه آن را روی نمودار هایلایت می‌کند",
        "کلیک روی یک نقطه خبری ، فهرست را به آن تاریخ جابجا می‌کند و کلیک روی یک خبر در فهرست، نمودار را به آن زمان جابجا میکند",
        "بخش جدید «Economic News» در Market Data Overview قرار داده شد",
        "نمای وضعیت دانلود هفتگی، با کلید Chart / Log",
        "BackFill برای هفته‌های جاافتاده و Extend برای رفتن به عقب تا یک تاریخ دلخواه",
        "گزینه‌های پروکسی برای دانلود اخبار (Auto / Manual، Socks5 / HTTP، پورت)",
        "حداقل/حداکثر زمان انتظار بین دانلود هفته‌ها حالا در تنظیمات قابل تنظیم است",
        "هفته‌های خبری جاافتاده هر هفته یک‌بار خودکار همگام می‌شوند",
        "پکیج‌های مورد نیاز جدید اضافه شد: curl_cffi و beautifulsoup4",
      ] } },
      { t: "Replay Trading", b: [
        "Practice trading inside Bar Replay with a simulated account, with no broker needed",
        "Settings for Balance, Leverage, Commission and Spread, with \"Auto\" values taken from your real account",
        "Live-like P/L, History and Cumulative P/L for replay trades",
        "A simulated ASK line is drawn in Replay",
        "Replay account strip (Balance / Equity) added to the Trade panel",
        "Replay now proposes to resume from where the previous replay stopped",
        "Replay start and timeframe change now show only the partial candle up to the playhead",
        "The chart no longer jumps past the replay playhead",
        "The playhead is saved while Replay runs and when the window closes",
        "Objects drawn during Replay are now kept in a single \"Replay Objects\" folder",
        "The folder is visible while Replay is on and hidden when it is off",
        "Replay's temporary hiding is no longer saved to disk",
      ], fa: { t: "معامله در Replay", b: [
        "امکان ایجاد معامله در حالت Replay با حساب شبیه‌سازی‌شده و بدون نیاز به بروکر اضافه شد",
        "تنظیمات Balance، Leverage، Commission و Spread، در گزینه «Auto» از مقادیر موجود در تاریخچه حساب واقعی استفاده میکند",
        "P/L، History و Cumulative P/L شبیه حالت زنده برای معاملات Replay",
        "خط ASK شبیه‌سازی‌شده در Replay نیز ترسیم می‌شود و از طریق تنظیمات Canvas قابل فعال سازی است",
        "نوار خلاصه وضعیت حساب (Balance / Equity) به پنل Trade اضافه شد",
        "تاریخ و زمان Replay قبلی در حافظه برنامه میماند و در اجراهای بعدی از همان زمان ادامه میابد",
        "شروع Replay و تغییر تایم‌فریم حالا فقط کندل ناقص تا نقطه پخش را نشان می‌دهند",
        "نمودار دیگر از نقطه پخش Replay جلو نمی‌پرد",
        "اشیای رسم‌شده در Replay حالا در یک پوشه مجزا «Replay Objects» نگهداری می‌شوند",
        "آبجکت های پوشه در حالت Replay دیده می‌شود و در خارچ شدن از آن مخفی میشود",
      ] } },
      { t: "Broker Clock & Timezone", b: [
        "New \"Broker clock\" section in the Sessions & Timezone tab (Auto / US / Europe / Fixed UTC / Custom)",
        "Automatic detection of the broker's clock rule, with a Detect button and a report",
        "The broker clock rule is stored separately for each broker server",
        "DST-aware time shifting across the chart, crosshair, sessions and trade lists",
        "The app now warns when the broker clock stops matching the saved rule",
        "The old constant daily time-offset check was removed",
        "\"Enable Local Timezone\" is now off by default and only works once a broker clock rule is known",
        "Sessions can now use their own exchange time zone (for example Europe/London)",
        "Sessions preset is now recognised by its content",
        "New tests added for broker timezone, session zones and the JS timezone code",
      ], fa: { t: "ساعت بروکر و منطقه زمانی", b: [
        "بخش جدید «Broker clock» در تب Sessions & Timezone",
        "تشخیص خودکار قانون ساعت بروکر، با دکمه Detect و گزارش آن",
        "قانون ساعت بروکر برای هر سرور بروکر جداگانه ذخیره می‌شود",
        "جابجایی در زمان گذشته ، ساعت سشن ها و اخبار اقتصادی را منطبق با ساعات تابستانی به صورت خودکار تغیر میدهد",
        "برنامه وقتی ساعت بروکر با قانون ذخیره‌شده نمی‌خواند هشدار می‌دهد",
        "بررسی قدیمیِ ثابت اختلاف زمانی روزانه حذف شد",
        "«Enable Local Timezone» حالا به‌صورت پیش‌فرض خاموش است و فقط وقتی قانون ساعت بروکر مشخص باشد کار می‌کند",
        "سشن‌ها حالا می‌توانند براساس ساعت زمانی محلی خودشان تنظیم شوند ( بدون نیاز به تغیر در ساعات تابستانی)",
        "پریست سشن‌ها حالا از روی محتوایش شناسایی می‌شود",
        "تست‌های جدید برای منطقه زمانی بروکر، مناطق زمانی سشن‌ها و کد زمانی جاوااسکریپت اضافه شد",
      ] } },
      { t: "Trade Panel", b: [
        "Focus Lock added: clicking a trade box locks the chart to that trade's lines",
        "Locked trade lines are drawn thicker, and other trades can't be selected or dragged",
        "Right-click ends Focus Lock",
        "The \"Off\" option was removed from the Take Profit chips",
        "A \"Take profit lock\" row was added under Commission",
        "Open trades and History items were restyled with sharp boxes and a colored left bar (profit / loss / break-even)",
        "A newly opened trade now starts selected",
        "Live Commission row added",
      ], fa: { t: "پنل معامله", b: [
        "Focus Lock اضافه شد: کلیک روی باکس یک معامله، نمودار را روی خطوط همان معامله قفل می‌کند",
        "خطوط معامله قفل‌شده ضخیم‌تر رسم می‌شوند و معاملات دیگر قابل انتخاب یا کشیدن نیستند",
        "کلیک راست، Focus Lock را پایان می‌دهد",
        "ردیف «Take profit lock» زیر Commission اضافه شد",
        "معاملات باز و آیتم‌های History با باکس‌های گوشه‌تیز و نوار رنگی سمت چپ (سود / ضرر / سربه‌سر) بازطراحی شدند",
        "معاملات تازه‌باز‌شده حالا از ابتدا به صورت انتخاب شده Selected است",
        "ردیف Commission زنده اضافه شد",
      ] } },
      { t: "UI Improvements", b: [
        "Settings dropdowns now use a themed popup instead of the native OS popup",
        "The canvas preset dropdown shows the preset name when the current settings match one exactly",
        "Object panel folders are now collapsed whenever the panel opens",
        "Themed symbol dropdown for the broker clock detection",
        "The log panel can now filter lines by category",
        "Light themes got adjusted colors for the date picker and dropdown selection",
      ], fa: { t: "بهبودهای رابط کاربری", b: [
        "منوهای کشویی تنظیمات حالا به‌جای پاپ‌آپ بومی سیستم‌عامل از پاپ‌آپ هماهنگ با تم استفاده می‌کنند",
        "منوی کشویی پریست Canvas وقتی تنظیمات فعلی دقیقاً با یک پریست یکی باشد، نام آن پریست را نشان می‌دهد",
        "منوی کشویی Symbols هماهنگ با تم",
        "پنل Log حالا می‌تواند لاگ ها را بر اساس دسته بندی فیلتر کند",
        "تم‌های روشن برای انتخابگر تاریخ و انتخابگر منوی کشویی، رنگ‌های اصلاح‌شده گرفتند",
      ] } },
    ],
  },
  {
    v: "4.1.0",
    updates: [
      { t: "Text on Lines", b: [
        "Trend, horizontal and vertical lines can now carry their own text",
        "Click the \"+ Add text\" button on a selected line, or double-click the text, to edit it directly on the chart",
        "While a line and its text are both selected, the mouse wheel changes the font size",
        "The line is drawn with a gap where the text sits",
        "The text stays visible at the edge of the chart while you scroll (horizontal and vertical lines)",
        "New \"Text\" section in the drawing context menu: font size, placement (Top / Middle / Bottom), position on the line, and a text box",
        "Cloning a line also copies its text",
        "Presets can now save and restore a line's text, and the text is saved with the drawings",
      ], fa: { t: "متن روی خطوط", b: [
        "امکان نوشتن متن در خطوط Trend، افقی و عمودی اضافه شد",
        "روی دکمه «+ Add text» در یک خط انتخاب‌شده کلیک کنید یا روی متن دوبار کلیک کنید تا روی چارت مستقیما متن را وارد کنید یا آنرا ویرایش کنید",
        "وقتی متن خط انتخاب شده‌ است، اسکرول غلطک ماوس اندازه فونت را تغییر می‌دهد",
        "بخش جدید «Text» در منوی راست‌کلیک آبجکت ها اضافه شده: اندازه فونت، جایگاه (Top / Middle / Bottom)، موقعیت روی خط و باکس ورودی متن",
        "کپی کردن یک خط، متن آن را هم کپی می‌کند",
        "پریست‌ها حالا می‌توانند متن خط را ذخیره و بازیابی کنند",
      ] } },
      { t: "Ctrl Magnet for Drawing", b: [
        "Holding Ctrl while placing or dragging a point snaps it to the nearest candle's High, body top, body bottom or Low",
        "Works for horizontal and vertical lines too",
        "The crosshair moves to the snapped point, and Ctrl shows the magnet crosshair even before the first click",
      ], fa: { t: "آهنربای Ctrl برای رسم", b: [
        "نگه داشتن Ctrl هنگام کشیدن یک نقطه، آن را به High، بالای بدنه، پایین بدنه یا Low نزدیک‌ترین کندل می‌چسباند",
        "برای خطوط افقی هم کار می‌کند",
      ] } },
      { t: "Themes", b: [
        "The \"Ivory White\" theme is replaced by a new light theme called \"Lavender\", with its own colors for the chart and the UI",
        "The \"Emerald Black\" theme is removed",
        "A new --on-accent color variable is added",
      ], fa: { t: "تم‌ها", b: [
        "تم «Ivory White» با یک تم روشن جدید به نام «Lavender» جایگزین شد که رنگ‌های مخصوص خودش را برای نمودار و رابط دارد",
        "تم «Emerald Black» حذف شد",
        "یک متغیر رنگی جدید به نام --on-accent اضافه شد",
      ] } },
    ],
  },
  {
    v: "4.0.2",
    updates: [
      { t: "Interface Scale", b: [
        "New \"Interface Scale\" dropdown (50% / 75% / 100% / 125% / 150%) added at the top of the Canvas tab in Settings",
        "Whole UI (panels, icons, fonts, chart text) is zoomed natively, default 100%",
        "Scale choice is saved in its own file and is not part of Canvas presets",
        "Saved scale is applied at startup before the chart is built; page stays hidden until then to avoid a flash at the wrong size",
        "Window minimum size and first-launch window size now follow the zoom level",
        "Mouse-wheel chart zoom is corrected so it feels the same at any scale above 100%",
        "New ui_scale module (Python) and ui-scale.js (frontend) added",
      ], fa: { t: "مقیاس رابط کاربری", b: [
        "منوی کشویی جدید «Interface Scale» (۵۰٪ / ۷۵٪ / ۱۰۰٪ / ۱۲۵٪ / ۱۵۰٪) بالای تب Canvas در تنظیمات اضافه شد",
        "کل رابط (پنل‌ها، آیکون‌ها، فونت‌ها و متن نمودار) به‌صورت بومی زوم می‌شود؛ پیش‌فرض ۱۰۰٪",
        "انتخاب مقیاس در فایل جداگانه‌ای ذخیره می‌شود و جزو پریست‌های Canvas نیست",
        "مقیاس ذخیره‌شده هنگام شروع و پیش از ساخت نمودار اعمال می‌شود؛ صفحه تا آن زمان مخفی می‌ماند",
        "زوم روی نمودار اصلاح شد تا در هر مقیاس بالای ۱۰۰٪ حس یکسانی داشته باشد",
        "ماژول جدید ui_scale (پایتون) و ui-scale.js (فرانت‌اند) اضافه شد",
      ] } },
      { t: "Window Drag & Resize", b: [
        "Window drag and edge/corner resize now use the real cursor position, so they stay exact at any zoom",
        "Resize grips keep the same on-screen size at any scale",
        "Log panel resize handle now uses CSS pixels so it works correctly when zoomed",
      ], fa: { t: "کشیدن و تغییر اندازه پنجره", b: [
        "کشیدن پنجره و تغییر اندازه از لبه/گوشه حالا از موقعیت واقعی نشانگر استفاده می‌کنند، پس در هر زومی دقیق می‌مانند",
        "دستگیره‌های تغییر اندازه در هر مقیاس اندازه یکسانی روی صفحه دارند",
        "دستگیره تغییر اندازه پنل Log حالا از پیکسل CSS استفاده می‌کند تا هنگام زوم درست کار کند",
      ] } },
      { t: "Maximized Window Behavior", b: [
        "Maximized window is now topmost only while active, so Alt+Tab and other apps can come in front",
        "Manual drag or resize now properly ends maximized mode and removes topmost",
      ], fa: { t: "رفتار پنجره ماکسیمایز", b: [
        "پنجره ماکسیمایز فقط وقتی فعال است Topmost می‌شود، پس Alt+Tab و برنامه‌های دیگر می‌توانند جلو بیایند",
        "کشیدن یا تغییر اندازه دستی حالا حالت ماکسیمایز و Topmost را درست پایان می‌دهد",
      ] } },
      { t: "Candle Loading", b: [
        "Initial candle count and lazy-load chunk size now scale with the Interface Scale (smaller scale loads more candles to avoid gaps)",
      ], fa: { t: "بارگذاری کندل‌ها", b: [
        "تعداد اولیه کندل‌ها و اندازه بسته‌های بارگذاری تدریجی حالا با Interface Scale مقیاس می‌گیرند (مقیاس کوچک‌تر کندل بیشتری برای جلوگیری از شکاف بارگذاری می‌کند)",
      ] } },
    ],
  },
  {
    v: "4.0.1",
    updates: [
      { t: "Notifications", b: [
        "New \"Disable Connection Notifications\" option added to Settings > Configuration (on by default)",
        "MT5 connection toasts (connection lost / Connected / Sync) are now hidden when it is on; status dot unaffected",
        "Default \"Max Notifications Shown\" changed from 12 to 2",
      ], fa: { t: "اعلان‌ها", b: [
        "گزینه جدید «Disable Connection Notifications» در Settings > Configuration اضافه شد (به‌صورت پیش‌فرض روشن)",
        "توست‌های اتصال MT5 (قطع اتصال / Connected / Sync) وقتی این گزینه روشن است مخفی می‌شوند؛ نقطه وضعیت بدون تغییر است",
        "پیش‌فرض «Max Notifications Shown» از ۱۲ به ۲ تغییر کرد",
      ] } },
      { t: "Sessions Presets", b: [
        "Session preset names are now unique; saving with an existing name updates that preset instead of creating a duplicate",
        "Duplicate-name presets saved by older versions are merged automatically on load (newest wins)",
      ], fa: { t: "پریست‌های سشن", b: [
        "نام پریست‌های سشن حالا یکتا است؛ ذخیره با نام تکراری، همان پریست را به‌روز می‌کند و پریست تکراری نمی‌سازد",
        "پریست‌های هم‌نامِ ذخیره‌شده با نسخه‌های قدیمی هنگام بارگذاری خودکار ادغام می‌شوند (جدیدترین برنده است)",
      ] } },
      { t: "Drawing Fix", b: [
        "Fixed Shift-drag on a rectangle corner: the rectangle no longer collapses to zero height",
      ], fa: { t: "رفع مشکل رسم", b: [
        "کشیدن با Shift روی گوشه مستطیل اصلاح شد: مستطیل دیگر به ارتفاع صفر جمع نمی‌شود",
      ] } },
      { t: "Live Reward & Stable Numbers", b: [
        "Open-trade entry line label now shows live reward multiple (e.g. \"Sell#2.23\", \"Buy#0.00\"); pending orders keep their old label",
        "Reward uses BID for Buy and ASK for Sell, never goes below 0.00, and updates on every price tick",
        "Trade panel: new \"Reward #x.xx\" field next to BE on each open trade",
        "New InterTab font (Inter with equal-width digits) added for chart canvas text",
        "Chart is repainted once after the font loads so labels switch to it",
        "Trade panel P/L, Net Profit and Reward now use tabular digits so they no longer jitter horizontally",
      ], fa: { t: "Reward زنده و اعداد ثابت", b: [
        "برچسب خط ورود معامله باز حالا ضریب Reward زنده را نشان می‌دهد (مثلاً «Sell#2.23»، «Buy#0.00»)؛ سفارش‌های Pending برچسب قبلی خود را نگه می‌دارند",
        "Reward برای Buy از BID و برای Sell از ASK استفاده می‌کند، هرگز زیر ۰٫۰۰ نمی‌رود و با هر تیک قیمت به‌روز می‌شود",
        "پنل Trade: فیلد جدید «Reward #x.xx» کنار BE در هر معامله باز",
        "فونت جدید InterTab (Inter با ارقام هم‌عرض) برای متن Canvas نمودار اضافه شد",
        "نمودار پس از بارگذاری فونت یک‌بار دوباره رسم می‌شود تا برچسب‌ها به آن تغییر کنند",
        "P/L، Net Profit و Reward در پنل Trade حالا از ارقام جدولی استفاده می‌کنند، پس دیگر به‌صورت افقی نمی‌لرزند",
      ] } },
    ],
  },
  {
    v: "4.0.0",
    updates: [
      { t: "Time & Timezone", b: [
        "Display clock switched to system time (broker time kept internally)",
        "Daily automatic broker/system offset detection",
        "Time pickers, Jump-to-Time, Replay and axis labels use system time",
      ], fa: { t: "زمان و منطقه زمانی", b: [
        "ساعت نمایشی به ساعت سیستم تغییر کرد (ساعت بروکر به‌صورت داخلی نگه داشته می‌شود)",
        "تشخیص خودکار روزانه اختلاف ساعت بروکر و سیستم",
        "انتخابگرهای زمان، Jump-to-Time، Replay و برچسب‌های محور از ساعت سیستم استفاده می‌کنند",
      ] } },
      { t: "Sessions & Timezone Tab", b: [
        "New \"Sessions & Timezone\" tab in Settings",
        "Trading session bands drawn under candles",
        "Session presets (built-in DST/Standard, custom save/rename/delete)",
      ], fa: { t: "تب Sessions & Timezone", b: [
        "تب جدید «Sessions & Timezone» در تنظیمات",
        "نوارهای سشن معاملاتی زیر کندل‌ها رسم می‌شوند",
        "پریست‌های سشن (داخلی DST/Standard، با ذخیره/تغییر نام/حذف سفارشی)",
      ] } },
      { t: "Settings Panel Redesign", b: [
        "New table layout (Item / Color / Style / Size)",
        "Grid line label and swatch cleanup",
        "Sessions tab: built-in presets added, on by default",
      ], fa: { t: "بازطراحی پنل تنظیمات", b: [
        "چیدمان جدولی جدید (Item / Color / Style / Size)",
        "پاکسازی برچسب خطوط شبکه و نمونه رنگ‌ها",
        "تب Sessions: پریست‌های داخلی اضافه شد و به‌صورت پیش‌فرض روشن است",
      ] } },
      { t: "Settings Polish", b: [
        "Keyboard Shortcuts: fixed header, scrolling table only",
        "Sessions header scrollbar-gutter alignment fix",
        "Row spacing and layout fixes",
      ], fa: { t: "بهبود ظاهر تنظیمات", b: [
        "Keyboard Shortcuts: سربرگ ثابت، فقط جدول اسکرول می‌شود",
        "رفع ناهم‌ترازی فضای اسکرول‌بار در سربرگ Sessions",
        "اصلاح فاصله ردیف‌ها و چیدمان",
      ] } },
      { t: "Sessions Dropdown Polish", b: [
        "Floating preset dropdown lists",
        "Extra spacing between Sessions & Timezone rows",
      ], fa: { t: "بهبود دراپ‌داون Sessions", b: [
        "فهرست‌های شناور دراپ‌داون پریست",
        "فاصله بیشتر بین ردیف‌های Sessions & Timezone",
      ] } },
      { t: "Timeframe & Symbol Pickers", b: [
        "Inline segmented timeframe picker with staggered animation",
        "Redesigned symbol picker and pin icon",
        "Neutral selection styling, minimal icons and tighter spacing",
        "Larger icons in Settings sidebar",
      ], fa: { t: "انتخابگرهای تایم‌فریم و نماد", b: [
        "انتخابگر تایم‌فریم قطعه‌ای درون‌خطی با انیمیشن پله‌ای",
        "انتخابگر نماد و آیکون پین بازطراحی شد",
        "استایل انتخاب خنثی، آیکون‌های مینیمال و فاصله‌گذاری فشرده‌تر",
        "آیکون‌های بزرگ‌تر در نوار کناری تنظیمات",
      ] } },
      { t: "Settings Alignment & Fonts", b: [
        "Alignment fix across all tabs",
        "About and Configuration pages restyled",
        "Inter font bundled locally (offline-safe)",
        "Unified font family across canvas drawings (ruler, trade hover, etc.)",
      ], fa: { t: "هم‌ترازی و فونت‌ها در تنظیمات", b: [
        "رفع ناهم‌ترازی در همه تب‌ها",
        "صفحات About و Configuration با ظاهر جدید",
        "فونت Inter به‌صورت محلی همراه برنامه شد (مناسب حالت آفلاین)",
        "خانواده فونت یکسان برای ترسیمات Canvas (Ruler، Trade hover و غیره)",
      ] } },
      { t: "Object Settings Panel Redesign & Notifications", b: [
        "Editable name with lock in the header",
        "Simplified Fill/Border/Line rows and Middle Line layout",
        "Eyedropper (\"Pick from screen\") removed",
        "Color picker click-handling fix",
        "Bottom-left toast stack with icons, close button and progress bar",
        "Duplicate messages merged with ×N badge",
        "Timer starts after mouse movement; pauses on hover",
        "New Configuration options: toast duration and max count",
        "Configuration page flat-list redesign",
      ], fa: { t: "بازطراحی پنل تنظیمات اشیا و اعلان‌ها", b: [
        "نام قابل ویرایش با قفل در سربرگ",
        "ردیف‌های ساده‌شده Fill/Border/Line و چیدمان Middle Line",
        "قطره‌چکان («Pick from screen») حذف شد",
        "رفع مشکل مدیریت کلیک در انتخابگر رنگ",
        "پشته توست پایین-چپ با آیکون، دکمه بستن و نوار پیشرفت",
        "پیام‌های تکراری با نشان ×N ادغام می‌شوند",
        "تایمر پس از حرکت ماوس شروع می‌شود و هنگام هاور متوقف می‌شود",
        "گزینه‌های جدید Configuration: مدت نمایش توست و حداکثر تعداد",
        "بازطراحی صفحه Configuration به‌صورت فهرست تخت",
      ] } },
      { t: "Docs & Files", b: [
        "About.md rewritten (shorter, reorganized)",
        "New files: sessions_store.py, time_offset_store.py, sessions.js, tz.js, vendor/fonts/",
      ], fa: { t: "مستندات و فایل‌ها", b: [
        "About.md بازنویسی شد (کوتاه‌تر و بازسازماندهی‌شده)",
        "فایل‌های جدید: sessions_store.py، time_offset_store.py، sessions.js، tz.js، vendor/fonts/",
      ] } },
    ],
  },
  {
    v: "3.0.3",
    updates: [
      { t: "History Card Hover", b: [
        "Hovering a card in the History tab now highlights it (green for profit, red for loss). The hovered trade is drawn on every chart panel. Focus stays until the mouse leaves the whole list, so gaps and day labels no longer cause flicker.",
      ], fa: { t: "هایلایت کارت در History", b: [
        "رفتن روی یک کارت در تب History حالا آن را هایلایت می‌کند (سبز برای سود، قرمز برای ضرر). معامله هاورشده روی تمام پنل‌های نمودار رسم می‌شود. فوکوس تا زمانی که ماوس کل فهرست را ترک نکند باقی می‌ماند، پس فاصله‌ها و برچسب روزها دیگر باعث پرش و سوسو نمی‌شوند.",
      ] } },
      { t: "Click to Jump", b: [
        "Clicking a History card jumps all panels to the trade's mid-time, using the same path as the Object Tree jump. A hint is shown if the time is outside the available data range.",
      ], fa: { t: "کلیک برای پرش", b: [
        "کلیک روی یک کارت History، تمام پنل‌ها را به زمان میانی معامله می‌برد و از همان مسیر پرش Object Tree استفاده می‌کند. اگر زمان خارج از بازه داده موجود باشد، یک راهنما نمایش داده می‌شود.",
      ] } },
      { t: "Trade Overlay on Chart", b: [
        "A new trade-hover.js module was added. A light canvas is created per panel on hover and removed on leave. Price labels appear as native axis price lines, and time labels appear as axis pills that are pushed apart when close. Redraw happens only when the geometry changes (pan, zoom, live candle, resize, theme), and nothing runs while idle.",
      ], fa: { t: "نمایش معامله روی نمودار", b: [
        "ماژول جدید trade-hover.js اضافه شد. هنگام هاور برای هر پنل یک Canvas سبک ساخته می‌شود و هنگام خروج حذف می‌شود. برچسب‌های قیمت به‌صورت خطوط قیمت بومی محور و برچسب‌های زمان به‌صورت قرص‌های محور ظاهر می‌شوند که وقتی نزدیک هم باشند از هم فاصله می‌گیرند. بازترسیم فقط وقتی هندسه تغییر کند (پن، زوم، کندل زنده، تغییر اندازه، تم) انجام می‌شود و در حالت بیکار چیزی اجرا نمی‌شود.",
      ] } },
      { t: "Hline Price Max 2 Decimals", b: [
        "The horizontal line price in the context menu is limited to 2 decimals. Extra digits are cut while typing, and the saved value is rounded.",
      ], fa: { t: "حداکثر ۲ رقم اعشار برای قیمت Hline", b: [
        "قیمت خط افقی در منوی راست‌کلیک به ۲ رقم اعشار محدود شد. ارقام اضافه هنگام تایپ بریده می‌شوند و مقدار ذخیره‌شده گرد می‌شود.",
      ] } },
      { t: "Cleanup on Tab/Panel Change", b: [
        "The active hover is cleared when switching tabs, closing the trade panel, or rebuilding the History list.",
      ], fa: { t: "پاکسازی هنگام تغییر تب/پنل", b: [
        "هاور فعال هنگام تعویض تب‌ها، بستن پنل Trade یا بازسازی فهرست History پاک می‌شود.",
      ] } },
    ],
  },
  {
    v: "3.0.2",
    updates: [
      { t: "Live Table Hover Focus", b: [
        "When hovering over an open trade in the Open Positions table, focus is now maintained until the mouse leaves the entire Open Positions box. Previous behavior of losing focus when the mouse entered gaps between trade boxes was removed. This prevents unwanted flickering of all trades on the chart when navigating between rows.",
      ], fa: { t: "فوکوس هاور در جدول زنده", b: [
        "هنگام رفتن روی یک معامله باز در جدول Open Positions، فوکوس تا زمانی که ماوس کل باکس Open Positions را ترک نکند حفظ می‌شود. رفتار قبلی که با ورود ماوس به فاصله بین باکس‌های معامله فوکوس از دست می‌رفت حذف شد. این کار از سوسو زدن ناخواسته همه معاملات روی نمودار هنگام حرکت بین ردیف‌ها جلوگیری می‌کند.",
      ] } },
      { t: "Net Profit Display in Live Table", b: [
        "A Net Profit header was added to the Open Positions section, showing the sum of all open trades' net results (profit + swap âˆ’ fees). This value is only updated when it actually changes to avoid unnecessary renders. When a Partial Close occurs, the banked profit from the closed portion is included in the P/L calculation.",
      ], fa: { t: "نمایش Net Profit در جدول زنده", b: [
        "سربرگ Net Profit به بخش Open Positions اضافه شد که مجموع نتیجه خالص تمام معاملات باز (سود + سواپ − کارمزد) را نشان می‌دهد. این مقدار فقط وقتی واقعاً تغییر کند به‌روز می‌شود تا رندر غیرضروری انجام نشود. هنگام Partial Close، سود ذخیره‌شده بخش بسته‌شده در محاسبه P/L لحاظ می‌شود.",
      ] } },
      { t: "Max Risk Basis Switch", b: [
        "Max Risk is now offered in two modes: Open trades (default, previous behavior) and Daily DrawDown. In Open trades mode, only the combined risk of currently open positions is checked against the limit. In Daily DrawDown mode, today's realized loss (net of closed trades, per broker day) is added to the open risk. The mode is toggled with buttons below the Max risk input and persists with other settings.",
      ], fa: { t: "سوئیچ مبنای Max Risk", b: [
        "Max Risk حالا در دو حالت ارائه می‌شود: Open trades (پیش‌فرض، رفتار قبلی) و Daily DrawDown. در حالت Open trades فقط ریسک ترکیبی پوزیشن‌های باز فعلی با حد مقایسه می‌شود. در حالت Daily DrawDown ضرر محقق‌شده امروز (خالص معاملات بسته‌شده، بر اساس روز بروکر) به ریسک باز اضافه می‌شود. حالت با دکمه‌هایی زیر ورودی Max risk تغییر می‌کند و همراه سایر تنظیمات ذخیره می‌شود.",
      ] } },
      { t: "Max Risk Display in Selected Unit", b: [
        "Open risk and Remaining are now displayed in the user-selected unit: percentage (%) when % mode is chosen, or dollar ($) when $ mode is chosen. Balance is used to compute percentages on the fly. This ensures the gauge display and the row labels use the same unit consistently.",
      ], fa: { t: "نمایش Max Risk در واحد انتخاب‌شده", b: [
        "Open risk و Remaining حالا در واحد انتخابی کاربر نمایش داده می‌شوند: درصد (٪) وقتی حالت ٪ انتخاب شده یا دلار ($) وقتی حالت $ انتخاب شده. برای محاسبه درصدها، Balance به‌صورت لحظه‌ای استفاده می‌شود. این کار تضمین می‌کند نمایشگر گیج و برچسب ردیف‌ها همواره از یک واحد استفاده کنند.",
      ] } },
      { t: "Margin Warning Before Order Send", b: [
        "Before an order is sent, the UI now checks whether the required margin for the calculated lot size exceeds free margin. If margin is insufficient, \"no margin\" appears below the Calculated lot in red, and a tooltip shows the required vs. available margin. The order is not sent until the margin is sufficient. Error message text was also expanded to suggest remedies (lower risk or wider SL).",
      ], fa: { t: "هشدار مارجین پیش از ارسال سفارش", b: [
        "پیش از ارسال سفارش، رابط حالا بررسی می‌کند که آیا مارجین لازم برای حجم محاسبه‌شده از مارجین آزاد بیشتر است یا نه. اگر مارجین کافی نباشد، عبارت «no margin» با رنگ قرمز زیر Calculated lot ظاهر می‌شود و یک تولتیپ مارجین لازم را در برابر مارجین موجود نشان می‌دهد. تا کافی شدن مارجین، سفارش ارسال نمی‌شود. متن پیام خطا هم گسترش یافت تا راهکار پیشنهاد دهد (کاهش ریسک یا SL بازتر).",
      ] } },
      { t: "Toast Messages Repositioned", b: [
        "Toast notifications (error, info, success messages) are now displayed at the top of the screen instead of the bottom, reducing visual clutter during trading.",
      ], fa: { t: "جابه‌جایی جایگاه پیام‌های توست", b: [
        "اعلان‌های توست (پیام‌های خطا، اطلاعات، موفقیت) حالا به‌جای پایین، در بالای صفحه نمایش داده می‌شوند تا شلوغی بصری هنگام معامله کمتر شود.",
      ] } },
      { t: "Open Positions Section Redesigned", b: [
        "The Open Positions section was redesigned with a single-row layout: a \"Select Positions\" label with a checkbox, followed by four action buttons (RF, 25%, 50%, Close). The \"Open positions\" header now sits above the trade list and displays the total Net profit. When the list is scrolled, earlier trade boxes fade out smoothly via a CSS mask. When no trades are open, only \"No open trades\" is shown.",
      ], fa: { t: "بازطراحی بخش Open Positions", b: [
        "بخش Open Positions با چیدمان تک‌ردیفی بازطراحی شد: برچسب «Select Positions» با چک‌باکس و سپس چهار دکمه اکشن (RF، ۲۵٪، ۵۰٪، Close). سربرگ «Open positions» حالا بالای فهرست معاملات قرار دارد و مجموع Net profit را نشان می‌دهد. هنگام اسکرول فهرست، باکس‌های معاملات قبلی با یک ماسک CSS به‌آرامی محو می‌شوند. وقتی معامله‌ای باز نیست فقط «No open trades» نمایش داده می‌شود.",
      ] } },
      { t: "Bulk Actions with Eligibility Filters", b: [
        "Bulk action buttons now validate trades before applying:",
        "Risk-free (bulk): Only trades past break-even (price beyond BE, in profit) are affected. Others are skipped with a notification.",
        "25% / 50% (bulk): Only trades in profit are closed at the specified fraction. Losing trades are not touched.",
        "Per-trade buttons (inside each box) continue to work without filters.",
      ], fa: { t: "اکشن‌های گروهی با فیلتر شرایط", b: [
        "دکمه‌های اکشن گروهی حالا پیش از اعمال، معاملات را اعتبارسنجی می‌کنند:",
        "Risk-free (گروهی): فقط معاملاتی که از سربه‌سر گذشته‌اند (قیمت فراتر از BE، در سود) تأثیر می‌گیرند. بقیه با یک اعلان رد می‌شوند.",
        "۲۵٪ / ۵۰٪ (گروهی): فقط معاملات در سود به‌اندازه کسر مشخص‌شده بسته می‌شوند. معاملات زیان‌ده دست‌نخورده می‌مانند.",
        "دکمه‌های هر معامله (داخل هر باکس) همچنان بدون فیلتر کار می‌کنند.",
      ] } },
      { t: "Break-Even Adjusted for Partial Closes", b: [
        "When a position undergoes a Partial Close, the break-even price is recalculated to reflect the cost of the closed portion plus the banked result. This ensures that after closing 25% or 50% at a profit, the new BE for Risk-free properly accounts for the entire trade's economics. A cached lookup of closed deals avoids redundant reads.",
      ], fa: { t: "تنظیم Break-Even پس از Partial Close", b: [
        "وقتی یک پوزیشن Partial Close می‌شود، قیمت سربه‌سر دوباره محاسبه می‌شود تا هزینه بخش بسته‌شده به‌علاوه نتیجه ذخیره‌شده را منعکس کند. این کار تضمین می‌کند پس از بستن ۲۵٪ یا ۵۰٪ با سود، BE جدید برای Risk-free کل اقتصاد معامله را درست در نظر بگیرد. یک جست‌وجوی کش‌شده از معاملات بسته‌شده از خواندن‌های تکراری جلوگیری می‌کند.",
      ] } },
      { t: "P/L Row and Total Include Banked Partial Profit", b: [
        "Each trade's P/L display now shows the whole-trade result: profit/loss of the remaining open portion plus the realized profit/loss from any Partial Close. A tooltip reveals the breakdown (open portion vs. banked by partial). The Net profit header uses the same calculation, ensuring consistency with the History tab.",
      ], fa: { t: "ردیف P/L و مجموع شامل سود ذخیره‌شده Partial", b: [
        "نمایش P/L هر معامله حالا نتیجه کل معامله را نشان می‌دهد: سود/زیان بخش باز باقی‌مانده به‌علاوه سود/زیان محقق‌شده از هر Partial Close. یک تولتیپ تفکیک را نشان می‌دهد (بخش باز در برابر ذخیره‌شده توسط Partial). سربرگ Net profit از همین محاسبه استفاده می‌کند تا با تب History هماهنگ باشد.",
      ] } },
      { t: "Break-Even Line with Focus", b: [
        "A single gold-orange dashed line labeled \"BE\" is now drawn on the chart and shown only when a live open trade is hovered in the Open Positions table. The line moves when the BE price changes (due to Partial Close or swap) and disappears when the trade is closed or the hover ends. Pending orders do not show a BE line.",
      ], fa: { t: "خط Break-Even با فوکوس", b: [
        "یک خط‌چین طلایی-نارنجی با برچسب «BE» حالا روی نمودار رسم می‌شود و فقط وقتی یک معامله زنده باز در جدول Open Positions هاور شود نمایش داده می‌شود. خط هنگام تغییر قیمت BE (به‌دلیل Partial Close یا سواپ) جابه‌جا می‌شود و با بسته شدن معامله یا پایان هاور ناپدید می‌شود. سفارش‌های Pending خط BE نشان نمی‌دهند.",
      ] } },
      { t: "Cumulative P/L Chart in History Tab", b: [
        "A minimal cumulative net P/L chart was added above the Recent Trades section in the History tab. The chart draws a single path showing the cumulative sum of net profits (with fees and swap deducted) over the selected period (Today, Last Week, Last Month). A dashed line marks zero. The chart is colored green for overall profit and red for overall loss. On hover, a tooltip shows the cumulative value at that point. When no trades exist in the period, the chart is hidden.",
      ], fa: { t: "نمودار Cumulative P/L در تب History", b: [
        "یک نمودار مینیمال Cumulative P/L خالص بالای بخش Recent Trades در تب History اضافه شد. نمودار یک مسیر واحد رسم می‌کند که مجموع تجمعی سودهای خالص (با کسر کارمزد و سواپ) را در بازه انتخابی (Today، Last Week، Last Month) نشان می‌دهد. یک خط‌چین، صفر را مشخص می‌کند. نمودار برای سود کلی سبز و برای زیان کلی قرمز است. هنگام هاور، یک تولتیپ مقدار تجمعی را در همان نقطه نشان می‌دهد. وقتی در بازه معامله‌ای نباشد، نمودار مخفی می‌شود.",
      ] } },
      { t: "Chart Scaling for Small Values", b: [
        "The P/L chart enforces a minimum range of Â±$1 around the zero line. If the range of trade outcomes is smaller (e.g., a single $0.50 win), the chart uses the minimum range so that small, legitimate trades remain visually distinct and not lost as a flat line.",
      ], fa: { t: "مقیاس نمودار برای مقادیر کوچک", b: [
        "نمودار P/L یک بازه حداقلی ±$1 دور خط صفر اعمال می‌کند. اگر بازه نتایج معاملات کوچک‌تر باشد (مثلاً یک برد $0.50)، نمودار از بازه حداقلی استفاده می‌کند تا معاملات کوچک و معتبر از نظر بصری مشخص بمانند و به یک خط تخت تبدیل نشوند.",
      ] } },
      { t: "Daily Realized Loss in Max Risk", b: [
        "The Max Risk limit now deducts today's realized loss when Daily DrawDown mode is active. This prevents new trades from being opened if the combined open risk plus the day's closed losses would exceed the limit. Client-side and server-side checks are unified so the UI display matches the actual blocking behavior.",
      ], fa: { t: "ضرر محقق‌شده روزانه در Max Risk", b: [
        "حد Max Risk حالا وقتی حالت Daily DrawDown فعال است ضرر محقق‌شده امروز را کسر می‌کند. این کار از باز شدن معاملات جدید جلوگیری می‌کند اگر مجموع ریسک باز و ضررهای بسته‌شده امروز از حد فراتر برود. بررسی‌های سمت کلاینت و سرور یکسان شدند تا نمایش رابط با رفتار واقعی مسدودسازی یکی باشد.",
      ] } },
      { t: "Visual Polish", b: [
        "UI text was optimized for single-line display: \"Risk-free\" bulk button text shortened to \"RF\" to save space. \"Daily DD\" toggle option text expanded to \"Daily DrawDown\" for clarity. No-trade state handling, focus transitions, and responsive layout improvements ensure the panel remains compact and scannable at all times.",
      ], fa: { t: "بهبود ظاهر", b: [
        "متن رابط برای نمایش تک‌خطی بهینه شد: متن دکمه گروهی «Risk-free» برای صرفه‌جویی در فضا به «RF» کوتاه شد. متن گزینه «Daily DD» برای وضوح به «Daily DrawDown» گسترش یافت. مدیریت حالت بدون معامله، گذارهای فوکوس و بهبودهای چیدمان واکنش‌گرا تضمین می‌کنند پنل همیشه فشرده و خوانا بماند.",
      ] } },
    ],
  },
  {
    v: "3.0.1",
    updates: [
      { t: "Right-Click Drawing Cancellation", b: [
        "When any drawing tool is selected, right-clicking anywhere in the application now cancels the drawing and returns the mouse to Cursor mode. This works both before the first click and during an active drawing operation, including when the second or third point is floating. A page-level listener was added to detect right-clicks, and the context menu is prevented from opening in this state.",
      ], fa: { t: "لغو رسم با کلیک راست", b: [
        "وقتی هر ابزار رسمی انتخاب شده باشد، کلیک راست در هر جای برنامه حالا رسم را لغو می‌کند و ماوس را به حالت Cursor برمی‌گرداند. این هم پیش از اولین کلیک و هم حین رسم فعال کار می‌کند، از جمله وقتی نقطه دوم یا سوم شناور است. یک شنونده در سطح صفحه برای تشخیص کلیک راست اضافه شد و در این حالت از باز شدن منوی راست‌کلیک جلوگیری می‌شود.",
      ] } },
      { t: "SL/TP Movement Cancellation", b: [
        "When a Stop Loss or Take Profit line is being dragged with the left mouse button and has not yet been released, right-clicking now restores the line to its previous position without sending any command to MT5. The mousedown event is used because the browser does not dispatch a pointerdown event for the right mouse button while the left button is still held down. The context menu is also blocked after this action.",
      ], fa: { t: "لغو جابه‌جایی SL/TP", b: [
        "وقتی خط Stop Loss یا Take Profit با دکمه چپ ماوس کشیده می‌شود و هنوز رها نشده، کلیک راست حالا خط را به موقعیت قبلی برمی‌گرداند بدون اینکه هیچ دستوری به MT5 ارسال شود. از رویداد mousedown استفاده می‌شود چون مرورگر تا وقتی دکمه چپ پایین است رویداد pointerdown را برای دکمه راست ارسال نمی‌کند. منوی راست‌کلیک هم پس از این اکشن مسدود می‌شود.",
      ] } },
      { t: "Ruler on All Charts", b: [
        "With Shift+Click, the Ruler line and its label are now displayed across all charts in Multi Chart mode. Each chart displays the start and end points based on time and price using its own timeframe. The main chart continues to work as before.",
      ], fa: { t: "Ruler روی تمام نمودارها", b: [
        "با Shift+Click، خط Ruler و برچسب آن حالا روی تمام نمودارها در حالت Multi Chart نمایش داده می‌شود. هر نمودار نقاط شروع و پایان را بر اساس زمان و قیمت و با تایم‌فریم خودش نشان می‌دهد. نمودار اصلی مثل قبل کار می‌کند.",
      ] } },
      { t: "Shift+Click Interaction with Ruler", b: [
        "Shift+Click no longer activates the Ruler in the following situations:",
        "When a drawing tool is selected.",
        "When an Object is currently being drawn.",
        "When the click occurs on the point-edit handles of a selected Object.",
        "In these situations, Shift+Click continues to perform the existing \"price lock\" and point confirmation function.",
      ], fa: { t: "تعامل Shift+Click با Ruler (Shift+Click Interaction with Ruler)", b: [
        "Shift+Click دیگر در موارد زیر Ruler را فعال نمی‌کند:",
        "وقتی یک ابزار رسم انتخاب شده است.",
        "وقتی یک Object در حال رسم است.",
        "وقتی کلیک روی دستگیره‌های ویرایش نقطه یک Object انتخاب‌شده انجام شود.",
        "در این موارد، Shift+Click همچنان عملکرد موجود «قفل قیمت» و تأیید نقطه را انجام می‌دهد.",
      ] } },
      { t: "Object Priority over SL/TP", b: [
        "The selected tool and Object editing, including editing individual points or the entire Object, now have priority over SL/TP lines. This allows points to be placed on areas occupied by SL/TP lines. To move an SL/TP line, a location not occupied by an Object must be clicked. Locked Objects continue to be ignored as before and do not prevent SL/TP selection.",
      ], fa: { t: "اولویت Object نسبت به SL/TP", b: [
        "ابزار انتخاب‌شده و ویرایش Object، از جمله ویرایش نقاط جداگانه یا کل Object، حالا بر خطوط SL/TP اولویت دارند. این کار اجازه می‌دهد نقاط روی مناطقی که خطوط SL/TP اشغال کرده‌اند قرار بگیرند. برای جابه‌جایی یک خط SL/TP باید روی جایی کلیک شود که Object اشغال نکرده است. Objectهای قفل‌شده مثل قبل نادیده گرفته می‌شوند و مانع انتخاب SL/TP نمی‌شوند.",
      ] } },
      { t: "Rectangle Fill Below Candles", b: [
        "The rectangle Fill is no longer rendered on the drawing layer. It is now rendered below the candles through the chart library's own Primitive mechanism using zOrder: \"bottom\". Clicking and selecting rectangle corners continues to work normally because only the Fill has been moved to the lower layer, while the border and handles remain on their original layer.",
      ], fa: { t: "Fill مستطیل زیر کندل‌ها", b: [
        "Fill مستطیل دیگر روی لایه رسم نمایش داده نمی‌شود. حالا از طریق مکانیزم Primitive خود کتابخانه نمودار و با zOrder: \"bottom\" زیر کندل‌ها رندر می‌شود. کلیک و انتخاب گوشه‌های مستطیل همچنان عادی کار می‌کند چون فقط Fill به لایه پایین رفته و حاشیه و دستگیره‌ها در لایه اصلی خود مانده‌اند.",
      ] } },
      { t: "Rectangle Clone", b: [
        "The issue was caused by the Clone code copying only a limited number of style fields while omitting borderOpacity and the Middle Line opacity. The complete style is now copied exactly during cloning.",
      ], fa: { t: "کلون مستطیل", b: [
        "مشکل از این بود که کد Clone فقط تعداد محدودی از فیلدهای استایل را کپی می‌کرد و borderOpacity و شفافیت Middle Line را جا می‌انداخت. حالا استایل کامل هنگام کلون دقیقاً کپی می‌شود.",
      ] } },
      { t: "Crosshair in Presets", b: [
        "The Crosshair value has been set to Solid in all four presets: Default Dark, Default Light, Ivory White, and Emerald Black. The default value of the overall settings has not been changed. To apply the change, the preset must be selected again.",
      ], fa: { t: "کراس‌هیر در پریست‌ها", b: [
        "مقدار Crosshair در هر چهار پریست Default Dark، Default Light، Ivory White و Emerald Black روی Solid تنظیم شد. مقدار پیش‌فرض تنظیمات کلی تغییر نکرده است. برای اعمال تغییر، باید پریست دوباره انتخاب شود.",
      ] } },
      { t: "Symbol-Specific Object Persistence", b: [
        "Object persistence is now fully isolated by symbol. Loaded Objects are saved using their original symbol, preventing Objects from a previous symbol from appearing in the new chart or Object Tree. Saving is also blocked until the initial Object loading is complete, preventing empty data from overwriting existing files.",
        "The backend now validates the stored symbol before displaying Objects, ensuring that each symbol only shows its own Objects.",
        "Note: Previously corrupted files in output/drawings/ cannot be automatically identified because they do not contain the symbol information. Any unwanted Objects remaining from the previous bug must be removed manually once. The issue will not recur going forward.",
      ], fa: { t: "ماندگاری Object مخصوص هر نماد", b: [
        "ماندگاری Object حالا کاملاً بر اساس نماد جدا شده است. Objectهای بارگذاری‌شده با نماد اصلی خودشان ذخیره می‌شوند و از ظاهر شدن Objectهای نماد قبلی در نمودار یا Object Tree جدید جلوگیری می‌شود. ذخیره‌سازی هم تا پایان بارگذاری اولیه Objectها مسدود است تا داده خالی روی فایل‌های موجود نوشته نشود.",
        "بک‌اند حالا پیش از نمایش Objectها نماد ذخیره‌شده را اعتبارسنجی می‌کند تا هر نماد فقط Objectهای خودش را نشان دهد.",
        "نکته: فایل‌های خراب قبلی در output/drawings/ را نمی‌توان خودکار شناسایی کرد چون اطلاعات نماد ندارند. هر Object ناخواسته‌ای که از باگ قبلی مانده باید یک‌بار به‌صورت دستی حذف شود. این مشکل از این پس تکرار نخواهد شد.",
      ] } },
    ],
  },
  {
    v: "3.0.0",
    updates: [
      { t: "Trade Panel", b: [
        "Added Trade panel (Trade / History tabs) toggled from a new header icon",
        "Added risk-based lot sizing with risk in % or $, floored to the symbol's volume step and checked against min/max lot",
        "Added Max Risk limit with a live gauge that blocks new trades once combined open risk reaches the limit",
        "Added Take Profit lock (Off / TP1 / TP2 / TP3…) as a risk-reward multiple of the SL distance",
        "Added per-symbol commission setting ($/lot or % of trade value), with auto-detection from recent closed deals when left empty",
        "Added live open positions list with P/L, entry, SL/TP, estimated commission tag and break-even price",
        "Added bulk actions on open positions: Select all, Risk-free selected, Close selected",
        "Added Risk-free that moves SL to true break-even (entry + round-trip commission + negative swap)",
        "Added History tab with Today / Last Week / Last Month filters, Net P/L, trade count, win rate and total fees",
        "Added trade result toasts (success / error / info)",
        "Trade panel settings are now saved to disk and survive restarts",
      ], fa: { t: "پنل معامله", b: [
        "پنل Trade (تب‌های Trade / History) اضافه شد که با یک آیکون جدید در نوار بالا باز و بسته می‌شود",
        "تعیین حجم بر اساس ریسک اضافه شد، با ریسک به ٪ یا $، گرد شده به پایین بر اساس گام حجم نماد و بررسی‌شده در برابر حداقل/حداکثر لات",
        "حد Max Risk با گیج زنده اضافه شد که وقتی ریسک ترکیبی باز به حد برسد معاملات جدید را مسدود می‌کند",
        "قفل Take Profit (Off / TP1 / TP2 / TP3…) به‌صورت ضریب ریسک به ریوارد از فاصله SL اضافه شد",
        "تنظیم کارمزد مخصوص هر نماد ($/لات یا ٪ ارزش معامله) اضافه شد، با تشخیص خودکار از معاملات بسته‌شده اخیر وقتی خالی بماند",
        "فهرست زنده پوزیشن‌های باز با P/L، ورود، SL/TP، برچسب کارمزد تخمینی و قیمت سربه‌سر اضافه شد",
        "اکشن‌های گروهی روی پوزیشن‌های باز اضافه شد: Select all، Risk-free selected، Close selected",
        "Risk-free اضافه شد که SL را به سربه‌سر واقعی می‌برد (ورود + کارمزد رفت‌وبرگشت + سواپ منفی)",
        "تب History با فیلترهای Today / Last Week / Last Month، Net P/L، تعداد معاملات، نرخ برد و مجموع کارمزدها اضافه شد",
        "توست‌های نتیجه معامله (موفقیت / خطا / اطلاعات) اضافه شد",
        "تنظیمات پنل Trade حالا روی دیسک ذخیره می‌شوند و بعد از راه‌اندازی مجدد باقی می‌مانند",
      ] } },
      { t: "Fast Trading on Chart", b: [
        "Added Fast Market Order: middle-click to arm, left-click to place the SL and send the order",
        "Added automatic direction detection (SL below BID = Long, above ASK = Short)",
        "Added pending orders (Buy/Sell Limit and Stop) via Shift + middle-click, with the type picked automatically from entry vs price",
        "Added TradingView-style risk/reward boxes while an order is being placed",
        "Added dashed Entry / SL / TP lines for open positions and pending orders on the chart",
        "Added drag-to-modify for SL/TP lines, applied to MT5 on release",
        "Added pending order entry drag that moves SL/TP with it, and SL drag that re-sizes lots",
        "Added pending orders pinned on top of the position list, with Cancel",
        "Trade lines are mirrored on all multi-chart panels of the same symbol",
      ], fa: { t: "معامله سریع روی نمودار", b: [
        "Fast Market Order اضافه شد: کلیک وسط برای آماده‌سازی، کلیک چپ برای قرار دادن SL و ارسال سفارش",
        "تشخیص خودکار جهت اضافه شد (SL زیر BID = Long، بالای ASK = Short)",
        "سفارش‌های Pending (Buy/Sell Limit و Stop) با Shift + کلیک وسط اضافه شد، با نوع انتخاب‌شده خودکار بر اساس ورود در برابر قیمت",
        "باکس‌های ریسک/ریوارد به سبک TradingView هنگام قرار دادن سفارش اضافه شد",
        "خطوط خط‌چین Entry / SL / TP برای پوزیشن‌های باز و سفارش‌های Pending روی نمودار اضافه شد",
        "کشیدن برای تغییر خطوط SL/TP اضافه شد که هنگام رها کردن روی MT5 اعمال می‌شود",
        "کشیدن ورود سفارش Pending اضافه شد که SL/TP را هم با خود می‌برد و کشیدن SL که حجم را دوباره تنظیم می‌کند",
        "سفارش‌های Pending بالای فهرست پوزیشن‌ها سنجاق شدند، با دکمه Cancel",
        "خطوط معامله روی تمام پنل‌های Multi-Chart همان نماد نمایش داده می‌شوند",
      ] } },
      { t: "Trade Safety", b: [
        "Added checks for terminal connection, Algo Trading state and account permissions before every trade action",
        "Added stale-command protection: queued trade commands older than 5 seconds are refused",
        "Added duplicate-order protection: after an unknown result (timeout / no result) the order is looked up by its unique comment before any retry",
        "Added automatic retry on requote / price changed / off quotes with a fresh price",
        "Pending orders are now included in the open risk calculation",
      ], fa: { t: "ایمنی معامله", b: [
        "بررسی اتصال ترمینال، وضعیت Algo Trading و مجوزهای حساب پیش از هر اکشن معاملاتی اضافه شد",
        "محافظت در برابر دستور کهنه اضافه شد: دستورهای معاملاتی صف‌شده که بیش از ۵ ثانیه قدمت دارند رد می‌شوند",
        "محافظت در برابر سفارش تکراری اضافه شد: پس از نتیجه نامشخص (تایم‌اوت / بدون نتیجه)، پیش از هر تلاش مجدد سفارش با کامنت یکتایش جست‌وجو می‌شود",
        "تلاش مجدد خودکار هنگام requote / تغییر قیمت / off quotes با قیمت تازه اضافه شد",
        "سفارش‌های Pending حالا در محاسبه ریسک باز لحاظ می‌شوند",
      ] } },
      { t: "Chart Tools", b: [
        "Added Candle Countdown (time to candle close) under the live price label, based on broker time",
        "Added Ruler tool (Shift + Left Click) showing time, points and % between two points, on any panel",
        "Added free (non-magnetic) vertical crosshair with an interpolated time label",
      ], fa: { t: "ابزارهای نمودار", b: [
        "Candle Countdown (زمان تا بسته شدن کندل) زیر برچسب قیمت زنده اضافه شد، بر اساس زمان بروکر",
        "ابزار Ruler (Shift + کلیک چپ) اضافه شد که زمان، پوینت و ٪ بین دو نقطه را روی هر پنل نشان می‌دهد",
        "کراس‌هیر عمودی آزاد (غیرآهنربایی) با برچسب زمان درون‌یابی‌شده اضافه شد",
      ] } },
      { t: "UX Improvements", b: [
        "Trade panel follows Dark/Light theme and always opens on the Trade tab",
        "Hovering a trade in the list focuses it on the chart and dims the other trades",
        "Countdown freezes when the market is closed or the connection drops, and never jumps backwards",
        "Trade line labels show the reward multiple (e.g. TP#2.54), short SL labels and an \"SL < min lot\" warning",
        "Added trade-specific cursors (crosshair when armed, ns-resize on hover over lines)",
        "Long history lists render in chunks on scroll, so the panel opens and closes smoothly",
      ], fa: { t: "بهبودهای تجربه کاربری", b: [
        "پنل Trade از تم Dark/Light پیروی می‌کند و همیشه روی تب Trade باز می‌شود",
        "رفتن روی یک معامله در فهرست، آن را روی نمودار فوکوس می‌کند و بقیه معاملات را کم‌رنگ می‌کند",
        "شمارنده وقتی بازار بسته است یا اتصال قطع می‌شود متوقف می‌شود و هرگز به عقب نمی‌پرد",
        "برچسب خطوط معامله ضریب ریوارد (مثلاً TP#2.54)، برچسب‌های کوتاه SL و هشدار «SL < min lot» را نشان می‌دهند",
        "نشانگرهای مخصوص معامله اضافه شد (کراس‌هیر هنگام آماده‌سازی، ns-resize هنگام هاور روی خطوط)",
        "فهرست‌های طولانی History هنگام اسکرول تکه‌تکه رندر می‌شوند، پس پنل روان باز و بسته می‌شود",
      ] } },
      { t: "Bug Fixes", b: [
        "Fixed blank chart (view scrolled past the data) after an internet/MT5 drop; the view now recovers by itself",
        "Fixed missing candles after a lost reload; the live edge is rebuilt automatically when a gap is detected",
        "Fixed chart error on live candle update by auto-healing the live edge",
        "Fixed 2–4 second gap on the 1s timeframe after jumping to the live edge or paging forward (unflushed live seconds are now merged in)",
        "Fixed wrong Open/High/Low on the closing candle at the largest timeframe's bucket rollover (top of the hour/day)",
        "Fixed half-hidden view after Jump Time on companion panels caused by edge loads re-anchoring the view",
        "Fixed edge loader staying locked on companion panels after a superseded page load",
        "Fixed History tab timestamps to use broker time",
        "Fixed History profit to match MT5's own Profit column",
      ], fa: { t: "رفع باگ‌ها", b: [
        "نمودار خالی (نما به فراتر از داده اسکرول شده) پس از قطع اینترنت/MT5 اصلاح شد؛ نما حالا خودش بازیابی می‌شود",
        "کندل‌های جاافتاده پس از بارگذاری ناموفق اصلاح شد؛ لبه زنده هنگام تشخیص شکاف خودکار بازسازی می‌شود",
        "خطای نمودار هنگام به‌روزرسانی کندل زنده با ترمیم خودکار لبه زنده اصلاح شد",
        "شکاف ۲ تا ۴ ثانیه‌ای در تایم‌فریم ۱ ثانیه پس از پرش به لبه زنده یا صفحه‌بندی به جلو اصلاح شد (ثانیه‌های زنده فلش‌نشده حالا ادغام می‌شوند)",
        "Open/High/Low نادرست روی کندل در حال بسته شدن هنگام چرخش باکت بزرگ‌ترین تایم‌فریم (ابتدای ساعت/روز) اصلاح شد",
        "نمای نیمه‌پنهان پس از Jump Time روی پنل‌های همراه که ناشی از لنگر شدن دوباره نما توسط بارگذاری لبه‌ها بود اصلاح شد",
        "قفل ماندن بارگذارِ لبه روی پنل‌های همراه پس از یک بارگذاری صفحه منسوخ‌شده اصلاح شد",
        "زمان‌های تب History اصلاح شد تا از زمان بروکر استفاده کنند",
        "سود History اصلاح شد تا با ستون Profit خود MT5 یکی باشد",
      ] } },
      { t: "Performance", b: [
        "Derived timeframe tables are now rebuilt from the next-smaller timeframe instead of all 1s rows (e.g. 1D reads at most 6 4h rows instead of up to 86,400 1s rows)",
        "Live candles per timeframe are now kept in RAM and updated in O(1) per tick instead of re-merging the whole bucket",
        "Live position updates are coalesced so only the newest state is delivered to the UI",
        "Off-screen history rows skip layout and paint",
      ], fa: { t: "عملکرد", b: [
        "جدول‌های تایم‌فریم مشتق‌شده حالا از تایم‌فریم کوچک‌تر بعدی بازسازی می‌شوند، نه از همه ردیف‌های ۱ ثانیه‌ای (مثلاً 1D حداکثر ۶ ردیف 4h می‌خواند به‌جای تا ۸۶٬۴۰۰ ردیف ۱ ثانیه‌ای)",
        "کندل‌های زنده هر تایم‌فریم حالا در RAM نگه داشته می‌شوند و با هر تیک در O(1) به‌روز می‌شوند، نه با ادغام دوباره کل باکت",
        "به‌روزرسانی‌های زنده پوزیشن‌ها ادغام می‌شوند تا فقط جدیدترین وضعیت به رابط برسد",
        "ردیف‌های History خارج از صفحه، چیدمان و رسم را رد می‌کنند",
      ] } },
      { t: "Internal", b: [
        "Added trade_engine.py (order execution, lot sizing, commission learning) running inside the sync process, the only MT5 owner",
        "Added new bridge APIs for trade open / pending / modify / cancel / close / risk-free, history requests and settings load/save",
        "Added new live-queue message types for positions, trade results, symbol specs and trade history",
        "Live candle push now carries the broker clock (server_msc)",
      ], fa: { t: "داخلی", b: [
        "trade_engine.py (اجرای سفارش، تعیین حجم، یادگیری کارمزد) اضافه شد که داخل فرایند sync، تنها مالک MT5، اجرا می‌شود",
        "APIهای جدید Bridge برای باز کردن / Pending / تغییر / لغو / بستن / Risk-free معامله، درخواست‌های History و بارگذاری/ذخیره تنظیمات اضافه شد",
        "انواع جدید پیام صف زنده برای پوزیشن‌ها، نتایج معاملات، مشخصات نماد و تاریخچه معاملات اضافه شد",
        "ارسال کندل زنده حالا ساعت بروکر (server_msc) را هم حمل می‌کند",
      ] } },
    ],
  },
  {
    v: "2.0.0",
    updates: [
      { t: "Preset & UI Improvements", b: [
        "Changed preset dropdown placeholders from \"Default\" to \"-\" for Object and Canvas presets.",
        "Reset the preset label to \"-\" whenever a style or appearance field is manually edited, preventing stale preset matches.",
        "Added a Modify action to Object and Canvas preset rows for renaming or updating existing presets without applying them.",
        "Updated duplicate preset handling to overwrite the existing preset instead of creating a duplicate.",
        "Adjusted the Canvas Settings preset caret size to match the Object preset dropdown.",
      ], fa: { t: "بهبود پریست و رابط", b: [
        "متن جایگزین دراپ‌داون پریست از «Default» به «-» برای پریست‌های Object و Canvas تغییر کرد.",
        "برچسب پریست هر بار که یک فیلد استایل یا ظاهر به‌صورت دستی ویرایش شود به «-» بازنشانی می‌شود تا از تطبیق کهنه پریست جلوگیری شود.",
        "اکشن Modify به ردیف‌های پریست Object و Canvas اضافه شد تا بتوان پریست‌های موجود را بدون اعمال، تغییر نام داد یا به‌روز کرد.",
        "مدیریت پریست تکراری به‌روز شد: به‌جای ساختن پریست تکراری، پریست موجود بازنویسی می‌شود.",
        "اندازه فلش پریست در تنظیمات Canvas با دراپ‌داون پریست Object هماهنگ شد.",
      ] } },
      { t: "Axis Lock Improvements", b: [
        "Added Shift-based axis locking for Trend Line points during placement and dragging, dynamically snapping horizontally or vertically based on the cursor angle relative to the anchor point.",
        "Added Shift-based horizontal locking for Rectangle, Fib Retracement, and Fib Expansion corner points.",
        "Rectangle edge-midpoint handles remain unaffected.",
        "Fib Expansion axis locking applies only to the third floating point; the first two clicks remain unchanged.",
        "Price is frozen at the moment Shift is pressed during horizontal locking.",
      ], fa: { t: "بهبود قفل محور", b: [
        "قفل محور مبتنی بر Shift برای نقاط Trend Line هنگام قرار دادن و کشیدن اضافه شد، که بر اساس زاویه نشانگر نسبت به نقطه لنگر به‌صورت پویا افقی یا عمودی می‌چسبد.",
        "قفل افقی مبتنی بر Shift برای نقاط گوشه Rectangle، Fib Retracement و Fib Expansion اضافه شد.",
        "دستگیره‌های نقطه میانی لبه مستطیل بدون تغییر می‌مانند.",
        "قفل محور Fib Expansion فقط برای نقطه شناور سوم اعمال می‌شود؛ دو کلیک اول بدون تغییرند.",
        "قیمت هنگام قفل افقی در لحظه فشردن Shift ثابت می‌شود.",
      ] } },
      { t: "Line Selection & Axis Interaction", b: [
        "Replaced the selected horizontal line highlight glow with a native price-axis label.",
        "Replaced the selected vertical line highlight glow with a native time-axis label.",
        "Added a small anchor-dot handle at the axis border for selected horizontal and vertical lines.",
        "Added a Price field to the Horizontal Line settings panel for direct price editing, rounded to two decimal places.",
        "Fixed axis-decoration rendering to correctly apply the DPR transform, preventing misplaced anchor dots and time labels.",
      ], fa: { t: "انتخاب خط و تعامل با محور", b: [
        "درخشش هایلایت خط افقی انتخاب‌شده با برچسب بومی محور قیمت جایگزین شد.",
        "درخشش هایلایت خط عمودی انتخاب‌شده با برچسب بومی محور زمان جایگزین شد.",
        "یک دستگیره کوچک نقطه لنگر روی مرز محور برای خطوط افقی و عمودی انتخاب‌شده اضافه شد.",
        "فیلد Price به پنل تنظیمات Horizontal Line اضافه شد تا قیمت مستقیم ویرایش شود، گرد شده تا دو رقم اعشار.",
        "رندر دکوراسیون محور اصلاح شد تا تبدیل DPR درست اعمال شود و از جابه‌جایی نقاط لنگر و برچسب‌های زمان جلوگیری شود.",
      ] } },
      { t: "Delete Behavior & Tool Guide", b: [
        "Updated Delete to remove only the currently selected object(s); Shift + Delete now clears all objects.",
        "Made the tool-hint toast theme-aware for both light and dark themes.",
        "Added a Show Tool Guide Text option to the Configuration tab.",
        "Tool guide visibility can now be toggled instantly without restarting the application.",
      ], fa: { t: "رفتار حذف و راهنمای ابزار", b: [
        "Delete به‌روز شد تا فقط شیء(های) انتخاب‌شده فعلی را حذف کند؛ Shift + Delete حالا همه اشیا را پاک می‌کند.",
        "توست راهنمای ابزار برای هر دو تم روشن و تیره هماهنگ با تم شد.",
        "گزینه Show Tool Guide Text به تب Configuration اضافه شد.",
        "نمایش راهنمای ابزار حالا بدون راه‌اندازی مجدد برنامه بلافاصله قابل تغییر است.",
      ] } },
      { t: "Cursor & Rectangle Selection", b: [
        "Updated the object-hover cursor from \"move\" to \"pointer\" for clearer selection behavior.",
        "Changed Rectangle hit-testing to border-only, preventing the filled area from triggering selection.",
        "Kept rectangle borders selectable even when their opacity is set to 0%.",
      ], fa: { t: "انتخاب نشانگر و مستطیل", b: [
        "نشانگر هاور شیء برای وضوح بیشتر انتخاب از «move» به «pointer» تغییر کرد.",
        "تشخیص برخورد Rectangle فقط روی حاشیه شد تا ناحیه پرشده انتخاب را فعال نکند.",
        "حاشیه مستطیل‌ها حتی وقتی شفافیتشان روی ۰٪ باشد قابل انتخاب ماند.",
      ] } },
      { t: "Extended Timeframes", b: [
        "Added 4H and 1D candle timeframes with dedicated candles_4h and candles_1d cache tables.",
        "Integrated the new timeframes into the existing aggregation pipeline used by lower timeframes.",
        "Disabled the Daily Break vertical-line overlay for 4H and 1D to prevent excessive line rendering.",
        "Updated the timeframe label so 86400s is displayed as 1D instead of 24h.",
      ], fa: { t: "تایم‌فریم‌های گسترش‌یافته", b: [
        "تایم‌فریم‌های کندل 4H و 1D با جدول‌های کش اختصاصی candles_4h و candles_1d اضافه شد.",
        "تایم‌فریم‌های جدید در خط لوله تجمیع موجود که تایم‌فریم‌های پایین‌تر استفاده می‌کنند ادغام شدند.",
        "پوشش خط عمودی Daily Break برای 4H و 1D غیرفعال شد تا از رسم بیش از حد خطوط جلوگیری شود.",
        "برچسب تایم‌فریم به‌روز شد تا ۸۶۴۰۰ ثانیه به‌جای 24h به‌صورت 1D نمایش داده شود.",
      ] } },
      { t: "Per-Object Timeframe Visibility", b: [
        "Added a Timeframes panel to object settings with Seconds, Minutes, and Hours groups and nine timeframe toggles.",
        "Added timeframe-based object visibility, allowing objects to be shown or hidden independently for each timeframe.",
        "Multi-Chart panels now evaluate object visibility independently according to their own active timeframe.",
        "Persisted per-object timeframe visibility across save/load operations.",
        "Preserved timeframe visibility when cloning objects with Alt + Drag.",
        "Existing objects remain fully visible on all timeframes until explicitly configured.",
      ], fa: { t: "نمایش Object بر اساس تایم‌فریم", b: [
        "پنل Timeframes با گروه‌های Seconds، Minutes و Hours و نه کلید تایم‌فریم به تنظیمات Object اضافه شد.",
        "نمایش Object بر اساس تایم‌فریم اضافه شد که اجازه می‌دهد اشیا برای هر تایم‌فریم مستقل نمایش یا مخفی شوند.",
        "پنل‌های Multi-Chart حالا نمایش Object را مستقل و بر اساس تایم‌فریم فعال خودشان ارزیابی می‌کنند.",
        "نمایش Object بر اساس تایم‌فریم در عملیات ذخیره/بارگذاری ماندگار شد.",
        "نمایش تایم‌فریم هنگام کلون کردن اشیا با Alt + Drag حفظ می‌شود.",
        "اشیای موجود تا زمانی که صریحاً تنظیم نشوند روی همه تایم‌فریم‌ها کاملاً قابل مشاهده می‌مانند.",
      ] } },
      { t: "Canvas Presets & Theme Refinements", b: [
        "Replaced the single Default Canvas preset with four built-in presets: Default Dark, Default Light, Ivory White, and Emerald Black.",
        "Each built-in preset now includes its own theme, candle, grid, ask, and Daily Break colors.",
        "Built-in presets are protected from deletion and modification.",
        "Removed the standalone Enable Dark Theme checkbox; theme selection is now managed directly through Canvas presets.",
        "Updated the default candle palette to match the Default Dark preset and increased defaultsRev to 3.",
        "Updated the default Daily Break line color to match the Default Dark theme.",
        "Reserved built-in preset names to prevent custom presets from using conflicting names.",
        "Updated the titlebar icon to use a CSS mask so it dynamically follows the active theme.",
        "Updated symbol dropdown and object-panel selection highlights to use the theme-aware Selector color.",
        "Decoupled selected UI accents from the user-editable Selector color where appropriate.",
        "Removed dashed selection outlines from rectangles; selected rectangles now display only their handles.",
        "Removed the unused canvasDarkThemeCheckbox DOM reference.",
      ], fa: { t: "پریست‌های Canvas و بهبود تم‌ها", b: [
        "پریست واحد Default Canvas با چهار پریست داخلی جایگزین شد: Default Dark، Default Light، Ivory White و Emerald Black.",
        "هر پریست داخلی حالا تم، کندل، شبکه، ask و رنگ‌های Daily Break خودش را دارد.",
        "پریست‌های داخلی از حذف و تغییر محافظت می‌شوند.",
        "چک‌باکس مستقل Enable Dark Theme حذف شد؛ انتخاب تم حالا مستقیماً از طریق پریست‌های Canvas مدیریت می‌شود.",
        "پالت کندل پیش‌فرض با پریست Default Dark هماهنگ شد و defaultsRev به ۳ افزایش یافت.",
        "رنگ پیش‌فرض خط Daily Break با تم Default Dark هماهنگ شد.",
        "نام‌های پریست داخلی رزرو شدند تا پریست‌های سفارشی از نام‌های متداخل استفاده نکنند.",
        "آیکون نوار عنوان به‌روز شد تا از ماسک CSS استفاده کند و به‌صورت پویا از تم فعال پیروی کند.",
        "هایلایت انتخاب دراپ‌داون نماد و پنل Object به‌روز شد تا از رنگ Selector هماهنگ با تم استفاده کند.",
        "لهجه‌های رنگی انتخاب رابط، در جاهایی که مناسب بود، از رنگ Selector قابل ویرایش کاربر جدا شدند.",
        "طرح‌های خط‌چین انتخاب از مستطیل‌ها حذف شد؛ مستطیل‌های انتخاب‌شده حالا فقط دستگیره‌هایشان را نشان می‌دهند.",
        "ارجاع DOM بلااستفاده canvasDarkThemeCheckbox حذف شد.",
      ] } },
      { t: "Precision Time Mapping", b: [
        "Fixed continuous Pixel-to-Logical time mapping to eliminate timeframe-dependent drag snapping.",
        "Preserved precise object positioning consistently when switching between timeframes.",
      ], fa: { t: "نگاشت دقیق زمان", b: [
        "نگاشت پیوسته زمان Pixel-to-Logical اصلاح شد تا چسبیدن کشیدن وابسته به تایم‌فریم حذف شود.",
        "موقعیت‌دهی دقیق اشیا هنگام جابه‌جایی بین تایم‌فریم‌ها به‌طور یکنواخت حفظ می‌شود.",
      ] } },
      { t: "Automatic Timeframe Visibility", b: [
        "Added an Auto toggle to the Timeframes section for Rectangle, Trend Line, Fib Retracement, and Fib Extension objects.",
        "Added automatic timeframe selection based on object duration using seven predefined duration tiers.",
        "Persisted the Auto state per object type in style_settings.json.",
        "New objects inherit the last saved Auto state for their respective object type.",
        "Auto timeframe calculations now run only after placement is finalized, single-point drag commits, or Start/End Time field commits.",
        "Prevented recalculation during live dragging, typing, or whole-object movement.",
        "Automatically disables Auto when any timeframe row or toggle is manually edited.",
        "Preserved Auto state and timeframe mappings when cloning objects with Alt + Drag.",
        "Added backward-compatible autoTf persistence to saved drawn objects.",
      ], fa: { t: "نمایش خودکار بر اساس تایم‌فریم", b: [
        "کلید Auto به بخش Timeframes برای اشیای Rectangle، Trend Line، Fib Retracement و Fib Extension اضافه شد.",
        "انتخاب خودکار تایم‌فریم بر اساس مدت Object با هفت رده از پیش تعیین‌شده اضافه شد.",
        "وضعیت Auto برای هر نوع Object در style_settings.json ماندگار شد.",
        "اشیای جدید آخرین وضعیت ذخیره‌شده Auto نوع خودشان را به ارث می‌برند.",
        "محاسبات خودکار تایم‌فریم فقط پس از نهایی شدن قرارگیری، تأیید کشیدن تک‌نقطه‌ای یا تأیید فیلدهای Start/End Time اجرا می‌شوند.",
        "از محاسبه مجدد هنگام کشیدن زنده، تایپ یا جابه‌جایی کل Object جلوگیری شد.",
        "وقتی هر ردیف یا کلید تایم‌فریم به‌صورت دستی ویرایش شود، Auto خودکار غیرفعال می‌شود.",
        "وضعیت Auto و نگاشت تایم‌فریم‌ها هنگام کلون کردن اشیا با Alt + Drag حفظ می‌شود.",
        "ماندگاری autoTf سازگار با نسخه‌های قبلی به اشیای رسم‌شده ذخیره‌شده اضافه شد.",
      ] } },
      { t: "Replay Stability & Range Preservation", b: [
        "Fixed replay-mode candle-close jitter on the primary chart, preventing drawn objects from briefly shifting sideways after each bar close.",
        "Applied the same jitter fix to Multi-Chart companion panels during both tick-rollover and window-resynchronization flows.",
        "Refactored preserveLogicalRange() into module scope within chart-core.js.",
        "Exposed preserveLogicalRange() through App.ChartCore so replay-related components can reuse the same range-preservation logic.",
      ], fa: { t: "پایداری Replay و حفظ بازه", b: [
        "لرزش بسته شدن کندل در حالت Replay روی نمودار اصلی اصلاح شد و از جابه‌جایی لحظه‌ای افقی اشیای رسم‌شده پس از هر بسته شدن بار جلوگیری می‌کند.",
        "همین اصلاح لرزش برای پنل‌های همراه Multi-Chart هم در جریان‌های چرخش تیک و همگام‌سازی مجدد پنجره اعمال شد.",
        "preserveLogicalRange() به محدوده ماژول در chart-core.js بازسازی (Refactor) شد.",
        "preserveLogicalRange() از طریق App.ChartCore در دسترس گذاشته شد تا اجزای مرتبط با Replay از همان منطق حفظ بازه استفاده کنند.",
      ] } },
      { t: "Configurable Project Root", b: [
        "Added support for selecting the project root path during the initial setup process.",
        "The selected root path is now used as the default location for project data and configuration.",
      ], fa: { t: "ریشه پروژه قابل تنظیم", b: [
        "پشتیبانی از انتخاب مسیر ریشه پروژه در فرایند راه‌اندازی اولیه اضافه شد.",
        "مسیر ریشه انتخاب‌شده حالا به‌عنوان محل پیش‌فرض داده‌ها و پیکربندی پروژه استفاده می‌شود.",
      ] } },
    ],
  },
  {
    v: "1.0.0",
    updates: [
      { t: "Changes", b: [
        "Initial stable release of MetaTrader Tick Explorer for Windows.",
      ], fa: { t: "انتشار اولیه", b: [
        "انتشار پایدار اولیه MetaTrader Tick Explorer برای ویندوز.",
      ] } },
    ],
  },
];

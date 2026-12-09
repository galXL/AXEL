/*
 * Axel – automatic categories (Hebrew + English)
 * ------------------------------------------------
 * One file that works in three places:
 *   - the app (index.html):        <script src="categorizer.js"></script>
 *   - the Google Sheet script:     paste into a new script file "Categorizer.gs"
 *   - Node (for testing):          require('./categorizer.js')
 *
 * How a category is chosen, in order:
 *   1. Your own rules (Rules tab / "Always use this for…")      – always wins
 *   2. What you chose before for similar businesses (learning)  – e.g. any "שופרסל …" branch
 *   3. Built-in list of Israeli + international businesses      – Hebrew and English
 *   4. The card company's own category, if the import has one
 *   5. Hints: foreign currency → Travel, money in → Other income
 *
 * Hebrew handling: niqqud, final letters (ם/מ, ן/נ…), geresh/gershayim (צה"ל = צהל),
 * hidden right-to-left marks, letters glued to branch numbers, and text that arrives
 * reversed (לסרפוש) are all handled.
 */
var AxelCategorizer = (function () {
  'use strict';

  // Hebrew final letters → regular form (needed before anything else runs).
  var FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };

  // ---------------------------------------------------------------------------
  // 1. Labels. Each result is "kind:Category" using the app's own categories:
  //    kind = expense | car | income | transfer
  //    (car = a car expense; the app links it to a vehicle)
  // ---------------------------------------------------------------------------
  var L = {
    GROCERIES: 'expense:Groceries', EATING_OUT: 'expense:Restaurants & Cafes', HOUSING: 'expense:Housing',
    BILLS: 'expense:Bills & Utilities', TRANSPORT: 'expense:Transport', HEALTH: 'expense:Health',
    SHOPPING: 'expense:Shopping', CLOTHING: 'expense:Clothing', ENTERTAINMENT: 'expense:Entertainment',
    SUBSCRIPTIONS: 'expense:Subscriptions', TRAVEL: 'expense:Travel', GIFTS: 'expense:Gifts',
    EDUCATION: 'expense:Education', FEES: 'expense:Fees & Charges', INSURANCE: 'expense:Insurance',
    OTHER: 'expense:Other',
    FUEL: 'car:Fuel', SERVICE: 'car:Service', PARTS: 'car:Parts', CAR_INSURANCE: 'car:Insurance',
    TEST: 'car:Test & License', PARKING: 'car:Parking', TOLLS: 'car:Tolls', WASH: 'car:Wash',
    ACCESSORIES: 'car:Accessories',
    SALARY: 'income:Salary', REFUND: 'income:Refund', INVEST_INCOME: 'income:Investments',
    OTHER_INCOME: 'income:Other',
    TRANSFER: 'transfer:Transfer', CARD_BILL: 'transfer:Card bill'
  };
  var C = L; // short alias used in the dictionary

  // At or above this confidence the category is applied without asking.
  var AUTO_APPLY = 0.8;

  // ---------------------------------------------------------------------------
  // 2. Built-in dictionary (Hebrew + English).
  //    dir: 'out' = only for money going out, 'in' = only for money coming in.
  //    A word ending in * matches any word that starts with it (מסעד* → מסעדה, מסעדת).
  //    Other words must match whole words. The longest match wins, so
  //    "סופר פארם" (pharmacy) beats "סופר" (supermarket).
  // ---------------------------------------------------------------------------
  var DICT = [
    { cat: C.GROCERIES, words: [
      'שופרסל', 'shufersal', 'רמי לוי', 'rami levy', 'יוחננוף', 'ויקטורי', 'victory', 'אושר עד',
      'osher ad', 'מגה בעיר', 'יינות ביתן', 'טיב טעם', 'חצי חינם', 'קרפור', 'carrefour', 'am pm',
      'ampm', 'אם פי אם', 'פרשמרקט', 'פרש מרקט', 'fresh market', 'סופר יודה', 'מחסני השוק',
      'קואופ', 'coop', 'מעיין 2000', 'נתיב החסד', 'סטופ מרקט', 'שוק העיר', 'קשת טעמים', 'זול ובגדול',
      'סופר ספיר', 'ברכת השוק', 'סופר', 'סופרמרקט', 'מינימרקט', 'מכולת', 'מאפי*', 'קצבי*',
      'ירקן', 'ירקות', 'פירות', 'מעדני*', 'super', 'supermarket', 'grocery', 'סופר דוש',
      'yellow', 'ילו', 'good market', 'גוד מרקט', 'super yuda', 'ביג פרש', 'winmart', 'vinmart', '7 eleven',
      'circle k', 'family mart', 'market', 'מרקט', 'מיטמרקט', 'מוצרי מזון', 'אטליז', 'קצב', 'הקצב',
      'דגים', 'דגי', 'עופות', 'מאפה', 'בית הלחם', 'megaimage', 'mega image', 'lidl', 'kaufland', 'profi',
      'auchan', 'penny market'
    ]},
    { cat: C.EATING_OUT, words: [
      'וולט', 'wolt', 'תן ביס', '10bis', 'cibus', 'סיבוס', 'משלוחה', 'מקדונלדס', 'mcdonald*',
      'בורגר קינג', 'burger king', 'בורגראנץ', 'burgeranch', 'ארומה', 'aroma', 'קפה קפה', 'גרג',
      'לנדוור', 'cofix', 'קופיקס', 'דומינו*', 'domino*', 'פיצה*', 'pizza', 'שווארמה', 'פלאפל',
      'מסעד*', 'restaurant', 'קפה', 'cafe', 'coffee', 'בית קפה', 'ביסטרו', 'bistro', 'סושי', 'sushi',
      'מוזס', 'בנדיקט', 'אגאדיר', 'bbb', 'גלידה', 'גולדה', 'ארקפה', 'רולדין', 'הלחם שלנו', 'בר',
      'pub', 'פאב', 'starbucks', 'kfc', 'מקסים', 'japanika', 'ג׳פניקה', 'גפניקה', 'נונו מימי',
      'אגדיר', 'humus', 'חומוס', 'grab food', 'foodpanda', 'pho', 'banh mi', 'bar', 'burger', 'ברגר',
      'בורגר', 'קופי', 'bakery', 'בייקרי', 'croissanterie', 'ביר', 'בירה'
    ]},
    { cat: C.FUEL, words: [
      'פז', 'paz', 'פזומט', 'דלק', 'delek', 'סונול', 'sonol', 'דור אלון', 'dor alon', 'אלון',
      'טן', 'ten', 'תחנת דלק', 'תדלוק', 'דלקן', 'shell', 'esso', 'petrol', 'fuel', 'gas station',
      'petrolimex', 'דור'
    ]},
    { cat: C.SERVICE, words: [
      'מוסכ*', 'garage', 'צמיג*', 'פנצרי*', 'דלק מוטורס', 'כלמוביל', 'סוזוקי', 'suzuki', 'אוטו שי',
      'שלמה רכב', 'יוניון מוטורס', 'קרסו', 'מצבר*', 'שמשות', 'קרגלס', 'ממסר*', 'פחחות', 'פחח*',
      'טיפול רכב', 'שירות רכב'
    ]},
    { cat: C.TEST, words: [
      'טסט', 'מכון רישוי', 'מכון בדיקה', 'רישוי רכב', 'משרד הרישוי', 'משרד התחבורה', 'אגרת רישוי',
      'רישיון רכב'
    ]},
    { cat: C.WASH, words: ['שטיפת רכב', 'שטיפה', 'קארווש', 'carwash', 'car wash'] },
    { cat: C.PARTS, words: ['חלפים', 'auto parts', 'חלקי חילוף'] },
    { cat: C.ACCESSORIES, words: ['אביזרי רכב', 'car audio', 'מולטימדיה לרכב'] },
    { cat: C.CAR_INSURANCE, words: ['ביטוח רכב', 'ביטוח חובה', 'ביטוח מקיף', 'ביטוח צד ג'] },
    { cat: C.PARKING, words: [
      'פנגו', 'pango', 'סלופארק', 'cellopark', 'חניון', 'חניה', 'חנייה', 'אחוזות החוף', 'parking'
    ]},
    { cat: C.TOLLS, words: [
      'כביש 6', 'דרך ארץ', 'מנהרות הכרמל', 'נתיבי איילון', 'נתיב מהיר', 'toll', 'כביש אגרה'
    ]},
    { cat: C.TRANSPORT, words: [
      'רב קו', 'רבקו', 'rav kav', 'ravkav', 'רכבת ישראל', 'israel railways', 'אגד', 'egged',
      'דן תחבורה', 'מטרופולין', 'אפיקים', 'קווים', 'סופרבוס', 'גט', 'gett', 'yango', 'יאנגו',
      'מונית', 'מוניות', 'uber', 'moovit', 'מוביט', 'bird', 'lime', 'grab', 'bolt', 'taxi',
      'רכבת קלה', 'הקו האדום', 'דנקל', 'xanh sm'
    ]},
    { cat: C.BILLS, words: [
      'חברת החשמל', 'חברת חשמל', 'חחי', 'חשמל', 'electric company', 'מי אביבים', 'תאגיד מים',
      'מים', 'גז', 'אמישראגז', 'פזגז', 'סופרגז', 'מי שבע', 'הגיחון', 'מי רעננה', 'מי כרמל',
      'סלקום אנרגיה', 'אלקטרה פאוור', 'אמפא', 'בזק אנרגיה', 'cellcom energy',
      'בזק', 'bezeq', 'bezek', 'פרטנר', 'partner', 'סלקום', 'cellcom', 'הוט', 'hot mobile',
      'hot', 'yes', 'פלאפון', 'pelephone', 'גולן טלקום', 'golan telecom', 'רמי לוי תקשורת',
      'we4g', 'xfone', 'אקספון', '012', '013', '019 מובייל', 'בזק בינלאומי', 'הוט מובייל',
      'סלקום tv', 'סטינג', 'sting tv', 'פרטנר tv', 'airalo', 'esim'
    ]},
    { cat: C.HOUSING, words: [
      'ארנונה', 'עירי*', 'ועד בית', 'ועד הבית', 'איקאה', 'ikea', 'ace', 'אייס', 'הום סנטר',
      'home center', 'ביתילי', 'פוקס הום', 'fox home', 'טמבור', 'טמבוריה', 'כלי בית', 'הום סטייל',
      'עמינח', 'רהיט*', 'נגרי*', 'אינסטלטור', 'חשמלאי', 'מנעולן', 'גינון', 'משתלה', 'תמי 4', 'תמי4'
    ]},
    { cat: C.HOUSING, dir: 'out', words: ['שכר דירה', 'שכד', 'rent'] },
    { cat: C.INSURANCE, words: [
      'ביטוח', 'insurance', 'הראל', 'harel', 'מגדל', 'migdal', 'כלל ביטוח', 'כלל חברה לביטוח',
      'הפניקס', 'phoenix', 'מנורה', 'menora', 'איילון', 'aig', 'ליברה', 'libra', 'ווישור',
      'wesure', 'שירביט', 'ביטוח ישיר', '9 מיליון', 'הכשרה ביטוח', 'שומרה', 'דיירקט', 'פספורטכארד',
      'passportcard'
    ]},
    { cat: C.HEALTH, words: [
      'סופר פארם', 'super pharm', 'superpharm', 'בית מרקחת', 'מרקחת', 'pharmacy', 'מכבי',
      'כללית', 'מאוחדת', 'לאומית', 'קופת חולים', 'קופח', 'רופא*', 'מרפא*', 'שיניים', 'שיננית',
      'אופטיק*', 'optic*', 'גוד פארם', 'good pharm', 'ניו פארם', 'new pharm', 'פארם', 'מעבד*',
      'פיזיותרפי*', 'רוקח', 'dental', 'clinic', 'doctor',
      'הולמס פלייס', 'holmes place', 'גו אקטיב', 'go active', 'מכון כושר', 'gym', 'קאנטרי',
      'country club', 'בריכ*', 'יוגה', 'yoga', 'פילאטיס', 'pilates', 'crossfit', 'קרוספיט'
    ]},
    { cat: C.SHOPPING, words: [
      'אמזון', 'amazon', 'amzn', 'aliexpress', 'עלי אקספרס', 'ebay', 'איביי', 'shein', 'שיין',
      'temu', 'טמו', 'ksp', 'קיי אס פי', 'באג', 'bug', 'איוורי', 'ivory', 'שקם אלקטריק',
      'מחסני חשמל', 'מוצרי חשמל', 'apple store', 'istore', 'אייסטור', 'idigital', 'אידיגיטל',
      'מקס סטוק', 'max stock', 'סטימצקי', 'צומת ספרים', 'office depot', 'אופיס דיפו',
      'toys r us', 'טויס אר אס', 'זאפ', 'zap', 'paypal', 'פייפאל', 'מגה ספורט', 'מגהספורט',
      'decathlon', 'דקטלון', 'shopee', 'lazada', 'alibaba'
    ]},
    { cat: C.CLOTHING, words: [
      'פוקס', 'fox', 'קסטרו', 'castro', 'זארה', 'zara', 'h m', 'hm', 'טרמינל איקס', 'terminal x',
      'asos', 'אסוס', 'גולף', 'golf', 'המשביר', 'נייק*', 'nike', 'אדידס', 'adidas', 'שילב',
      'רנואר', 'renuar', 'תמנון', 'אמריקן איגל', 'american eagle', 'מנגו', 'mango', 'פול אנד בר',
      'pull bear', 'ברשקה', 'bershka', 'סטרדיווריוס', 'הודיס', 'הוניגמן', 'honigman',
      'נעלי*', 'aldo', 'אלדו', 'uniqlo', 'timberland', 'columbia'
    ]},
    { cat: C.SUBSCRIPTIONS, words: [
      'netflix', 'נטפליקס', 'spotify', 'ספוטיפיי', 'apple com bill', 'apple com', 'itunes', 'icloud',
      'google', 'youtube', 'disney', 'chatgpt', 'openai', 'anthropic', 'claude ai', 'microsoft',
      'adobe', 'dropbox', 'amazon prime', 'prime video', 'patreon', 'canva', 'notion', 'github',
      'audible', 'deezer', 'apple music', 'tidal', 'duolingo', 'nordvpn', 'expressvpn'
    ]},
    { cat: C.ENTERTAINMENT, words: [
      'סינמה סיטי', 'cinema city', 'יס פלאנט', 'yes planet', 'רב חן', 'לב סינמה', 'קולנוע',
      'סינמטק', 'תיאטרו*', 'הבימה', 'קאמרי', 'לאן', 'eventim', 'זאפה', 'בארבי', 'steam',
      'playstation', 'psn', 'xbox', 'nintendo', 'כרטיסים', 'tickets', 'ticketmaster', 'הופעה',
      'לונה פארק', 'ספארי', 'מוזיאון', 'museum', 'באולינג', 'escape room', 'חדר בריחה', 'therme'
    ]},
    { cat: C.TRAVEL, words: [
      'אל על', 'el al', 'elal', 'ישראייר', 'israir', 'ארקיע', 'arkia', 'booking', 'airbnb', 'agoda',
      'expedia', 'hotels com', 'ryanair', 'wizz', 'wizzair', 'easyjet', 'lufthansa', 'turkish airlines',
      'vietjet', 'vietnam airlines', 'מלון', 'hotel', 'hostel', 'resort', 'רשות שדות התעופה',
      'שדה התעופה', 'duty free', 'דיוטי פרי', 'james richardson', 'גיימס ריצרדסון', 'הרץ', 'hertz',
      'אלדן', 'sixt', 'avis', 'budget rent', 'trip com', 'skyscanner', 'kiwi com', 'evisa', 'visa fee',
      'ויזה', 'נתבג', 'ben gurion airport', 'klook', 'getyourguide', 'טרמינל', 'aelia', 'relay',
      'פליי מאני', 'flymoney', 'הזמנת מטח'
    ]},
    { cat: C.EDUCATION, words: [
      'אוניברסיט*', 'university', 'מכללה', 'מכללת', 'college', 'קורס', 'course', 'udemy', 'coursera',
      'שכר לימוד', 'האוניברסיטה הפתוחה', 'open university', 'סדנה', 'workshop'
    ]},
    { cat: C.GIFTS, words: [
      'תרומה', 'תרומות', 'עמות*', 'jgive', 'donation', 'charity', 'מתנה', 'gift card',
      'תו קניה', 'תו שי', 'buyme', 'ביימי', 'שובר מתנה', 'פרחים'
    ]},
    { cat: C.FEES, dir: 'out', words: [
      'עמלה', 'עמלת', 'עמלות', 'דמי כרטיס', 'דמי ניהול', 'ריבית', 'ריבית חובה', 'interest',
      'fee', 'fees', 'commission', 'דמי טיפול', 'עמלת המרה', 'foreign transaction fee',
      'מס הכנסה', 'ביטוח לאומי', 'רשות המסים', 'מעמ', 'אגרה', 'אגרת', 'דואר ישראל', 'israel post',
      'משרד הפנים', 'רשות האוכלוסין', 'קנס', 'דוח חניה', 'הוצאה לפועל', 'רשות האכיפה',
      'משרד המשפטים', 'gov il', 'ממשל זמין', 'ר נהיגה', 'רישיון נהיגה', 'רשיון נהיגה'
    ]},
    { cat: C.TRANSFER, words: [
      'משיכת מזומן', 'משיכה מכספומט', 'כספומט', 'מזומן', 'atm', 'cash withdrawal', 'משיכה בסניף',
      'העברה', 'העברת', 'העב', 'ביט', 'bit', 'paybox', 'פייבוקס', 'pepper pay', 'העברה בנקאית',
      'transfer', 'זיכוי מיידי', 'תשלום מיידי', 'העברה מהחשבון', 'נע קניה', 'נע מכירה'
    ]},
    { cat: C.TRANSFER, dir: 'out', words: [
      'פיקדון', 'פקדון', 'פיקדונות', 'חיסכון', 'חסכון', 'קופת גמל', 'גמל להשקעה', 'השתלמות',
      'ניירות ערך', 'ניע', 'interactive brokers', 'ibkr', 'אקסלנס', 'excellence', 'מיטב', 'meitav',
      'פסגות', 'psagot', 'ibi', 'אי בי איי', 'אלטשולר', 'trado', 'טראדו', 'טרדו', 'blink', 'בלינק',
      'השקעה', 'השקעות', 'קרן נאמנות', 'קרנות נאמנות'
    ]},
    { cat: C.CARD_BILL, words: [
      'אמריקן אקספרס', 'אמקס', 'amex', 'american express', 'ישראכרט', 'isracard', 'כאל', 'cal',
      'מקס איט', 'max it', 'לאומי קארד', 'דיינרס', 'diners', 'כרטיס אשראי', 'חיוב כרטיס',
      'כרטיסי אשראי', 'פרימיום אקספרס', 'premium express'
    ]},
    { cat: C.SALARY, dir: 'in', words: [
      'משכורת', 'שכר', 'salary', 'payroll', 'צהל', 'צבא', 'צבא הגנה לישראל', 'משרד הבטחון',
      'משרד הביטחון', 'משהבט', 'משהב', 'מטכל', 'אכא', 'תשלום שכר'
    ]},
    { cat: C.INVEST_INCOME, dir: 'in', words: [
      'ריבית', 'ריבית זכות', 'דיבידנד', 'dividend', 'פיקדון', 'פקדון', 'ניירות ערך', 'ניע',
      'interactive brokers', 'ibkr', 'trado', 'טראדו', 'טרדו', 'השקעה', 'השקעות', 'נע דבדנד', 'דבדנד'
    ]},
    { cat: C.REFUND, dir: 'in', words: ['החזר', 'refund', 'זיכוי', 'החזר מס', 'החזר כספי'] },
    { cat: C.OTHER_INCOME, dir: 'in', words: [
      'ביטוח לאומי', 'מס הכנסה', 'רשות המסים', 'מענק', 'קצבה', 'קצבת', 'מילואים', 'תגמולי', 'פיצויים'
    ]}
  ];

  // Names the card companies / scrapers use for their own categories.
  var PROVIDER_WORDS = [
    { cat: C.GROCERIES, words: ['מזון', 'מזון ומשקאות', 'מרכולים', 'סופרמרקטים', 'מכולת'] },
    { cat: C.EATING_OUT, words: ['מסעדות', 'מסעדות קפה וברים', 'מזון מהיר', 'בתי קפה'] },
    { cat: C.FUEL, words: ['דלק', 'דלק וחשמל לרכב', 'תחנות דלק'] },
    { cat: C.SERVICE, words: ['רכב', 'שירותי רכב', 'מוסכים'] },
    { cat: C.TRANSPORT, words: ['תחבורה', 'תחבורה ציבורית'] },
    { cat: C.BILLS, words: ['חשמל וגז', 'מים', 'תקשורת', 'תקשורת ומחשבים', 'סלולר'] },
    { cat: C.HOUSING, words: ['עירייה וממשלה', 'רשויות', 'ריהוט', 'לבית', 'עיצוב הבית', 'בית וגן'] },
    { cat: C.INSURANCE, words: ['ביטוח', 'ביטוח ופיננסים'] },
    { cat: C.HEALTH, words: ['רפואה', 'בריאות', 'רפואה ובריאות', 'פארם', 'רפואה ופארם', 'ספורט'] },
    { cat: C.SHOPPING, words: ['מוצרי חשמל', 'מוצרי חשמל ומחשבים', 'קניות', 'כלבו', 'ספרים'] },
    { cat: C.CLOTHING, words: ['אופנה', 'הלבשה', 'הנעלה', 'ביגוד', 'ביגוד והנעלה'] },
    { cat: C.ENTERTAINMENT, words: ['פנאי', 'פנאי ובידור', 'בידור', 'תרבות'] },
    { cat: C.TRAVEL, words: ['תיירות', 'טיסות', 'תיירות ונופש', 'מלונות', 'נופש'] },
    { cat: C.EDUCATION, words: ['חינוך', 'לימודים'] },
    { cat: C.GIFTS, words: ['תרומות'] }
  ];

  // Words that say nothing about the business; ignored when learning and in merchant keys.
  var STOP = toSet([
    'בעמ', 'בע', 'ltd', 'inc', 'llc', 'co', 'com', 'www', 'il', 'the', 'סניף', 'סניפ', 'חנות',
    'branch', 'store', 'שיווק', 'בעמ', 'ישראל', 'israel', 'הוק', 'הוראת', 'קבע', 'חיוב', 'תשלום',
    'קניה', 'רכישה', 'עסקה', 'מ', 'של', 'תא', 'tel', 'aviv', 'תל', 'אביב', 'ירושלים', 'חיפה',
    'online', 'אונליין', 'אינטרנט', 'internet', 'pos'
  ]);
  // Bank wording that appears before the business name.
  var PREFIXES = ['הוראת קבע', 'הוק', 'חיוב', 'תשלום', 'קניה ב', 'רכישה', 'paypal'];

  // ---------------------------------------------------------------------------
  // 3. Hebrew-aware text normalization.
  // ---------------------------------------------------------------------------
  function normalize(s) {
    s = String(s == null ? '' : s);
    if (s.normalize) s = s.normalize('NFKD');
    s = s.replace(/[̀-ͯ]/g, '');                 // Latin accents (café → cafe)
    s = s.replace(/[​-‏‪-‮⁦-⁩﻿]/g, ''); // hidden RTL/LTR marks
    s = s.replace(/־/g, ' ');                         // Hebrew maqaf → space
    s = s.replace(/[֑-ׇ]/g, '');                 // niqqud and cantillation
    s = s.replace(/[׳״'"`´‘’“”]/g, '');          // geresh/gershayim/quotes: צה"ל → צהל
    s = s.replace(/[ךםןףץ]/g, function (ch) { return FINALS[ch]; });
    s = s.toLowerCase();
    s = s.replace(/[^0-9a-zא-ת]+/g, ' ');        // everything else → space
    s = s.replace(/([a-zא-ת])(\d)/g, '$1 $2')    // "יוחננוף123" → "יוחננוף 123"
         .replace(/(\d)([a-zא-ת])/g, '$1 $2');
    return s.replace(/\s+/g, ' ').trim();
  }

  function kindOf(label) { return String(label).split(':')[0]; }
  function hasHebrew(s) { return /[א-ת]/.test(s); }
  function reverse(s) { return s.split('').reverse().join(''); }

  function toSet(arr) { var o = {}; for (var i = 0; i < arr.length; i++) o[normalize(arr[i])] = true; return o; }

  // ---------------------------------------------------------------------------
  // 4. Matching.
  // ---------------------------------------------------------------------------
  function compile(groups, baseConf) {
    var out = [];
    for (var g = 0; g < groups.length; g++) {
      var grp = groups[g];
      for (var w = 0; w < grp.words.length; w++) {
        var raw = String(grp.words[w]);
        var prefix = raw.charAt(raw.length - 1) === '*';
        var kw = normalize(prefix ? raw.slice(0, -1) : raw);
        if (!kw) continue;
        var len = kw.replace(/ /g, '').length;
        // Short single words (פז, בר, hot) are a little less certain.
        var conf = grp.conf || (len >= 4 || kw.indexOf(' ') > -1 ? baseConf : baseConf - 0.05);
        out.push({ kw: kw, prefix: prefix, cat: grp.cat, dir: grp.dir || null, conf: conf, len: len, order: out.length });
      }
    }
    return out;
  }

  function matches(padded, e) {
    var i = padded.indexOf(' ' + e.kw);
    while (i !== -1) {
      var after = padded.charAt(i + 1 + e.kw.length);
      if (e.prefix || after === ' ') return true;
      i = padded.indexOf(' ' + e.kw, i + 1);
    }
    return false;
  }

  function findBest(text, entries, dir) {
    if (!text) return null;
    var padded = ' ' + text + ' ';
    var best = null;
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (e.dir && dir && e.dir !== dir) continue;
      if (!matches(padded, e)) continue;
      // Longest keyword wins; on a tie, the one with a direction (more specific) wins.
      if (!best || e.len > best.len || (e.len === best.len && e.dir && !best.dir)) best = e;
    }
    return best;
  }

  // Tries the text as-is, then reversed (some exports flip Hebrew: "לסרפוש").
  function findBestBothWays(text, entries, dir) {
    var m = findBest(text, entries, dir);
    if (m || !hasHebrew(text)) return m;
    return findBest(reverse(text), entries, dir);
  }

  var DICT_C = compile(DICT, 0.9);
  var PROVIDER_C = compile(PROVIDER_WORDS, 0.75);

  // ---------------------------------------------------------------------------
  // 5. Learning from your own history.
  // ---------------------------------------------------------------------------
  function tokens(text) {
    var parts = text.split(' '), out = [], seen = {};
    for (var i = 0; i < parts.length; i++) {
      var t = parts[i];
      if (t.length < 2 || /^\d+$/.test(t) || STOP[t] || seen[t]) continue;
      seen[t] = true; out.push(t);
    }
    return out;
  }

  /** The short, stable name of a business: "שופרסל דיל רמת אביב 123" → "שופרסל דיל רמת". */
  function merchantKey(description) {
    var t = normalize(description);
    for (var p = 0; p < PREFIXES.length; p++) {
      var pre = normalize(PREFIXES[p]) + ' ';
      if (t.indexOf(pre) === 0) t = t.slice(pre.length);
    }
    return tokens(t).slice(0, 3).join(' ');
  }

  /**
   * Build a learning model from transactions you already categorized.
   * rows: [{ description, category }]   (rows without a category are skipped)
   */
  function train(rows) {
    var tok = {}, n = 0;
    for (var i = 0; i < (rows || []).length; i++) {
      var r = rows[i];
      if (!r || !r.category || !r.description || /:Other$/.test(r.category)) continue;
      n++;
      var ts = tokens(normalize(r.description));
      for (var j = 0; j < ts.length; j++) {
        var t = ts[j];
        if (!tok[t]) tok[t] = {};
        tok[t][r.category] = (tok[t][r.category] || 0) + 1;
      }
    }
    return { tokens: tok, size: n };
  }

  function predictFromHistory(text, model) {
    if (!model || !model.tokens) return null;
    var ts = tokens(text), best = null;
    for (var i = 0; i < ts.length; i++) {
      var counts = model.tokens[ts[i]];
      if (!counts) continue;
      var total = 0, top = null, topN = 0;
      for (var c in counts) {
        if (!counts.hasOwnProperty(c)) continue;
        total += counts[c];
        if (counts[c] > topN) { topN = counts[c]; top = c; }
      }
      var share = topN / total;
      if (total < 2 || share < 0.8) continue;              // needs 2+ examples that agree
      var score = share * Math.min(total, 10) * (ts[i].length >= 4 ? 1 : 0.6);
      if (!best || score > best.score) {
        best = { cat: top, score: score, kw: ts[i],
                 conf: share >= 0.95 && total >= 3 ? 0.92 : 0.85 };
      }
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // 6. Your own rules: [{ match: 'שופרסל', category: 'Groceries' }]
  //    Match is "contains, whole words"; add * at the end for "starts with".
  // ---------------------------------------------------------------------------
  function compileRules(rules) {
    var groups = [];
    for (var i = 0; i < (rules || []).length; i++) {
      var r = rules[i];
      if (r && r.match && r.category) groups.push({ cat: r.category, words: [r.match], conf: 1 });
    }
    return compile(groups, 1);
  }

  /** Add or replace a rule ("Always use this for…"). Returns the new rules array. */
  function learn(rules, description, category) {
    var key = merchantKey(description) || normalize(description);
    var out = [];
    for (var i = 0; i < (rules || []).length; i++) {
      if (normalize(rules[i].match) !== key) out.push(rules[i]);
    }
    out.push({ match: key, category: category });
    return out;
  }

  // ---------------------------------------------------------------------------
  // 7. Main entry point.
  // ---------------------------------------------------------------------------
  /**
   * txn: {
   *   description,          // business name as it came from the bank/card (Hebrew or English)
   *   memo,                 // optional extra text
   *   amount,               // negative = money out, positive = money in (scraper convention)
   *   direction,            // optional: 'out' | 'in' (use if your amounts are always positive)
   *   currency,             // optional: original currency, e.g. 'ILS', 'USD', 'VND'
   *   providerCategory      // optional: category name the card company sent
   * }
   * ctx: { rules, model, compiledRules }   (all optional)
   *
   * Returns { category, confidence, confident, source, matched, refund }
   *   confident = true  → apply it automatically
   *   confident = false → show it as the suggestion in the "New from bank & Amex" inbox
   */
  function categorize(txn, ctx) {
    txn = txn || {}; ctx = ctx || {};
    var dir = txn.direction || (txn.amount < 0 ? 'out' : txn.amount > 0 ? 'in' : null);
    var text = normalize(txn.description);
    var memo = normalize(txn.memo);
    var ruleC = ctx.compiledRules || compileRules(ctx.rules);
    var hit = null, source = 'none';

    // 1. Your rules
    hit = findBestBothWays(text, ruleC, dir) || findBestBothWays(memo, ruleC, dir);
    if (hit) source = 'rule';

    // 2. Your history
    if (!hit) {
      var h = predictFromHistory(text, ctx.model);
      if (h && !(dir === 'out' && kindOf(h.cat) === 'income') && !(dir === 'in' && kindOf(h.cat) !== 'income' && kindOf(h.cat) !== 'transfer')) {
        hit = h; source = 'history';
      }
    }

    // 3. Built-in dictionary
    if (!hit) {
      hit = findBestBothWays(text, DICT_C, dir) || findBestBothWays(memo, DICT_C, dir);
      if (hit) source = 'dictionary';
    }

    // 4. Card company's category
    if (!hit && txn.providerCategory) {
      var pc = normalize(txn.providerCategory);
      hit = findBest(pc, PROVIDER_C, dir) || findBest(pc, DICT_C, dir);
      if (hit) { hit = { cat: hit.cat, kw: hit.kw, conf: 0.75 }; source = 'provider'; }
    }

    // 5. Hints
    if (!hit && txn.currency && !/^(ils|nis|₪)$/i.test(String(txn.currency)) && dir !== 'in') {
      hit = { cat: C.TRAVEL, kw: String(txn.currency), conf: 0.5 }; source = 'currency';
    }
    if (!hit && dir === 'in') { hit = { cat: C.OTHER_INCOME, kw: '', conf: 0.5 }; source = 'direction'; }

    var label = hit ? hit.cat : C.OTHER;
    var confidence = hit ? Math.round(hit.conf * 100) / 100 : 0;
    // Money back from a shop (e.g. "זיכוי שופרסל") → a refund.
    var refund = dir === 'in' && hit != null && (kindOf(label) === 'expense' || kindOf(label) === 'car');
    if (refund) label = C.REFUND;
    var parts = String(label).split(':');
    var catAndVeh = parts.slice(1).join(':').split('@');
    return {
      label: label,
      kind: parts[0],                       // expense | car | income | transfer
      category: catAndVeh[0],               // the app's category name
      vehicleId: catAndVeh[1] || null,      // only when learned from your history
      confidence: confidence,
      confident: confidence >= AUTO_APPLY,
      source: source,
      matched: hit ? hit.kw : '',
      refund: refund
    };
  }

  /** Categorize many at once (faster: rules are compiled once). */
  function categorizeAll(txns, ctx) {
    ctx = ctx || {};
    var c = { rules: ctx.rules, model: ctx.model, compiledRules: compileRules(ctx.rules) };
    var out = [];
    for (var i = 0; i < (txns || []).length; i++) out.push(categorize(txns[i], c));
    return out;
  }


  return {
    LABELS: L,
    AUTO_APPLY: AUTO_APPLY,
    categorize: categorize,
    categorizeAll: categorizeAll,
    train: train,
    learn: learn,
    merchantKey: merchantKey,
    normalize: normalize
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = AxelCategorizer;

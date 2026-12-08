/**
 * Arabic → English food vocabulary used to translate Arabic search queries for USDA
 * FoodData Central (English-only). This maps WORDS, never nutrition values.
 * Open Food Facts is also searched directly with the Arabic text.
 */
const DICT: Record<string, string> = {
  'صدر دجاج': 'chicken breast', 'دجاج': 'chicken', 'فراخ': 'chicken', 'لحم بقر': 'beef', 'لحم غنم': 'lamb', 'لحم ضأن': 'lamb',
  'لحم': 'meat', 'كبدة': 'liver', 'سمك': 'fish', 'تونة': 'tuna', 'سلمون': 'salmon', 'روبيان': 'shrimp', 'جمبري': 'shrimp',
  'بيض': 'egg', 'بياض البيض': 'egg white', 'حليب': 'milk', 'لبن': 'yogurt', 'زبادي': 'yogurt', 'لبنة': 'labneh', 'جبن': 'cheese',
  'جبنة': 'cheese', 'حلوم': 'halloumi', 'فيتا': 'feta', 'زبدة': 'butter', 'قشطة': 'cream', 'أرز': 'rice', 'رز': 'rice',
  'خبز': 'bread', 'خبز عربي': 'pita bread', 'صمون': 'bread roll', 'معكرونة': 'pasta', 'مكرونة': 'pasta', 'شوفان': 'oats',
  'برغل': 'bulgur', 'عدس': 'lentils', 'حمص': 'chickpeas', 'فول': 'fava beans', 'فاصوليا': 'beans', 'فول سوداني': 'peanuts',
  'لوز': 'almonds', 'جوز': 'walnuts', 'كاجو': 'cashews', 'فستق': 'pistachios', 'تمر': 'dates', 'تمور': 'dates', 'زيتون': 'olives',
  'زيت زيتون': 'olive oil', 'زيت': 'oil', 'طحينة': 'tahini', 'عسل': 'honey', 'سكر': 'sugar', 'ملح': 'salt',
  'تفاح': 'apple', 'تفاحة': 'apple', 'موز': 'banana', 'موزة': 'banana', 'برتقال': 'orange', 'عنب': 'grapes', 'بطيخ': 'watermelon',
  'شمام': 'cantaloupe', 'فراولة': 'strawberries', 'مانجو': 'mango', 'أناناس': 'pineapple', 'رمان': 'pomegranate', 'تين': 'figs',
  'خوخ': 'peach', 'مشمش': 'apricot', 'كمثرى': 'pear', 'أفوكادو': 'avocado', 'ليمون': 'lemon',
  'طماطم': 'tomato', 'بندورة': 'tomato', 'خيار': 'cucumber', 'خس': 'lettuce', 'جزر': 'carrot', 'بصل': 'onion', 'ثوم': 'garlic',
  'بطاطس': 'potato', 'بطاطا': 'potato', 'بطاطا حلوة': 'sweet potato', 'باذنجان': 'eggplant', 'كوسا': 'zucchini', 'فلفل': 'pepper',
  'سبانخ': 'spinach', 'بروكلي': 'broccoli', 'قرنبيط': 'cauliflower', 'ملفوف': 'cabbage', 'بازلاء': 'peas', 'ذرة': 'corn',
  'فطر': 'mushrooms', 'بقدونس': 'parsley', 'نعناع': 'mint',
  'فلافل': 'falafel', 'حمص بطحينة': 'hummus', 'متبل': 'baba ghanoush', 'بابا غنوج': 'baba ghanoush', 'تبولة': 'tabbouleh',
  'فتوش': 'fattoush', 'شاورما': 'shawarma', 'كباب': 'kebab', 'كفتة': 'kofta', 'كبة': 'kibbeh', 'منسف': 'mansaf', 'كبسة': 'kabsa',
  'مندي': 'mandi', 'ورق عنب': 'stuffed grape leaves', 'محشي': 'stuffed vegetables', 'شوربة': 'soup', 'سلطة': 'salad',
  'كنافة': 'kunafa', 'بقلاوة': 'baklava', 'بسبوسة': 'basbousa', 'معمول': 'maamoul', 'حلاوة': 'halva', 'شوكولاتة': 'chocolate',
  'بسكويت': 'cookies', 'كعك': 'cake', 'كيك': 'cake', 'بيتزا': 'pizza', 'برجر': 'burger', 'همبرغر': 'hamburger', 'ساندويتش': 'sandwich',
  'بطاطس مقلية': 'french fries', 'رقائق': 'chips', 'قهوة': 'coffee', 'شاي': 'tea', 'عصير': 'juice', 'عصير برتقال': 'orange juice',
  'ماء': 'water', 'مشروب غازي': 'soda', 'كولا': 'cola', 'بروتين': 'protein powder', 'مشوي': 'grilled', 'مقلي': 'fried', 'مسلوق': 'boiled',
  'نيء': 'raw', 'مطبوخ': 'cooked', 'كامل الدسم': 'whole', 'قليل الدسم': 'low fat', 'خالي الدسم': 'skim',
};

const AR_RE = /[؀-ۿ]/;
export const isArabic = (s: string) => AR_RE.test(s);

/** Normalises common Arabic spelling variants and strips diacritics. */
export function normalizeArabic(s: string): string {
  return s
    .replace(/[ً-ْـ]/g, '') // tashkeel + tatweel
    .replace(/[إأآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة(\s|$)/g, 'ه$1')
    .trim()
    .replace(/\s+/g, ' ');
}

const NORMALIZED = Object.entries(DICT)
  .map(([ar, en]) => [normalizeArabic(ar), en] as const)
  .sort((a, b) => b[0].length - a[0].length); // longest phrase first

/** Returns an English query for an Arabic one, or null if no word could be translated. */
export function translateArabicQuery(query: string): string | null {
  if (!isArabic(query)) return null;
  let rest = ` ${normalizeArabic(query)} `;
  const parts: string[] = [];
  for (const [ar, en] of NORMALIZED) {
    const needle = ` ${ar} `;
    while (rest.includes(needle)) {
      parts.push(en);
      rest = rest.replace(needle, ' ');
    }
    // tolerate the definite article "ال"
    const withAl = ` ال${ar} `;
    while (rest.includes(withAl)) {
      parts.push(en);
      rest = rest.replace(withAl, ' ');
    }
  }
  return parts.length ? parts.join(' ') : null;
}

// 半角カタカナ → ひらがな変換テーブル
const HALF_KANA_MAP: Record<string, string> = {
  '\uFF66': 'を', '\uFF67': 'ぁ', '\uFF68': 'ぃ', '\uFF69': 'ぅ',
  '\uFF6A': 'ぇ', '\uFF6B': 'ぉ', '\uFF6C': 'ゃ', '\uFF6D': 'ゅ',
  '\uFF6E': 'ょ', '\uFF6F': 'っ', '\uFF70': 'ー', '\uFF71': 'あ',
  '\uFF72': 'い', '\uFF73': 'う', '\uFF74': 'え', '\uFF75': 'お',
  '\uFF76': 'か', '\uFF77': 'き', '\uFF78': 'く', '\uFF79': 'け',
  '\uFF7A': 'こ', '\uFF7B': 'さ', '\uFF7C': 'し', '\uFF7D': 'す',
  '\uFF7E': 'せ', '\uFF7F': 'そ', '\uFF80': 'た', '\uFF81': 'ち',
  '\uFF82': 'つ', '\uFF83': 'て', '\uFF84': 'と', '\uFF85': 'な',
  '\uFF86': 'に', '\uFF87': 'ぬ', '\uFF88': 'ね', '\uFF89': 'の',
  '\uFF8A': 'は', '\uFF8B': 'ひ', '\uFF8C': 'ふ', '\uFF8D': 'へ',
  '\uFF8E': 'ほ', '\uFF8F': 'ま', '\uFF90': 'み', '\uFF91': 'む',
  '\uFF92': 'め', '\uFF93': 'も', '\uFF94': 'や', '\uFF95': 'ゆ',
  '\uFF96': 'よ', '\uFF97': 'ら', '\uFF98': 'り', '\uFF99': 'る',
  '\uFF9A': 'れ', '\uFF9B': 'ろ', '\uFF9C': 'わ', '\uFF9D': 'ん',
};

function convertHalfKanaToHiragana(c: string): string {
  return HALF_KANA_MAP[c] ?? c;
}

export function normalizeJapanese(text: string): string {
  return text
    .replace(/[\s\u3000]+/g, ' ')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) =>
      String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .toLowerCase()
    .replace(/[\u30A1-\u30F6]/g, (c) =>
      String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\uFF66-\uFF9D]/g, convertHalfKanaToHiragana)
    .trim();
}
